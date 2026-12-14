import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

export const CONTRACT_DIRECTORY = "docs/contracts";
export const CLIENT_DIRECTORY = "src/lib";
export const CALLER_DIRECTORY = "src";
export const MOCK_FILE = "e2e/mock/install.ts";

const TRANSPORT_FUNCTIONS = new Set(["_call", "apiFetch"]);
const HTTP_METHOD_PATTERN = /\b(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/g;
const ACTION_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const SKIPPED_FILE_PATTERN = /\.(test|spec)\.tsx?$|\.d\.ts$/;

export type SourceText = { file: string; text: string };

export type ClientFunction = { name: string; file: string; operations: string[] };

export type OperationLists = {
  contract: ReadonlySet<string>;
  clientFunctions: readonly ClientFunction[];
  mock: ReadonlySet<string>;
  referenced: ReadonlySet<string>;
};

function unreadable(list: string, reason: string): Error {
  return new Error(`Cannot read the ${list} list: ${reason}`);
}

function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((cell) => cell.trim());
}

function unquote(cell: string): string {
  return cell.replace(/`/g, "").trim();
}

export function readContract(files: readonly SourceText[]): Set<string> {
  if (files.length === 0) throw unreadable("contract", "no contract file was found");

  const operations = new Set<string>();
  for (const { text } of files) {
    let header: string[] | null = null;
    for (const line of text.split("\n")) {
      if (!line.trim().startsWith("|")) {
        header = null;
        continue;
      }
      const cells = cellsOf(line);
      if (header === null) {
        header = cells.map((cell) => cell.toLowerCase());
        continue;
      }
      if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;

      const actionCell = header.indexOf("action");
      const methodCell = header.indexOf("method");
      const pathCell = header.indexOf("path");
      if (actionCell !== -1) {
        const action = unquote(cells[actionCell] ?? "");
        if (ACTION_NAME_PATTERN.test(action)) operations.add(action);
      } else if (methodCell !== -1 && pathCell !== -1) {
        const path = unquote(cells[pathCell] ?? "");
        for (const [method] of (cells[methodCell] ?? "").matchAll(HTTP_METHOD_PATTERN)) {
          operations.add(`${method} ${path}`);
        }
      }
    }
  }

  if (operations.size === 0) throw unreadable("contract", "no action or route table row was found");
  return operations;
}

function sourceFileOf({ file, text }: SourceText): ts.SourceFile {
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

function transportCalleeOf(node: ts.Node): string | null {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return null;
  return TRANSPORT_FUNCTIONS.has(node.expression.text) ? node.expression.text : null;
}

function isExported(statement: ts.Statement): boolean {
  return ts.canHaveModifiers(statement)
    ? (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    : false;
}

function exportedFunctionNameOf(statement: ts.Statement): string | null {
  if (!isExported(statement)) return null;
  if (ts.isFunctionDeclaration(statement)) return statement.name?.text ?? null;
  if (!ts.isVariableStatement(statement)) return null;

  const [declaration] = statement.declarationList.declarations;
  const initializer = declaration?.initializer;
  const isFunction = initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer));
  return isFunction && ts.isIdentifier(declaration.name) ? declaration.name.text : null;
}

function enclosingStatementOf(node: ts.Node): ts.Statement {
  let current = node;
  while (!ts.isSourceFile(current.parent)) current = current.parent;
  return current as ts.Statement;
}

function methodOf(call: ts.CallExpression): string | null {
  const options = call.arguments[1];
  if (options === undefined) return "GET";
  if (!ts.isObjectLiteralExpression(options)) return null;

  let method: string | null = "GET";
  for (const property of options.properties) {
    const name = property.name;
    if (name === undefined || ts.isComputedPropertyName(name)) return null;
    if (!(ts.isIdentifier(name) || ts.isStringLiteralLike(name)) || name.text !== "method") continue;

    const isLiteral = ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.initializer);
    method = isLiteral ? property.initializer.text.toUpperCase() : null;
  }
  return method;
}

function operationOf(call: ts.CallExpression, callee: string): string | null {
  const [first] = call.arguments;
  if (first === undefined || !ts.isStringLiteral(first)) return null;
  if (callee === "_call") return first.text;

  const method = methodOf(call);
  return method === null ? null : `${method} ${first.text}`;
}

function locationOf(source: ts.SourceFile, node: ts.Node): string {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${source.fileName}:${line + 1}`;
}

export function readClient(files: readonly SourceText[]): ClientFunction[] {
  const clientFunctions = new Map<string, ClientFunction>();

  for (const sourceText of files) {
    const source = sourceFileOf(sourceText);
    walk(source, (node) => {
      const callee = transportCalleeOf(node);
      if (callee === null) return;

      const owner = exportedFunctionNameOf(enclosingStatementOf(node));
      if (owner !== null && TRANSPORT_FUNCTIONS.has(owner)) return;

      const operation = operationOf(node as ts.CallExpression, callee);
      if (operation === null) {
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} without a literal operation`);
      }
      if (owner === null) {
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} outside an exported function`);
      }

      const key = `${sourceText.file}#${owner}`;
      const clientFunction = clientFunctions.get(key) ?? { name: owner, file: sourceText.file, operations: [] };
      clientFunction.operations.push(operation);
      clientFunctions.set(key, clientFunction);
    });
  }

  if (clientFunctions.size === 0) throw unreadable("client", "no exported function calls _call or apiFetch");
  return [...clientFunctions.values()];
}

export function readReferences(files: readonly SourceText[], clientFunctions: readonly ClientFunction[]): Set<string> {
  if (files.length === 0) throw unreadable("caller", "no source file was found");

  const clientFiles = new Set(clientFunctions.map(({ file }) => file));
  const names = new Set(clientFunctions.map(({ name }) => name));
  const referenced = new Set<string>();

  for (const sourceText of files) {
    const source = sourceFileOf(sourceText);
    walk(source, (node) => {
      const callee = transportCalleeOf(node);
      if (callee !== null && !clientFiles.has(sourceText.file)) {
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} outside ${CLIENT_DIRECTORY}/**/*.ts`);
      }
      if (!ts.isIdentifier(node) || !names.has(node.text)) return;
      if (ts.isImportSpecifier(node.parent) || ts.isImportClause(node.parent)) return;

      const isInDefiningFile = clientFunctions.some(
        ({ name, file }) => name === node.text && file === sourceText.file,
      );
      if (!isInDefiningFile) referenced.add(node.text);
    });
  }

  return referenced;
}

function stringComparedWith(expression: ts.Expression, identifier: string): string | null {
  if (!ts.isBinaryExpression(expression) || expression.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) {
    return null;
  }
  const { left, right } = expression;
  if (ts.isIdentifier(left) && left.text === identifier && ts.isStringLiteral(right)) return right.text;
  if (ts.isIdentifier(right) && right.text === identifier && ts.isStringLiteral(left)) return left.text;
  return null;
}

export function readMock(sourceText: SourceText): Set<string> {
  const operations = new Set<string>();

  walk(sourceFileOf(sourceText), (node) => {
    if (!ts.isBinaryExpression(node)) return;

    const action = stringComparedWith(node, "action");
    if (action !== null) operations.add(action);

    if (node.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return;
    const path = stringComparedWith(node.left, "path");
    const method = stringComparedWith(node.right, "method");
    if (path !== null && method !== null) operations.add(`${method.toUpperCase()} ${path}`);
  });

  if (operations.size === 0) throw unreadable("mock", `${sourceText.file} answers no action or route`);
  return operations;
}

export function compareLists({ contract, clientFunctions, mock, referenced }: OperationLists): string[] {
  const defects: string[] = [];

  for (const { name, file, operations } of clientFunctions) {
    for (const operation of operations) {
      const kind = operation.includes(" ") ? "route" : "action";
      if (!contract.has(operation)) {
        defects.push(`${name} calls the ${kind} ${operation}, which the contract does not declare`);
      }
      if (!mock.has(operation)) {
        defects.push(`${name} calls the ${kind} ${operation}, which the end-to-end mock does not answer`);
      }
    }
    if (!referenced.has(name)) defects.push(`${name} in ${file} is a client function nothing references`);
  }

  return defects;
}

function sourceTextsUnder(root: string, directory: string, extensions: readonly string[]): SourceText[] {
  const absolute = join(root, directory);
  if (!existsSync(absolute)) return [];

  return readdirSync(absolute, { recursive: true, encoding: "utf8" })
    .filter((entry) => extensions.some((extension) => entry.endsWith(extension)) && !SKIPPED_FILE_PATTERN.test(entry))
    .sort()
    .map((entry) => {
      const file = join(directory, entry);
      return { file, text: readFileSync(join(root, file), "utf8") };
    });
}

export function readRepositoryLists(root: string): OperationLists {
  const contract = readContract(sourceTextsUnder(root, CONTRACT_DIRECTORY, [".md"]));
  const clientFunctions = readClient(sourceTextsUnder(root, CLIENT_DIRECTORY, [".ts"]));
  const referenced = readReferences(sourceTextsUnder(root, CALLER_DIRECTORY, [".ts", ".tsx"]), clientFunctions);

  if (!existsSync(join(root, MOCK_FILE))) throw unreadable("mock", `${MOCK_FILE} does not exist`);
  const mock = readMock({ file: MOCK_FILE, text: readFileSync(join(root, MOCK_FILE), "utf8") });

  return { contract, clientFunctions, mock, referenced };
}

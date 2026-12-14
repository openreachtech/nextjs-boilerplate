import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import ts from "typescript";

export const CONTRACT_DIRECTORY = "docs/contracts";
export const CLIENT_DIRECTORY = "src/lib";
export const CALLER_DIRECTORY = "src";
export const MOCK_FILE = "e2e/mock/install.ts";

const ACTION_TRANSPORT = "_call";
const TRANSPORT_FUNCTIONS = new Set([ACTION_TRANSPORT, "apiFetch"]);
const HTTP_METHOD_PATTERN = /\b(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/g;
const ACTION_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const SKIPPED_FILE_PATTERN = /\.(test|spec)\.tsx?$|\.d\.ts$/;
const LOCAL_SPECIFIER_PATTERN = /^(\.|@\/)/;
const ASSET_SPECIFIER_PATTERN = /\.(?!tsx?$)[a-z0-9]+$/i;
const VIRTUAL_ROOT = "/repository";

const COMPILER_OPTIONS: ts.CompilerOptions = {
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.Preserve,
  noLib: true,
  types: [],
  baseUrl: VIRTUAL_ROOT,
  paths: { "@/*": ["src/*"] },
};

export type SourceText = { file: string; text: string };

export type ClientFunction = { name: string; file: string; operations: string[] };

export type OperationLists = {
  contract: ReadonlySet<string>;
  clientFunctions: readonly ClientFunction[];
  mock: ReadonlySet<string>;
  referenced: ReadonlySet<string>;
  transport: string | null;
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

function programOf(files: readonly SourceText[]): ts.Program {
  const texts = new Map(files.map(({ file, text }) => [`${VIRTUAL_ROOT}/${file}`, text]));
  const host: ts.CompilerHost = {
    getSourceFile: (fileName, languageVersion) => {
      const text = texts.get(fileName);
      return text === undefined ? undefined : ts.createSourceFile(fileName, text, languageVersion, true);
    },
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => undefined,
    getCurrentDirectory: () => VIRTUAL_ROOT,
    getCanonicalFileName: (fileName) => fileName,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: (fileName) => texts.has(fileName),
    readFile: (fileName) => texts.get(fileName),
    directoryExists: (directory) => [...texts.keys()].some((fileName) => fileName.startsWith(`${directory}/`)),
  };
  const program = ts.createProgram({ rootNames: [...texts.keys()], options: COMPILER_OPTIONS, host });

  for (const fileName of texts.keys()) {
    const source = program.getSourceFile(fileName) as ts.SourceFile;
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || statement.importClause === undefined) continue;
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      if (!LOCAL_SPECIFIER_PATTERN.test(specifier) || ASSET_SPECIFIER_PATTERN.test(specifier)) continue;
      if (ts.resolveModuleName(specifier, fileName, COMPILER_OPTIONS, host).resolvedModule === undefined) {
        throw unreadable("caller", `${locationOf(source, statement)} imports ${specifier}, which does not resolve`);
      }
    }
  }
  return program;
}

function sourcesOf(program: ts.Program, files: readonly SourceText[]): ts.SourceFile[] {
  return files.map(({ file }) => program.getSourceFile(`${VIRTUAL_ROOT}/${file}`) as ts.SourceFile);
}

function isClientFile(file: string): boolean {
  return file.startsWith(`${CLIENT_DIRECTORY}/`) && file.endsWith(".ts");
}

function isInSpecifier(node: ts.Identifier): boolean {
  const { parent } = node;
  return ts.isImportSpecifier(parent) || ts.isImportClause(parent) || ts.isNamespaceImport(parent) || ts.isExportSpecifier(parent);
}

function declarationOf(checker: ts.TypeChecker, node: ts.Identifier): ts.NamedDeclaration | undefined {
  const { parent } = node;
  let symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === node
    ? checker.getShorthandAssignmentValueSymbol(parent)
    : checker.getSymbolAtLocation(node);
  if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) symbol = checker.getAliasedSymbol(symbol);
  return symbol?.declarations?.[0];
}

function declaredNameOf(declaration: ts.NamedDeclaration): string | null {
  return declaration.name !== undefined && ts.isIdentifier(declaration.name) ? declaration.name.text : null;
}

function callOf(node: ts.Identifier): ts.CallExpression | null {
  const callee = ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
  return ts.isCallExpression(callee.parent) && callee.parent.expression === callee ? callee.parent : null;
}

type TransportCall = { callee: string; call: ts.CallExpression };

function transportCallOf(checker: ts.TypeChecker, source: ts.SourceFile, node: ts.Node): TransportCall | null {
  if (!ts.isIdentifier(node) || isInSpecifier(node)) return null;

  const declaration = declarationOf(checker, node);
  if (declaration?.name === node) return null;

  const call = callOf(node);
  const name = declaration === undefined ? (call === null ? null : node.text) : declaredNameOf(declaration);
  if (name === null || !TRANSPORT_FUNCTIONS.has(name)) return null;
  if (call === null) throw unreadable("client", `${locationOf(source, node)} refers to ${name} without calling it`);
  return { callee: name, call };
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
  if (callee === ACTION_TRANSPORT) return first.text;

  const method = methodOf(call);
  return method === null ? null : `${method} ${first.text}`;
}

function fileOf(source: ts.SourceFile): string {
  return source.fileName.startsWith(`${VIRTUAL_ROOT}/`) ? source.fileName.slice(VIRTUAL_ROOT.length + 1) : source.fileName;
}

function locationOf(source: ts.SourceFile, node: ts.Node): string {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${fileOf(source)}:${line + 1}`;
}

export function readClient(files: readonly SourceText[]): ClientFunction[] {
  const program = programOf(files);
  const checker = program.getTypeChecker();
  const clientFunctions = new Map<string, ClientFunction>();

  for (const source of sourcesOf(program, files).filter((source) => isClientFile(fileOf(source)))) {
    walk(source, (node) => {
      const transportCall = transportCallOf(checker, source, node);
      if (transportCall === null) return;

      const { callee, call } = transportCall;
      const owner = exportedFunctionNameOf(enclosingStatementOf(node));
      if (owner !== null && TRANSPORT_FUNCTIONS.has(owner)) return;

      const operation = operationOf(call, callee);
      if (operation === null) {
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} without a literal operation`);
      }
      if (owner === null) {
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} outside an exported function`);
      }

      const file = fileOf(source);
      const key = `${file}#${owner}`;
      const clientFunction = clientFunctions.get(key) ?? { name: owner, file, operations: [] };
      clientFunction.operations.push(operation);
      clientFunctions.set(key, clientFunction);
    });
  }

  if (clientFunctions.size === 0) throw unreadable("client", "no exported function calls _call or apiFetch");
  return [...clientFunctions.values()];
}

export function readTransport(files: readonly SourceText[]): string | null {
  const program = programOf(files);
  const checker = program.getTypeChecker();

  for (const source of sourcesOf(program, files).filter((source) => isClientFile(fileOf(source)))) {
    const transport = source.statements.find((statement) => exportedFunctionNameOf(statement) === ACTION_TRANSPORT);
    if (transport === undefined) continue;

    const routes: string[] = [];
    walk(transport, (node) => {
      const transportCall = transportCallOf(checker, source, node);
      if (transportCall === null) return;

      const { callee, call } = transportCall;
      const route = operationOf(call, callee);
      if (route === null) throw unreadable("client", `${locationOf(source, node)} calls ${callee} without a literal operation`);
      routes.push(route);
    });
    if (routes.length !== 1) {
      const count = routes.length === 0 ? "no literal route" : "more than one route";
      throw unreadable("client", `${locationOf(source, transport)} ${ACTION_TRANSPORT} sends actions to ${count}`);
    }
    return routes[0];
  }
  return null;
}

export function readReferences(files: readonly SourceText[], clientFunctions: readonly ClientFunction[]): Set<string> {
  if (files.length === 0) throw unreadable("caller", "no source file was found");

  const program = programOf(files);
  const checker = program.getTypeChecker();
  const clientKeys = new Set(clientFunctions.map(({ name, file }) => `${file}#${name}`));
  const referenced = new Set<string>();

  for (const source of sourcesOf(program, files)) {
    const file = fileOf(source);
    walk(source, (node) => {
      const transportCall = transportCallOf(checker, source, node);
      if (transportCall !== null && !isClientFile(file)) {
        const { callee } = transportCall;
        throw unreadable("client", `${locationOf(source, node)} calls ${callee} outside ${CLIENT_DIRECTORY}/**/*.ts`);
      }
      if (!ts.isIdentifier(node) || isInSpecifier(node)) return;

      const declaration = declarationOf(checker, node);
      if (declaration === undefined || declaration.name === node) return;

      const name = declaredNameOf(declaration);
      const declaringFile = fileOf(declaration.getSourceFile());
      if (name !== null && declaringFile !== file && clientKeys.has(`${declaringFile}#${name}`)) referenced.add(name);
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

function isConjunction(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken;
}

function conjunctionRootOf(node: ts.Expression): ts.Expression {
  let current: ts.Expression = node;
  while (ts.isParenthesizedExpression(current.parent) || isConjunction(current.parent)) current = current.parent;
  return current;
}

function conjunctsOf(expression: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(expression)) return conjunctsOf(expression.expression);
  return isConjunction(expression) ? [...conjunctsOf(expression.left), ...conjunctsOf(expression.right)] : [expression];
}

export function readMock(sourceText: SourceText): Set<string> {
  const source = sourceFileOf(sourceText);
  const operations = new Set<string>();

  walk(source, (node) => {
    if (!ts.isBinaryExpression(node)) return;

    const action = stringComparedWith(node, "action");
    if (action !== null) operations.add(action);

    const path = stringComparedWith(node, "path");
    if (path === null) return;

    const methods = conjunctsOf(conjunctionRootOf(node))
      .map((conjunct) => stringComparedWith(conjunct, "method"))
      .filter((method) => method !== null);
    if (methods.length === 0) {
      throw unreadable("mock", `${locationOf(source, node)} compares path with ${path} without a method`);
    }
    for (const method of methods) operations.add(`${method.toUpperCase()} ${path}`);
  });

  if (operations.size === 0) throw unreadable("mock", `${sourceText.file} answers no action or route`);
  return operations;
}

export function compareLists({ contract, clientFunctions, mock, referenced, transport }: OperationLists): string[] {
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

  if (transport !== null) {
    const sending = `${ACTION_TRANSPORT} sends actions to the route ${transport}`;
    if (!contract.has(transport)) defects.push(`${sending}, which the contract does not declare`);
    if (!mock.has(transport)) defects.push(`${sending}, which the end-to-end mock does not answer`);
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
  const sources = sourceTextsUnder(root, CALLER_DIRECTORY, [".ts", ".tsx"]);
  const clientFunctions = readClient(sources);
  const referenced = readReferences(sources, clientFunctions);
  const transport = readTransport(sources);
  const callsAnAction = clientFunctions.some(({ operations }) => operations.some((operation) => !operation.includes(" ")));
  if (transport === null && callsAnAction) {
    throw unreadable("client", `actions are called, but no exported ${ACTION_TRANSPORT} was found`);
  }

  if (!existsSync(join(root, MOCK_FILE))) throw unreadable("mock", `${MOCK_FILE} does not exist`);
  const mock = readMock({ file: MOCK_FILE, text: readFileSync(join(root, MOCK_FILE), "utf8") });

  return { contract, clientFunctions, mock, referenced, transport };
}

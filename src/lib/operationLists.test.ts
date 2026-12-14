import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

const FRONTEND_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CONTRACT_DIRECTORY = "docs/contracts";
const CLIENT_DIRECTORY = "src/lib";
const CALLER_DIRECTORY = "src";
const MOCK_FILE = "e2e/mock/install.ts";

const TRANSPORT_FUNCTIONS = new Set(["_call", "apiFetch"]);
const HTTP_METHOD_PATTERN = /\b(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/g;
const ACTION_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;
const SKIPPED_FILE_PATTERN = /\.(test|spec)\.tsx?$|\.d\.ts$/;

type SourceText = { file: string; text: string };

type ClientFunction = { name: string; file: string; operations: string[] };

type OperationLists = {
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

function readContract(files: readonly SourceText[]): Set<string> {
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

  const method = options.properties.find(
    (property) => property.name !== undefined && ts.isIdentifier(property.name) && property.name.text === "method",
  );
  if (method === undefined) return "GET";
  if (!ts.isPropertyAssignment(method) || !ts.isStringLiteral(method.initializer)) return null;
  return method.initializer.text.toUpperCase();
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

function readClient(files: readonly SourceText[]): ClientFunction[] {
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

function readReferences(files: readonly SourceText[], clientFunctions: readonly ClientFunction[]): Set<string> {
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

function readMock(sourceText: SourceText): Set<string> {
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

function compareLists({ contract, clientFunctions, mock, referenced }: OperationLists): string[] {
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

function readRepositoryLists(root: string): OperationLists {
  const contract = readContract(sourceTextsUnder(root, CONTRACT_DIRECTORY, [".md"]));
  const clientFunctions = readClient(sourceTextsUnder(root, CLIENT_DIRECTORY, [".ts"]));
  const referenced = readReferences(sourceTextsUnder(root, CALLER_DIRECTORY, [".ts", ".tsx"]), clientFunctions);

  if (!existsSync(join(root, MOCK_FILE))) throw unreadable("mock", `${MOCK_FILE} does not exist`);
  const mock = readMock({ file: MOCK_FILE, text: readFileSync(join(root, MOCK_FILE), "utf8") });

  return { contract, clientFunctions, mock, referenced };
}

const CONTRACT_TEXT = [
  "| action | kind |",
  "| :-- | :-- |",
  "| `list_items` | `query` |",
  "",
  "| method | path |",
  "| :-- | :-- |",
  "| `GET`, `POST` | `/api/v1/me` |",
].join("\n");

const CLIENT_TEXT = [
  "export async function _call(action: string) { return apiFetch(\"/api/v1/call\", { method: \"POST\" }); }",
  "export function listItems() { return _call<Result>(\"list_items\", {}); }",
  "export function getMe() { return apiFetch<Me>(\"/api/v1/me\"); }",
].join("\n");

const MOCK_TEXT = [
  "if (path === \"/api/v1/me\" && method === \"GET\") {}",
  "if (action === \"list_items\") {}",
].join("\n");

const CLIENT_FILE = "src/lib/api.ts";

function clientFunctionsOf(text: string): ClientFunction[] {
  return readClient([{ file: CLIENT_FILE, text }]);
}

function listsWith(overrides: Partial<OperationLists>): OperationLists {
  return {
    contract: readContract([{ file: "api.md", text: CONTRACT_TEXT }]),
    clientFunctions: clientFunctionsOf(CLIENT_TEXT),
    mock: readMock({ file: "install.ts", text: MOCK_TEXT }),
    referenced: new Set(["listItems", "getMe"]),
    ...overrides,
  };
}

describe("the operation lists of this repository", () => {
  it("agree between the contract, the client functions, the end-to-end mock and the callers", () => {
    expect(compareLists(readRepositoryLists(FRONTEND_ROOT))).toEqual([]);
  });
});

describe("readContract", () => {
  it("reads action rows and splits a route row into one operation per method", () => {
    expect([...readContract([{ file: "api.md", text: CONTRACT_TEXT }])]).toEqual([
      "list_items",
      "GET /api/v1/me",
      "POST /api/v1/me",
    ]);
  });

  it("refuses to pass when no contract file exists", () => {
    expect(() => readContract([])).toThrow("Cannot read the contract list: no contract file was found");
  });

  it("refuses to pass when no file holds an action or route table", () => {
    expect(() => readContract([{ file: "api.md", text: "# api\n\n| name | kind |\n| :-- | :-- |\n| a | b |" }])).toThrow(
      "Cannot read the contract list: no action or route table row was found",
    );
  });
});

describe("readClient", () => {
  it("maps each exported function to the operations it calls and skips the transport", () => {
    expect(clientFunctionsOf(CLIENT_TEXT)).toEqual([
      { name: "listItems", file: CLIENT_FILE, operations: ["list_items"] },
      { name: "getMe", file: CLIENT_FILE, operations: ["GET /api/v1/me"] },
    ]);
  });

  it("refuses to pass when an action name is not a string literal", () => {
    expect(() => clientFunctionsOf("export function run(name: string) { return _call(name); }")).toThrow(
      `Cannot read the client list: ${CLIENT_FILE}:1 calls _call without a literal operation`,
    );
  });

  it("refuses to pass when a call sits outside an exported function", () => {
    expect(() => clientFunctionsOf("function hidden() { return _call(\"list_items\"); }")).toThrow(
      `Cannot read the client list: ${CLIENT_FILE}:1 calls _call outside an exported function`,
    );
  });

  it("refuses to pass when no exported function calls the transport", () => {
    expect(() => clientFunctionsOf("export const API_BASE = \"\";")).toThrow(
      "Cannot read the client list: no exported function calls _call or apiFetch",
    );
  });
});

describe("readReferences", () => {
  const clientFunctions = (): ClientFunction[] => clientFunctionsOf(CLIENT_TEXT);

  it("counts a use outside the defining file and ignores an import that is never used", () => {
    const screen = {
      file: "src/screens/Home.tsx",
      text: "import { getMe, listItems } from \"@/lib/api\";\nexport function Home() { listItems(); }",
    };
    expect([...readReferences([{ file: CLIENT_FILE, text: CLIENT_TEXT }, screen], clientFunctions())]).toEqual([
      "listItems",
    ]);
  });

  it("refuses to pass when a screen calls the transport directly", () => {
    const screen = { file: "src/screens/Home.tsx", text: "export function Home() { _call(\"list_items\"); }" };
    expect(() => readReferences([screen], clientFunctions())).toThrow(
      "Cannot read the client list: src/screens/Home.tsx:1 calls _call outside src/lib/**/*.ts",
    );
  });
});

describe("readMock", () => {
  it("reads action branches and route handlers", () => {
    expect([...readMock({ file: "install.ts", text: MOCK_TEXT })]).toEqual(["GET /api/v1/me", "list_items"]);
  });

  it("refuses to pass when the mock answers nothing", () => {
    expect(() => readMock({ file: "install.ts", text: "export const calls = [];" })).toThrow(
      "Cannot read the mock list: install.ts answers no action or route",
    );
  });
});

describe("compareLists", () => {
  it("reports nothing when the four lists agree", () => {
    expect(compareLists(listsWith({}))).toEqual([]);
  });

  it("reports an action the contract does not declare", () => {
    expect(compareLists(listsWith({ contract: new Set(["GET /api/v1/me"]) }))).toEqual([
      "listItems calls the action list_items, which the contract does not declare",
    ]);
  });

  it("reports a route the contract does not declare", () => {
    expect(compareLists(listsWith({ contract: new Set(["list_items"]) }))).toEqual([
      "getMe calls the route GET /api/v1/me, which the contract does not declare",
    ]);
  });

  it("reports an operation the end-to-end mock does not answer", () => {
    expect(compareLists(listsWith({ mock: new Set(["list_items"]) }))).toEqual([
      "getMe calls the route GET /api/v1/me, which the end-to-end mock does not answer",
    ]);
  });

  it("reports a client function nothing references", () => {
    expect(compareLists(listsWith({ referenced: new Set(["getMe"]) }))).toEqual([
      `listItems in ${CLIENT_FILE} is a client function nothing references`,
    ]);
  });
});

describe("readRepositoryLists", () => {
  let root: string | null = null;

  afterEach(() => {
    if (root !== null) rmSync(root, { recursive: true, force: true });
    root = null;
  });

  function repositoryWith(files: Record<string, string>): string {
    root = mkdtempSync(join(tmpdir(), "operation-lists-"));
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    return root;
  }

  it("refuses to pass when the contract directory is missing", () => {
    expect(() => readRepositoryLists(repositoryWith({ [CLIENT_FILE]: CLIENT_TEXT }))).toThrow(
      "Cannot read the contract list: no contract file was found",
    );
  });

  it("refuses to pass when the mock file is missing", () => {
    const repository = repositoryWith({
      [`${CONTRACT_DIRECTORY}/api.md`]: CONTRACT_TEXT,
      [CLIENT_FILE]: CLIENT_TEXT,
      "src/screens/Home.tsx": "export function Home() { listItems(); getMe(); }",
    });
    expect(() => readRepositoryLists(repository)).toThrow(`Cannot read the mock list: ${MOCK_FILE} does not exist`);
  });
});

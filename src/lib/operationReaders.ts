import ts from "typescript";

export const VIRTUAL_ROOT = "/repository";

const HTTP_METHOD_PATTERN = /\b(GET|HEAD|OPTIONS|POST|PUT|PATCH|DELETE)\b/g;
const ACTION_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

export type SourceText = { file: string; text: string };

export function unreadable(list: string, reason: string): Error {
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

export function sourceFileOf({ file, text }: SourceText): ts.SourceFile {
  const scriptKind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind);
}

export function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walk(child, visit));
}

export function fileOf(source: ts.SourceFile): string {
  return source.fileName.startsWith(`${VIRTUAL_ROOT}/`) ? source.fileName.slice(VIRTUAL_ROOT.length + 1) : source.fileName;
}

export function locationOf(source: ts.SourceFile, node: ts.Node): string {
  const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${fileOf(source)}:${line + 1}`;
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

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import {
  CONTRACT_DIRECTORY,
  MOCK_FILE,
  compareLists,
  readClient,
  readReferences,
  readRepositoryLists,
  readTransport,
  type ClientFunction,
  type OperationLists,
} from "@/lib/operationLists";
import { readContract, readMock } from "@/lib/operationReaders";

const FRONTEND_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const CONTRACT_TEXT = [
  "| action | kind |",
  "| :-- | :-- |",
  "| `list_items` | `query` |",
  "",
  "| method | path |",
  "| :-- | :-- |",
  "| `GET`, `POST` | `/api/v1/me` |",
  "| `POST` | `/api/v1/call` |",
].join("\n");

const CLIENT_TEXT = [
  "export async function _call(action: string) { return apiFetch(\"/api/v1/call\", { method: \"POST\" }); }",
  "export function listItems() { return _call<Result>(\"list_items\", {}); }",
  "export function getMe() { return apiFetch<Me>(\"/api/v1/me\"); }",
].join("\n");

const MOCK_TEXT = [
  "if (path === \"/api/v1/me\" && method === \"GET\") {}",
  "if (action === \"list_items\") {}",
  "if (path === \"/api/v1/call\" && method === \"POST\") {}",
].join("\n");

const CLIENT_FILE = "src/lib/api.ts";

const TRANSPORT_ROUTE = "POST /api/v1/call";

function clientFunctionsOf(text: string): ClientFunction[] {
  return readClient([{ file: CLIENT_FILE, text }]);
}

function listsWith(overrides: Partial<OperationLists>): OperationLists {
  return {
    contract: readContract([{ file: "api.md", text: CONTRACT_TEXT }]),
    clientFunctions: clientFunctionsOf(CLIENT_TEXT),
    mock: readMock({ file: "install.ts", text: MOCK_TEXT }),
    referenced: new Set(["listItems", "getMe"]),
    transport: TRANSPORT_ROUTE,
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
      TRANSPORT_ROUTE,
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

  it("reads a method under a quoted key", () => {
    expect(clientFunctionsOf("export function add() { return apiFetch(\"/api/v1/items\", { \"method\": \"POST\" }); }")).toEqual([
      { name: "add", file: CLIENT_FILE, operations: ["POST /api/v1/items"] },
    ]);
  });

  it("refuses to pass when a spread may carry the method", () => {
    expect(() => clientFunctionsOf("export function add(o: object) { return apiFetch(\"/api/v1/items\", { ...o }); }")).toThrow(
      `Cannot read the client list: ${CLIENT_FILE}:1 calls apiFetch without a literal operation`,
    );
  });

  it("reads a call through an aliased or namespace import of _call", () => {
    const orders = {
      file: "src/lib/orders.ts",
      text: [
        "import { _call as call } from \"@/lib/api\";",
        "import * as api from \"./api\";",
        "export function listOrders() { return call(\"list_orders\"); }",
        "export function addOrder() { return api._call(\"add_order\"); }",
      ].join("\n"),
    };
    expect(readClient([{ file: CLIENT_FILE, text: CLIENT_TEXT }, orders]).slice(2)).toEqual([
      { name: "listOrders", file: "src/lib/orders.ts", operations: ["list_orders"] },
      { name: "addOrder", file: "src/lib/orders.ts", operations: ["add_order"] },
    ]);
  });

  it("refuses to pass when _call is passed on instead of called", () => {
    const orders = {
      file: "src/lib/orders.ts",
      text: "import { _call } from \"@/lib/api\";\nconst send = _call;\nexport function listOrders() { return send(\"list_orders\"); }",
    };
    expect(() => readClient([{ file: CLIENT_FILE, text: CLIENT_TEXT }, orders])).toThrow(
      "Cannot read the client list: src/lib/orders.ts:2 refers to _call without calling it",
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

  it("counts a use through an aliased import", () => {
    const screen = {
      file: "src/screens/Home.tsx",
      text: "import { listItems as fetchItems } from \"@/lib/api\";\nexport function Home() { fetchItems(); }",
    };
    expect([...readReferences([{ file: CLIENT_FILE, text: CLIENT_TEXT }, screen], clientFunctions())]).toEqual([
      "listItems",
    ]);
  });

  it("ignores a property that only shares the name of a client function", () => {
    const screen = { file: "src/screens/Home.tsx", text: "export const state = { listItems: [] };" };
    expect([...readReferences([{ file: CLIENT_FILE, text: CLIENT_TEXT }, screen], clientFunctions())]).toEqual([]);
  });

  it("refuses to pass when a screen calls _call imported under an alias", () => {
    const screen = {
      file: "src/screens/Home.tsx",
      text: "import { _call as call } from \"@/lib/api\";\nexport function Home() { call(\"list_items\"); }",
    };
    expect(() => readReferences([{ file: CLIENT_FILE, text: CLIENT_TEXT }, screen], clientFunctions())).toThrow(
      "Cannot read the client list: src/screens/Home.tsx:2 calls _call outside src/lib/**/*.ts",
    );
  });

  it("refuses to pass when a local import does not resolve", () => {
    const screen = { file: "src/screens/Home.tsx", text: "import { listItems } from \"@/lib/missing\";" };
    expect(() => readReferences([{ file: CLIENT_FILE, text: CLIENT_TEXT }, screen], clientFunctions())).toThrow(
      "Cannot read the caller list: src/screens/Home.tsx:1 imports @/lib/missing, which does not resolve",
    );
  });

  it("refuses to pass when a screen calls the transport directly", () => {
    const screen = { file: "src/screens/Home.tsx", text: "export function Home() { _call(\"list_items\"); }" };
    expect(() => readReferences([screen], clientFunctions())).toThrow(
      "Cannot read the client list: src/screens/Home.tsx:1 calls _call outside src/lib/**/*.ts",
    );
  });
});

describe("readTransport", () => {
  it("reads the route _call sends every action to", () => {
    expect(readTransport([{ file: CLIENT_FILE, text: CLIENT_TEXT }])).toBe(TRANSPORT_ROUTE);
  });

  it("refuses to pass when _call sends to no literal route", () => {
    const text = "export async function _call(action: string) { return fetch(action); }";
    expect(() => readTransport([{ file: CLIENT_FILE, text }])).toThrow(
      `Cannot read the client list: ${CLIENT_FILE}:1 _call sends actions to no literal route`,
    );
  });
});

describe("readMock", () => {
  it("reads action branches and route handlers", () => {
    expect([...readMock({ file: "install.ts", text: MOCK_TEXT })]).toEqual(["GET /api/v1/me", "list_items", TRANSPORT_ROUTE]);
  });

  it("reads a route handler whatever the order of its conditions", () => {
    const text = [
      "if (method === \"GET\" && path === \"/api/v1/me\") {}",
      "if (path === \"/api/v1/login\" && isReady && method === \"POST\") {}",
    ].join("\n");
    expect([...readMock({ file: "install.ts", text })]).toEqual(["GET /api/v1/me", "POST /api/v1/login"]);
  });

  it("refuses to pass when a path is compared without a method", () => {
    expect(() => readMock({ file: "install.ts", text: "if (path === \"/api/v1/me\") {}" })).toThrow(
      "Cannot read the mock list: install.ts:1 compares path with /api/v1/me without a method",
    );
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
    expect(compareLists(listsWith({ contract: new Set(["GET /api/v1/me", TRANSPORT_ROUTE]) }))).toEqual([
      "listItems calls the action list_items, which the contract does not declare",
    ]);
  });

  it("reports a route the contract does not declare", () => {
    expect(compareLists(listsWith({ contract: new Set(["list_items", TRANSPORT_ROUTE]) }))).toEqual([
      "getMe calls the route GET /api/v1/me, which the contract does not declare",
    ]);
  });

  it("reports an operation the end-to-end mock does not answer", () => {
    expect(compareLists(listsWith({ mock: new Set(["list_items", TRANSPORT_ROUTE]) }))).toEqual([
      "getMe calls the route GET /api/v1/me, which the end-to-end mock does not answer",
    ]);
  });

  it("reports a transport route the contract and the mock do not know", () => {
    expect(compareLists(listsWith({ transport: "POST /api/v2/call" }))).toEqual([
      "_call sends actions to the route POST /api/v2/call, which the contract does not declare",
      "_call sends actions to the route POST /api/v2/call, which the end-to-end mock does not answer",
    ]);
  });

  it("reports a transport route the mock does not answer", () => {
    expect(compareLists(listsWith({ mock: new Set(["list_items", "GET /api/v1/me"]) }))).toEqual([
      `_call sends actions to the route ${TRANSPORT_ROUTE}, which the end-to-end mock does not answer`,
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

  it("resolves an import of a local declaration file", () => {
    const repository = repositoryWith({
      [`${CONTRACT_DIRECTORY}/api.md`]: CONTRACT_TEXT,
      [CLIENT_FILE]: CLIENT_TEXT,
      "src/types/screen.d.ts": "export type ScreenName = string;",
      "src/screens/Home.tsx": [
        "import type { ScreenName } from \"@/types/screen\";",
        "import { getMe, listItems } from \"@/lib/api\";",
        "export function Home(name: ScreenName) { listItems(); getMe(); }",
      ].join("\n"),
      [MOCK_FILE]: MOCK_TEXT,
    });
    expect(compareLists(readRepositoryLists(repository))).toEqual([]);
  });
});

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createStaticServer, resolveStaticFile } from "./server.mjs";

let tempDir;

beforeAll(() => {
  tempDir = mkdtempSync(path.join(os.tmpdir(), "nextjs-static-server-"));
  writeFileSync(path.join(tempDir, "index.html"), "<html>home</html>");
  writeFileSync(path.join(tempDir, "404.html"), "<html>not found</html>");
  writeFileSync(path.join(tempDir, "about.html"), "<html>about</html>");
  mkdirSync(path.join(tempDir, "nested"), { recursive: true });
  writeFileSync(path.join(tempDir, "nested", "index.html"), "<html>nested</html>");
  mkdirSync(path.join(tempDir, "_next", "static"), { recursive: true });
  writeFileSync(path.join(tempDir, "_next", "static", "app.js"), "console.log(1);");
});

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true });
});

describe("resolveStaticFile", () => {
  it("resolves root to index.html", () => {
    expect(resolveStaticFile(tempDir, "/")).toEqual({
      filePath: path.join(tempDir, "index.html"),
      status: 200,
    });
  });

  it("resolves clean route paths to .html and directory index files", () => {
    expect(resolveStaticFile(tempDir, "/about")).toEqual({
      filePath: path.join(tempDir, "about.html"),
      status: 200,
    });
    expect(resolveStaticFile(tempDir, "/nested")).toEqual({
      filePath: path.join(tempDir, "nested", "index.html"),
      status: 200,
    });
    expect(resolveStaticFile(tempDir, "/_next/static/app.js")).toEqual({
      filePath: path.join(tempDir, "_next", "static", "app.js"),
      status: 200,
    });
  });

  it("returns 404.html with status 404 for missing routes", () => {
    expect(resolveStaticFile(tempDir, "/missing")).toEqual({
      filePath: path.join(tempDir, "404.html"),
      status: 404,
    });
  });

  it("rejects path traversal and malformed percent encodings", () => {
    expect(resolveStaticFile(tempDir, "/../package.json")).toEqual({
      filePath: path.join(tempDir, "404.html"),
      status: 404,
    });
    expect(resolveStaticFile(tempDir, "/%2e%2e/package.json")).toEqual({
      filePath: path.join(tempDir, "404.html"),
      status: 404,
    });
    expect(resolveStaticFile(tempDir, "/%E0%A4%A")).toEqual({
      filePath: path.join(tempDir, "404.html"),
      status: 404,
    });
  });
});

describe("createStaticServer", () => {
  it("serves /healthz with 200 empty body, static files, 404, and 405", async () => {
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;

    try {
      const healthz = await fetch(`${base}/healthz`);
      expect(healthz.status).toBe(200);
      expect(await healthz.text()).toBe("");

      const home = await fetch(`${base}/`);
      expect(home.status).toBe(200);
      expect(home.headers.get("cache-control")).toBe("no-cache");
      expect(await home.text()).toBe("<html>home</html>");

      const asset = await fetch(`${base}/_next/static/app.js`);
      expect(asset.status).toBe(200);
      expect(asset.headers.get("cache-control")).toContain("immutable");

      const missing = await fetch(`${base}/does-not-exist`);
      expect(missing.status).toBe(404);
      expect(await missing.text()).toBe("<html>not found</html>");

      const badMethod = await fetch(`${base}/healthz`, { method: "POST" });
      expect(badMethod.status).toBe(405);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

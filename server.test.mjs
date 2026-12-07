import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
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

function sendRawRequest(port, rawRequest) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: "127.0.0.1", port }, () => {
      socket.write(rawRequest);
    });
    let response = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      response += chunk;
    });
    socket.on("end", () => resolve(response));
    socket.on("error", reject);
  });
}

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

  it("returns 404 with Cache-Control no-store for a missing file under /_next/static/", async () => {
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;

    try {
      const missingAsset = await fetch(`${base}/_next/static/missing.js`);
      expect(missingAsset.status).toBe(404);
      expect(missingAsset.headers.get("cache-control")).toBe("no-store");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("sets clickjacking and referrer headers on every HTML response", async () => {
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;

    try {
      for (const route of ["/", "/about", "/does-not-exist"]) {
        const response = await fetch(`${base}${route}`);
        expect(response.headers.get("x-frame-options")).toBe("DENY");
        expect(response.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
        expect(response.headers.get("referrer-policy")).toBe("same-origin");
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("answers 400 to a malformed URL and keeps serving /healthz afterwards", async () => {
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const base = `http://127.0.0.1:${address.port}`;

    try {
      const raw = await sendRawRequest(
        address.port,
        "GET http://[invalid HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
      );
      expect(raw).toMatch(/^HTTP\/1\.1 400\b/);

      const healthz = await fetch(`${base}/healthz`);
      expect(healthz.status).toBe(200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

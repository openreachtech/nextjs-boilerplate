import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createStaticServer, resolveStaticFile } from "./server.mjs";

const LARGE_FILE_BYTES = 32 * 1024 * 1024;

const { openedStreams } = vi.hoisted(() => ({ openedStreams: [] }));

vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal();
  return {
    ...fs,
    createReadStream: (filePath) => {
      const stream = fs.createReadStream(filePath.replace("unreadable.txt", "gone.txt"));
      openedStreams.push(stream);
      return stream;
    },
  };
});

let parentDir;
let tempDir;

beforeAll(() => {
  parentDir = mkdtempSync(path.join(os.tmpdir(), "nextjs-static-server-"));
  writeFileSync(path.join(parentDir, "outside.txt"), "outside the root");
  tempDir = path.join(parentDir, "out");
  mkdirSync(tempDir);
  writeFileSync(path.join(tempDir, "index.html"), "<html>home</html>");
  writeFileSync(path.join(tempDir, "404.html"), "<html>not found</html>");
  writeFileSync(path.join(tempDir, "about.html"), "<html>about</html>");
  mkdirSync(path.join(tempDir, "nested"), { recursive: true });
  writeFileSync(path.join(tempDir, "nested", "index.html"), "<html>nested</html>");
  mkdirSync(path.join(tempDir, "_next", "static"), { recursive: true });
  writeFileSync(path.join(tempDir, "_next", "static", "app.js"), "console.log(1);");
  writeFileSync(path.join(tempDir, "unreadable.txt"), "text");
  writeFileSync(path.join(tempDir, "large.bin"), Buffer.alloc(LARGE_FILE_BYTES));
});

afterAll(() => {
  rmSync(parentDir, { recursive: true, force: true });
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

function requestOf(urlPath, version = "HTTP/1.1") {
  return `GET ${urlPath} ${version}\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n`;
}

function messagesLoggedFor(log, urlPath) {
  return log.mock.calls
    .map(([line]) => JSON.parse(line))
    .filter((entry) => entry.path === urlPath)
    .map((entry) => entry.message);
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

  it.each(["/../outside.txt", "/%2e%2e/outside.txt", "/%2e%2e%2foutside.txt", "/nested/../../outside.txt"])(
    "answers 404 to %s, a file that exists outside the root",
    (urlPath) => {
      expect(resolveStaticFile(tempDir, urlPath)).toEqual({
        filePath: path.join(tempDir, "404.html"),
        status: 404,
      });
    },
  );

  it("answers 404 to a malformed percent encoding", () => {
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

  it("closes the file when the client breaks off a download, and logs no error", async () => {
    const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    try {
      const socket = net.createConnection({ host: "127.0.0.1", port: server.address().port }, () => {
        socket.write("GET /large.bin HTTP/1.1\r\nHost: localhost\r\n\r\n");
      });
      await new Promise((resolve) => socket.once("data", resolve));
      const file = openedStreams.at(-1);
      expect(file.closed).toBe(false);
      socket.destroy();

      await vi.waitFor(() => expect(file.closed).toBe(true));
      await vi.waitFor(() => expect(messagesLoggedFor(log, "/large.bin")).toEqual(["request_aborted"]));
    } finally {
      log.mockRestore();
      openedStreams.at(-1)?.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("sends a whole large file and logs one request", async () => {
    const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/large.bin`);
      expect((await response.arrayBuffer()).byteLength).toBe(LARGE_FILE_BYTES);
      await vi.waitFor(() =>
        expect(messagesLoggedFor(log, "/large.bin")).toEqual(["request"]),
      );
    } finally {
      log.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it.each(["HTTP/1.1", "HTTP/1.0"])(
    "holds one file open for an %s connection that sends 200 requests and reads no answer",
    async (version) => {
      const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
      const server = createStaticServer(tempDir);
      let requestCount = 0;
      server.on("request", () => {
        requestCount += 1;
      });
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      const openedBefore = openedStreams.length;
      const socket = net.createConnection({ host: "127.0.0.1", port: server.address().port }, () => {
        socket.write(requestOf("/large.bin", version).repeat(200));
      });
      socket.on("error", () => {});
      socket.pause();

      try {
        await vi.waitFor(() => expect(requestCount).toBe(200));
        await vi.waitFor(() => expect(openedStreams.length).toBeGreaterThan(openedBefore));
        expect(openedStreams.length - openedBefore).toBe(1);
        expect(openedStreams.at(-1).closed).toBe(false);

        socket.destroy();
        await vi.waitFor(() => expect(openedStreams.at(-1).closed).toBe(true));
        await vi.waitFor(() =>
          expect(messagesLoggedFor(log, "/large.bin")).toEqual(Array(200).fill("request_aborted")),
        );
        expect(openedStreams.length - openedBefore).toBe(1);
      } finally {
        log.mockRestore();
        socket.destroy();
        openedStreams.slice(openedBefore).forEach((file) => file.destroy());
        await new Promise((resolve) => server.close(resolve));
      }
    },
  );

  it("answers every request of a connection that sends them all at once, in order", async () => {
    const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    try {
      const answers = await sendRawRequest(
        server.address().port,
        requestOf("/unreadable.txt").repeat(15) +
          requestOf("/about").repeat(15) +
          requestOf("/nested").replace("keep-alive", "close"),
      );
      expect(answers.match(/HTTP\/1\.1 \d+/g)).toEqual([
        ...Array(15).fill("HTTP/1.1 500"),
        ...Array(16).fill("HTTP/1.1 200"),
      ]);
      expect(answers.match(/<html>\w+<\/html>/g)).toEqual([
        ...Array(15).fill("<html>about</html>"),
        "<html>nested</html>",
      ]);
      await vi.waitFor(() => expect(messagesLoggedFor(log, "/nested")).toEqual(["request"]));
      expect(messagesLoggedFor(log, "/about")).toEqual(Array(15).fill("request"));
      expect(messagesLoggedFor(log, "/unreadable.txt")).toEqual(Array(15).fill("file_read_error"));
    } finally {
      log.mockRestore();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("ends the connection of a client that stops reading, and closes the file", async () => {
    const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const server = createStaticServer(tempDir);
    expect(server.timeout).toBe(60_000);
    server.timeout = 200;
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const socket = net.createConnection({ host: "127.0.0.1", port: server.address().port }, () => {
      socket.write("GET /large.bin HTTP/1.1\r\nHost: localhost\r\n\r\n");
    });
    socket.on("error", () => {});

    try {
      await new Promise((resolve) => socket.once("readable", resolve));
      const file = openedStreams.at(-1);
      expect(file.closed).toBe(false);

      await vi.waitFor(() => expect(file.closed).toBe(true), { timeout: 3000 });
      await vi.waitFor(() =>
        expect(messagesLoggedFor(log, "/large.bin")).toEqual(["request_aborted"]),
      );
    } finally {
      log.mockRestore();
      socket.destroy();
      openedStreams.at(-1)?.destroy();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("answers 500 when the file cannot be opened, and logs the error", async () => {
    const log = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const server = createStaticServer(tempDir);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/unreadable.txt`);
      expect(response.status).toBe(500);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("Internal Server Error\n");
      await vi.waitFor(() =>
        expect(messagesLoggedFor(log, "/unreadable.txt")).toEqual(["file_read_error"]),
      );
    } finally {
      log.mockRestore();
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

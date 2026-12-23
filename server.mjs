import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_PORT = 3000;
const SHUTDOWN_TIMEOUT_MS = 9000;
const IDLE_TIMEOUT_MS = 60_000;
const CLIENT_GONE_CODES = new Set(["ECONNRESET", "EPIPE", "ERR_STREAM_PREMATURE_CLOSE"]);

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function isRegularFile(filePath) {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isInsideRoot(rootDir, candidate) {
  const relative = path.relative(rootDir, candidate);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function resolveStaticFile(outDir, urlPath) {
  const rootDir = path.resolve(outDir);
  const notFoundPath = path.join(rootDir, "404.html");
  const fallback = isRegularFile(notFoundPath)
    ? { filePath: notFoundPath, status: 404 }
    : { filePath: null, status: 404 };

  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return fallback;
  }

  if (decoded.includes("\0")) return fallback;

  const trimmed = decoded.replace(/^\/+/, "");
  const candidate = path.resolve(rootDir, trimmed);
  if (!isInsideRoot(rootDir, candidate)) return fallback;

  const checks =
    trimmed === ""
      ? [path.join(rootDir, "index.html")]
      : [candidate, `${candidate}.html`, path.join(candidate, "index.html")];

  for (const filePath of checks) {
    if (isInsideRoot(rootDir, filePath) && isRegularFile(filePath)) {
      return { filePath, status: 200 };
    }
  }

  return fallback;
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
}

function isHtmlFile(filePath) {
  return path.extname(filePath).toLowerCase() === ".html";
}

function cacheControlFor(urlPath, filePath, status) {
  if (status !== 200) {
    return "no-store";
  }
  if (urlPath.startsWith("/_next/static/")) {
    return "public, max-age=31536000, immutable";
  }
  if (isHtmlFile(filePath)) {
    return "no-cache";
  }
  return "public, max-age=3600";
}

function responseHeadersFor(urlPath, filePath, status) {
  const headers = {
    "Content-Type": contentTypeFor(filePath),
    "Cache-Control": cacheControlFor(urlPath, filePath, status),
    "X-Content-Type-Options": "nosniff",
  };
  if (isHtmlFile(filePath)) {
    headers["X-Frame-Options"] = "DENY";
    headers["Content-Security-Policy"] = "frame-ancestors 'none'";
    headers["Referrer-Policy"] = "same-origin";
  }
  return headers;
}

function writeLog(severity, message, fields = {}) {
  process.stdout.write(`${JSON.stringify({ severity, message, ...fields })}\n`);
}

function sendFile(res, filePath, { status, headers, logFields }) {
  const file = createReadStream(filePath);

  function answerUnreadable() {
    res.writeHead(500, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end("Internal Server Error\n");
    writeLog("ERROR", "file_read_error", { ...logFields, status: 500 });
  }

  file.once("error", answerUnreadable);
  file.once("open", () => {
    file.off("error", answerUnreadable);
    if (res.destroyed) {
      file.destroy();
      writeLog("INFO", "request_aborted", { ...logFields, status });
      return;
    }

    res.writeHead(status, headers);
    pipeline(file, res, (error) => {
      if (!error) {
        writeLog("INFO", "request", { ...logFields, status });
        return;
      }
      if (CLIENT_GONE_CODES.has(error.code)) {
        writeLog("INFO", "request_aborted", { ...logFields, status });
        return;
      }
      writeLog("ERROR", "file_read_error", { ...logFields, status });
    });
  });
}

export function createStaticServer(outDir) {
  const server = createServer((req, res) => {
    const method = req.method ?? "GET";
    let parsedUrl;
    try {
      parsedUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      res.writeHead(400, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(method === "HEAD" ? undefined : "Bad Request\n");
      writeLog("WARNING", "malformed_url", { method, status: 400 });
      return;
    }
    const pathname = parsedUrl.pathname;

    if (pathname === "/healthz") {
      if (method !== "GET" && method !== "HEAD") {
        res.writeHead(405, { Allow: "GET, HEAD" });
        res.end();
        writeLog("INFO", "request", { method, path: pathname, status: 405 });
        return;
      }
      res.writeHead(200);
      res.end();
      writeLog("INFO", "request", { method, path: pathname, status: 200 });
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" });
      res.end();
      writeLog("INFO", "request", { method, path: pathname, status: 405 });
      return;
    }

    const { filePath, status } = resolveStaticFile(outDir, pathname);
    if (filePath === null) {
      res.writeHead(404, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(method === "HEAD" ? undefined : "Not Found\n");
      writeLog("INFO", "request", { method, path: pathname, status: 404 });
      return;
    }

    const headers = responseHeadersFor(pathname, filePath, status);
    if (method === "HEAD") {
      res.writeHead(status, headers);
      res.end();
      writeLog("INFO", "request", { method, path: pathname, status });
      return;
    }

    const logFields = { method, path: pathname };
    const send = () => sendFile(res, filePath, { status, headers, logFields });
    if (res.socket !== null) {
      send();
      return;
    }

    // An earlier answer still holds the connection, so opening the file now would only keep it open.
    const logAborted = () => writeLog("INFO", "request_aborted", { ...logFields, status });
    req.once("close", logAborted);
    res.once("socket", () => {
      req.off("close", logAborted);
      send();
    });
  });
  server.timeout = IDLE_TIMEOUT_MS;
  return server;
}

function parsePort(raw) {
  if (!raw) return DEFAULT_PORT;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT: "${raw}".`);
  }
  return parsed;
}

const isEntryPoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntryPoint) {
  const rootDir = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.join(rootDir, "out");
  const port = parsePort(process.env.PORT);
  const server = createStaticServer(outDir);

  server.listen(port, "0.0.0.0", () => {
    writeLog("INFO", "listening", { port });
  });

  function shutdown(signal) {
    writeLog("INFO", "shutdown_start", { signal });
    const timer = setTimeout(() => {
      writeLog("WARNING", "shutdown_timeout", { signal });
      process.exit(0);
    }, SHUTDOWN_TIMEOUT_MS);
    timer.unref();

    server.close(() => {
      clearTimeout(timer);
      writeLog("INFO", "shutdown_complete", { signal });
      process.exit(0);
    });
  }

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { spawn } from "node:child_process";
import { networkInterfaces } from "node:os";

const root = resolve(process.cwd(), "dist");
const indexFile = join(root, "index.html");

if (!existsSync(indexFile)) {
  console.error("找不到 dist/index.html。请先运行: npm install && npm run build");
  process.exit(1);
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
};

function sendFile(res, filePath) {
  const ext = extname(filePath).toLowerCase();
  res.writeHead(200, {
    "Content-Type": mime[ext] ?? "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
  });
  createReadStream(filePath).pipe(res);
}

function handler(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    res.end("Bad request");
    return;
  }

  if (pathname === "/") pathname = "/index.html";
  const filePath = normalize(join(root, pathname));

  if (!filePath.startsWith(root)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (existsSync(filePath) && statSync(filePath).isFile()) {
    sendFile(res, filePath);
    return;
  }

  sendFile(res, indexFile);
}

function openBrowser(url) {
  const commands = {
    win32: ["cmd", ["/c", "start", "", url]],
    darwin: ["open", [url]],
    linux: ["xdg-open", [url]],
  };
  const entry = commands[process.platform];
  if (!entry) return;
  try {
    const child = spawn(entry[0], entry[1], { detached: true, stdio: "ignore" });
    child.unref();
  } catch {
    // The URL is printed anyway.
  }
}

function localAddresses() {
  const list = [];
  for (const infos of Object.values(networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family === "IPv4" && !info.internal) list.push(info.address);
    }
  }
  return list;
}

const args = process.argv.slice(2);
const lan = args.includes("--lan");
const openBrowserFlag = !args.includes("--no-open");

function listen(port, attempt = 0) {
  const server = http.createServer(handler);
  server.once("error", (error) => {
    if (error.code === "EADDRINUSE" && attempt < 20) {
      listen(port + 1, attempt + 1);
      return;
    }
    console.error(error.message);
    process.exit(1);
  });
  server.listen(port, lan ? "0.0.0.0" : "127.0.0.1", () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log("");
    console.log("  DEAD AIR / 死寂频段");
    console.log(`  ${url}`);
    if (lan) {
      const addresses = localAddresses();
      if (addresses.length) {
        console.log("");
        console.log("  同一 Wi-Fi / 局域网内，用这些地址打开：");
        for (const address of addresses) console.log(`  http://${address}:${port}/`);
      }
      console.log("");
      console.log("  如弹出防火墙提示，请允许 Node.js 访问专用网络。");
    }
    console.log("  Ctrl+C 停止服务");
    console.log("");
    if (openBrowserFlag) openBrowser(url);
  });
}

const preferred = Number(args.find((arg) => /^\d+$/.test(arg))) || 5199;
listen(preferred);

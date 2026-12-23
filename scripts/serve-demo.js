// Serve the built demo (demo/dist) on http://localhost:8080 for a local preview.
//
//   npm run demo                 build, then serve
//   PORT=3000 npm run demo       another port
//
// Static files only, bound to 127.0.0.1. Not for production use.

const http = require("http");
const fs = require("fs");
const path = require("path");

const DIR = path.resolve(__dirname, "..", "demo", "dist");
const PORT = Number(process.env.PORT) || 8080;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png"
};

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://localhost").pathname).replace(/^\/+/, "") || "index.html";
  const file = path.resolve(DIR, name);
  if (!file.startsWith(DIR + path.sep) || !Object.prototype.hasOwnProperty.call(TYPES, path.extname(file)) || !fs.existsSync(file)) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found. Run npm run build:demo first.\n");
    return;
  }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`DCA Coach demo: http://localhost:${PORT}/ (Ctrl+C to stop)\n`);
});

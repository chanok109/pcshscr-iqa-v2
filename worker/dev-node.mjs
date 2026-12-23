// ทดสอบในเครื่องแทน `wrangler dev` (เครื่องที่ Windows Smart App Control บล็อก workerd.exe)
// รัน index.js ใน Node โดยใช้ node:sqlite แทน D1 — ข้อมูลอยู่ที่ .wrangler/dev-node.sqlite
// ใช้: node dev-node.mjs   แล้วเปิด http://localhost:8787  (DEV_EMAIL อ่านจาก .dev.vars)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import worker from "./index.js";

const DIR = import.meta.dirname;
const SITE = path.resolve(DIR, "../site");
fs.mkdirSync(path.join(DIR, ".wrangler"), { recursive: true });
const sqlite = new DatabaseSync(path.join(DIR, ".wrangler", "dev-node.sqlite"));
for (const f of fs.readdirSync(path.join(DIR, "migrations")).sort()) sqlite.exec(fs.readFileSync(path.join(DIR, "migrations", f), "utf8"));

// D1 เฉพาะส่วนที่ index.js ใช้: prepare().bind().first/all/run และ batch (transaction)
const stmt = (sql, args = []) => ({
  sql, args,
  bind: (...a) => stmt(sql, a),
  first: async () => sqlite.prepare(sql).get(...args) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...args) }),
  run: async () => ({ meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) } }),
});
const DB = {
  prepare: (sql) => stmt(sql),
  async batch(list) {
    sqlite.exec("BEGIN");
    try {
      const out = list.map((s) => ({ meta: { changes: Number(sqlite.prepare(s.sql).run(...s.args).changes) } }));
      sqlite.exec("COMMIT");
      return out;
    } catch (e) { sqlite.exec("ROLLBACK"); throw e; }
  },
};

const vars = Object.fromEntries(
  (fs.existsSync(path.join(DIR, ".dev.vars")) ? fs.readFileSync(path.join(DIR, ".dev.vars"), "utf8") : "")
    .split(/\r?\n/).filter((l) => /^\w+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };
const ASSETS = {
  async fetch(req) {
    let file = path.join(SITE, decodeURIComponent(new URL(req.url).pathname));
    if (!file.startsWith(SITE)) return new Response("Forbidden", { status: 403 });
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) return new Response("Not Found", { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" } });
  },
};
const env = { ...vars, DB, ASSETS };

const PORT = Number(process.env.PORT || 8787);
http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await worker.fetch(new Request(`http://localhost:${PORT}${req.url}`, {
    method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
  }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, "127.0.0.1", () => console.log(`IQA (Node + SQLite แทน D1): http://localhost:${PORT}/`));

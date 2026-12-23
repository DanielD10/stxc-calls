// Local stand-in for Vercel routing (middleware → api → static), for browser tests only.
import { mock } from "node:test";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const fake = await import("./fake-blob.js");
mock.module("@vercel/blob", { namedExports: fake });
process.env.CALLS_PASS_SALT ||= "devsalt";
process.env.CALLS_PASS_HASH ||= createHash("sha256").update("devsalt:dev-code").digest("hex");
const mw = (await import("../middleware.js")).default;
const api = { "/api/login": await import("../api/login.js"), "/api/logout": await import("../api/logout.js"), "/api/leads": await import("../api/leads.js") };
const types = { html: "text/html", json: "application/json", png: "image/png", webmanifest: "application/manifest+json", txt: "text/plain" };
const matchMw = (p) => !/^\/(login|api\/login|api\/logout|robots\.txt)/.test(p);
createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const url = new URL(req.url, "http://127.0.0.1:8822");
  const request = new Request(url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
  let out = matchMw(url.pathname) ? await mw(request) : undefined;
  if (!out && api[url.pathname]) { const h = api[url.pathname][req.method]; out = h ? await h(request) : new Response("405", { status: 405 }); }
  if (!out) {
    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!p.includes(".")) p += ".html";
    try { const b = await readFile("public" + p); out = new Response(b, { headers: { "Content-Type": types[p.split(".").pop()] || "application/octet-stream" } }); }
    catch { out = new Response("Not found", { status: 404 }); }
  }
  const headers = {}; out.headers.forEach((v, k) => { headers[k] = v; });
  res.writeHead(out.status, headers); res.end(Buffer.from(await out.arrayBuffer()));
}).listen(8822, () => console.log("dev server on 8822"));

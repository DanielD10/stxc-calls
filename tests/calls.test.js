import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

const fake = await import("./fake-blob.js");
mock.module("@vercel/blob", { namedExports: fake });

const SALT = "testsalt", CODE = "stxc-test-code";
process.env.CALLS_PASS_SALT = SALT;
process.env.CALLS_PASS_HASH = createHash("sha256").update(`${SALT}:${CODE}`).digest("hex");

const lib = await import("../api/_lib.js");
const login = await import("../api/login.js");
const leads = await import("../api/leads.js");
const mw = (await import("../middleware.js")).default;

const SITE = "https://stxc-calls.vercel.app";
const token = await lib.sessionToken();
const authed = { cookie: `stxc_calls=${token}` };

beforeEach(() => { fake.store.clear(); fake.hooks.beforePut = null; });

const form = (code, ip = "198.51.100.1") => new Request(SITE + "/api/login", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "x-forwarded-for": ip }, body: "passcode=" + encodeURIComponent(code),
});

test("login: right passcode sets a year-long, HttpOnly cookie and goes to the list", async () => {
  const r = await login.POST(form(CODE));
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/");
  const c = r.headers.get("set-cookie");
  assert.match(c, /^stxc_calls=[0-9a-f]{64};/);
  assert.match(c, /HttpOnly/); assert.match(c, /Secure/); assert.match(c, /Max-Age=31536000/);
});

test("login: wrong passcode goes back with an error and no cookie", async () => {
  const r = await login.POST(form("nope", "198.51.100.2"));
  assert.equal(r.headers.get("location"), "/login?bad=1");
  assert.equal(r.headers.get("set-cookie"), null);
});

test("login: too many guesses from one address get slowed down", async () => {
  let last;
  for (let i = 0; i < 9; i++) last = await login.POST(form("guess" + i, "198.51.100.9"));
  assert.equal(last.headers.get("location"), "/login?wait=1");
});

test("middleware: no cookie → pages redirect to sign-in, API gets 401", async () => {
  const page = await mw(new Request(SITE + "/"));
  assert.equal(page.status, 303);
  assert.equal(new URL(page.headers.get("location")).pathname, "/login");
  const data = await mw(new Request(SITE + "/data.json"));
  assert.equal(data.status, 303);
  const api = await mw(new Request(SITE + "/api/leads"));
  assert.equal(api.status, 401);
});

test("middleware: right cookie lets the request through; a forged one doesn't", async () => {
  assert.equal(await mw(new Request(SITE + "/", { headers: authed })), undefined);
  const bad = await mw(new Request(SITE + "/", { headers: { cookie: "stxc_calls=" + "0".repeat(64) } }));
  assert.equal(bad.status, 303);
});

test("leads API: refuses without the cookie even if middleware is skipped", async () => {
  assert.equal((await leads.GET(new Request(SITE + "/api/leads"))).status, 401);
  const r = await leads.PUT(new Request(SITE + "/api/leads", { method: "PUT", body: JSON.stringify({ id: "675823", status: "called" }) }));
  assert.equal(r.status, 401);
});

const putLead = (body, headers = {}) => leads.PUT(new Request(SITE + "/api/leads", {
  method: "PUT", headers: { ...authed, origin: SITE, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
}));

test("leads API: save a call, read it back", async () => {
  const r = await putLead({ id: "675823", status: "called", note: "Talked to Joe", email: "admin@example.com", contact: "Joe" });
  assert.equal(r.status, 200);
  const all = await (await leads.GET(new Request(SITE + "/api/leads", { headers: authed }))).json();
  assert.equal(all.leads["675823"].status, "called");
  assert.equal(all.leads["675823"].note, "Talked to Joe");
  assert.equal(all.leads["675823"].email, "admin@example.com");
});

test("leads API: a second change keeps the first (note stays when status changes)", async () => {
  await putLead({ id: "675823", note: "Call back Monday" });
  await putLead({ id: "675823", status: "meeting" });
  const all = await (await leads.GET(new Request(SITE + "/api/leads", { headers: authed }))).json();
  assert.equal(all.leads["675823"].note, "Call back Monday");
  assert.equal(all.leads["675823"].status, "meeting");
});

test("leads API: two people saving at once don't wipe each other out", async () => {
  await putLead({ id: "675823", status: "called" });
  let sneak = true;
  // Someone else's save lands between our read and our write.
  fake.hooks.beforePut = async () => {
    if (!sneak) return;
    sneak = false;
    const cur = JSON.parse(fake.store.get("leads.json").body);
    cur["455855"] = { status: "won", at: Date.now() };
    fake.store.set("leads.json", { body: JSON.stringify(cur), etag: '"other"' });
  };
  const r = await putLead({ id: "675823", note: "mine" });
  assert.equal(r.status, 200);
  const all = await (await leads.GET(new Request(SITE + "/api/leads", { headers: authed }))).json();
  assert.equal(all.leads["455855"].status, "won");
  assert.equal(all.leads["675823"].note, "mine");
});

test("leads API: rejects junk", async () => {
  assert.equal((await putLead({ id: "../x", status: "called" })).status, 400);
  assert.equal((await putLead({ id: "675823", status: "hacked" })).status, 400);
  assert.equal((await putLead({ id: "675823", email: "not an email" })).status, 400);
  assert.equal((await putLead({ id: "675823", status: "called" }, { origin: "https://evil.example" })).status, 403);
});

test("leads API: drops fields it doesn't know and trims long notes", async () => {
  await putLead({ id: "675823", note: "x".repeat(5000), admin: true });
  const all = await (await leads.GET(new Request(SITE + "/api/leads", { headers: authed }))).json();
  assert.equal(all.leads["675823"].note.length, 2000);
  assert.equal("admin" in all.leads["675823"], false);
});

test("leads API: saves a follow-up date and a bid amount, rejects bad ones", async () => {
  assert.equal((await putLead({ id: "675823", next: "2027-01-08", bid: 485000 })).status, 200);
  const all = await (await leads.GET(new Request(SITE + "/api/leads", { headers: authed }))).json();
  assert.equal(all.leads["675823"].next, "2027-01-08");
  assert.equal(all.leads["675823"].bid, 485000);
  assert.equal((await putLead({ id: "675823", next: "next week" })).status, 400);
  assert.equal((await putLead({ id: "675823", bid: -5 })).status, 400);
  assert.equal((await putLead({ id: "675823", bid: null })).status, 200);
});

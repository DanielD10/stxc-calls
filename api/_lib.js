// Shared helpers: passcode check, session cookie, and the shared leads file.
import { get, put, BlobPreconditionFailedError } from "@vercel/blob";

export const COOKIE = "stxc_calls";
const YEAR = 60 * 60 * 24 * 365;
const FILE = "leads.json";
const STATUSES = new Set(["todo", "called", "meeting", "bid", "won", "no"]);

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Constant-time compare for two strings of the same length.
export function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const configured = () => Boolean(process.env.CALLS_PASS_HASH && process.env.CALLS_PASS_SALT);
export const sessionToken = () => sha256Hex(`${process.env.CALLS_PASS_SALT}:session:${process.env.CALLS_PASS_HASH}`);
export const checkPasscode = async (code) =>
  Boolean(code) && same(await sha256Hex(`${process.env.CALLS_PASS_SALT}:${code}`), process.env.CALLS_PASS_HASH);

export function readCookie(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return "";
}

export async function signedIn(request) {
  if (!configured()) return false;
  return same(readCookie(request, COOKIE), await sessionToken());
}

export const sessionCookie = (token) => `${COOKIE}=${token}; Path=/; Max-Age=${YEAR}; HttpOnly; Secure; SameSite=Lax`;
export const clearCookie = () => `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export function json(status, obj, extra = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

// What one lead may hold. Anything else is dropped. Returns null when invalid.
export function cleanLead(input, prev = {}) {
  if (!input || typeof input !== "object") return null;
  const out = { ...prev };
  if ("status" in input) {
    if (!STATUSES.has(input.status)) return null;
    out.status = input.status;
  }
  for (const [k, max] of [["note", 2000], ["contact", 120]]) {
    if (k in input) out[k] = String(input[k] ?? "").slice(0, max);
  }
  if ("email" in input) {
    const e = String(input.email ?? "").trim().slice(0, 200);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return null;
    out.email = e;
  }
  if ("next" in input) {
    const v = String(input.next ?? "");
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    out.next = v;
  }
  if ("bid" in input) {
    if (input.bid === null || input.bid === "") out.bid = null;
    else {
      const b = Number(input.bid);
      if (!Number.isFinite(b) || b < 0 || b > 1e9) return null;
      out.bid = Math.round(b);
    }
  }
  if ("emailedAt" in input) {
    const t = Number(input.emailedAt);
    if (!Number.isFinite(t) || t < 0) return null;
    out.emailedAt = t;
  }
  out.at = Date.now();
  return out;
}

export const validId = (id) => typeof id === "string" && /^[0-9A-Za-z]{6}$/.test(id);

// ---- the shared leads file (one private blob) ----
async function readFile() {
  const r = await get(FILE, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) return { leads: {}, etag: null };
  const text = await new Response(r.stream).text();
  let leads = {};
  try { leads = JSON.parse(text) || {}; } catch { leads = {}; }
  return { leads, etag: r.blob.etag };
}

export async function allLeads() {
  return (await readFile()).leads;
}

// Read, change one lead, write back only if nobody else wrote in between.
export async function updateLead(id, patch) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { leads, etag } = await readFile();
    const next = cleanLead(patch, leads[id] || {});
    if (!next) return { error: "bad" };
    leads[id] = next;
    try {
      await put(FILE, JSON.stringify(leads), {
        access: "private",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: Boolean(etag),
        ...(etag ? { ifMatch: etag } : {}),
        cacheControlMaxAge: 60,
      });
      return { lead: next, leads };
    } catch (err) {
      const conflict = err instanceof BlobPreconditionFailedError || /already exists|precondition/i.test(String(err?.message));
      if (!conflict) throw err;
      await new Promise((r) => setTimeout(r, 100 + Math.random() * 300));
    }
  }
  return { error: "busy" };
}

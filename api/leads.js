import { allLeads, json, signedIn, updateLead, validId } from "./_lib.js";

// GET  /api/leads          → every saved call, status, note and email
// PUT  /api/leads  {id,…}  → change one nursing home's entry
export async function GET(request) {
  if (!(await signedIn(request))) return json(401, { ok: false, error: "Sign in first" });
  try {
    return json(200, { ok: true, leads: await allLeads() });
  } catch {
    return json(502, { ok: false, error: "Storage unavailable" });
  }
}

export async function PUT(request) {
  if (!(await signedIn(request))) return json(401, { ok: false, error: "Sign in first" });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json(403, { ok: false, error: "Wrong origin" });
  const text = await request.text();
  if (text.length > 8 * 1024) return json(413, { ok: false, error: "Too large" });
  let body;
  try { body = JSON.parse(text); } catch { return json(400, { ok: false, error: "Bad JSON" }); }
  const { id, ...patch } = body || {};
  if (!validId(id)) return json(400, { ok: false, error: "Bad id" });
  try {
    const r = await updateLead(id, patch);
    if (r.error === "bad") return json(400, { ok: false, error: "Bad lead" });
    if (r.error === "busy") return json(409, { ok: false, error: "Busy, try again" });
    return json(200, { ok: true, lead: r.lead, leads: r.leads });
  } catch {
    return json(502, { ok: false, error: "Storage unavailable" });
  }
}

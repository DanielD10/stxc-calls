import { checkPasscode, configured, sessionCookie, sessionToken } from "./_lib.js";

// Simple per-instance brake on guessing: 8 tries per 10 minutes per address.
const tries = new Map();
function tooMany(ip) {
  const now = Date.now();
  const list = (tries.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  list.push(now);
  tries.set(ip, list);
  if (tries.size > 5000) tries.clear();
  return list.length > 8;
}

const go = (to, cookie) =>
  new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) } });

export async function POST(request) {
  if (!configured()) return go("/login?setup=1");
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) return go("/login?wait=1");
  let code = "";
  try {
    code = String((await request.formData()).get("passcode") || "").trim();
  } catch { /* empty form */ }
  if (!(await checkPasscode(code))) return go("/login?bad=1");
  return go("/", sessionCookie(await sessionToken()));
}

export function GET() {
  return go("/login");
}

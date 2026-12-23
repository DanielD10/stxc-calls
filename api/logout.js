import { clearCookie } from "./_lib.js";

export function POST() {
  return new Response(null, { status: 303, headers: { Location: "/login", "Set-Cookie": clearCookie(), "Cache-Control": "no-store" } });
}

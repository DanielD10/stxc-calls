// Every page and file needs the team passcode first (except the sign-in page).
// The API routes check again on their own.
export const config = {
  matcher: "/((?!login|api/login|api/logout|robots\\.txt).*)",
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cookie(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return "";
}

export default async function middleware(request) {
  const { CALLS_PASS_HASH: hash, CALLS_PASS_SALT: salt } = process.env;
  const url = new URL(request.url);
  const ok = hash && salt && cookie(request, "stxc_calls") === (await sha256Hex(`${salt}:session:${hash}`));
  if (ok) return; // carry on to the page or file
  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ ok: false, error: "Sign in first" }), {
      status: 401,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  return Response.redirect(new URL("/login", url), 303);
}

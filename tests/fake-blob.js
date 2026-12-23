// In-memory stand-in for @vercel/blob, with ETags and conditional writes.
export class BlobPreconditionFailedError extends Error {}
export const store = new Map();
let n = 0;
export const hooks = { beforePut: null };
export async function get(path) {
  const v = store.get(path);
  if (!v) return null;
  return { statusCode: 200, stream: new Response(v.body).body, blob: { etag: v.etag, contentType: "application/json" } };
}
export async function put(path, body, opts = {}) {
  if (hooks.beforePut) await hooks.beforePut(path);
  const cur = store.get(path);
  if (cur && !opts.allowOverwrite) throw new Error("This blob already exists");
  if (opts.ifMatch && (!cur || cur.etag !== opts.ifMatch)) throw new BlobPreconditionFailedError("precondition failed");
  const etag = `"e${++n}"`;
  store.set(path, { body: String(body), etag });
  return { pathname: path, etag };
}

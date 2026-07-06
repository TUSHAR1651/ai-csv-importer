/**
 * CORS origin policy.
 *
 * The browser must see its own origin echoed back in Access-Control-Allow-Origin
 * or it blocks the response. A single hardcoded origin is brittle across
 * deploys (Vercel preview URLs change per commit), so we allow:
 *   - anything in FRONTEND_ORIGIN (a comma-separated allowlist), or "*" for all
 *   - local development hosts (localhost / 127.0.0.1, any port)
 *   - common assignment hosting domains (*.vercel.app, *.onrender.com, *.netlify.app)
 */
const ALLOWED_HOST_SUFFIXES = [".vercel.app", ".onrender.com", ".netlify.app"];

export function isOriginAllowed(origin: string, configured: string): boolean {
  const allowlist = configured
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (allowlist.includes("*")) return true;
  if (allowlist.includes(origin)) return true;

  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (host === "localhost" || host === "127.0.0.1") return true;
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

/** Build the `origin` callback for the `cors` middleware. */
export function corsOrigin(configured: string) {
  return (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
  ): void => {
    // Non-browser clients (curl, health checks, server-to-server) send no
    // Origin header — always allow them.
    if (!origin) {
      callback(null, true);
      return;
    }
    callback(null, isOriginAllowed(origin, configured));
  };
}

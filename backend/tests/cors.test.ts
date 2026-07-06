import { describe, expect, it } from "vitest";
import { corsOrigin, isOriginAllowed } from "../src/utils/cors.js";

describe("isOriginAllowed", () => {
  const configured = "https://myapp.example.com";

  it("allows an exact configured origin", () => {
    expect(isOriginAllowed("https://myapp.example.com", configured)).toBe(true);
  });

  it("allows any entry of a comma-separated allowlist", () => {
    const list = "https://a.com, https://b.com";
    expect(isOriginAllowed("https://a.com", list)).toBe(true);
    expect(isOriginAllowed("https://b.com", list)).toBe(true);
    expect(isOriginAllowed("https://c.com", list)).toBe(false);
  });

  it('allows everything when configured as "*"', () => {
    expect(isOriginAllowed("https://anything.io", "*")).toBe(true);
  });

  it("always allows localhost and 127.0.0.1 on any port", () => {
    expect(isOriginAllowed("http://localhost:3000", configured)).toBe(true);
    expect(isOriginAllowed("http://localhost:5173", configured)).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:8080", configured)).toBe(true);
  });

  it("allows Vercel / Render / Netlify hosts automatically", () => {
    expect(isOriginAllowed("https://ai-csv-importer.vercel.app", configured)).toBe(true);
    expect(isOriginAllowed("https://ai-csv-importer-git-main.vercel.app", configured)).toBe(true);
    expect(isOriginAllowed("https://foo.onrender.com", configured)).toBe(true);
    expect(isOriginAllowed("https://foo.netlify.app", configured)).toBe(true);
  });

  it("rejects an unrelated origin", () => {
    expect(isOriginAllowed("https://evil.example.org", configured)).toBe(false);
  });

  it("rejects a look-alike suffix that is not a real subdomain", () => {
    expect(isOriginAllowed("https://vercel.app.evil.com", configured)).toBe(false);
    expect(isOriginAllowed("https://notlocalhost.com", configured)).toBe(false);
  });

  it("rejects a malformed origin", () => {
    expect(isOriginAllowed("not a url", configured)).toBe(false);
  });
});

describe("corsOrigin callback", () => {
  const check = corsOrigin("https://myapp.example.com");

  it("allows requests with no Origin header (curl, health checks)", () => {
    let allowed: boolean | undefined;
    check(undefined, (_e, a) => (allowed = a));
    expect(allowed).toBe(true);
  });

  it("reflects the allow decision for a browser origin", () => {
    let allowed: boolean | undefined;
    check("https://foo.vercel.app", (_e, a) => (allowed = a));
    expect(allowed).toBe(true);

    check("https://evil.com", (_e, a) => (allowed = a));
    expect(allowed).toBe(false);
  });
});

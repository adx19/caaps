import { describe, expect, it } from "vite-plus/test";
import { securityHeaders, siteUrl } from "./site.ts";

const get = (h: { key: string; value: string }[], key: string) =>
  h.find((x) => x.key === key)?.value;

describe("securityHeaders", () => {
  it("lets the page talk only to itself and the Supabase project, and never be framed", () => {
    const h = securityHeaders("https://abc.supabase.co", true);
    const csp = get(h, "Content-Security-Policy")!;
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co");
    expect(csp).toContain("form-action 'self' https://abc.supabase.co https://accounts.google.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("img-src 'self' data: blob: https://lh3.googleusercontent.com");
    expect(csp).not.toContain("unsafe-eval");
    expect(get(h, "X-Content-Type-Options")).toBe("nosniff");
    expect(get(h, "Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(get(h, "X-Frame-Options")).toBe("DENY");
    expect(get(h, "Strict-Transport-Security")).toMatch(/max-age=\d+/);
  });

  it("uses only the origin of the Supabase URL", () => {
    const csp = get(
      securityHeaders("http://127.0.0.1:54321/rest/v1", true),
      "Content-Security-Policy",
    );
    expect(csp).toContain("connect-src 'self' http://127.0.0.1:54321;");
  });

  it("leaves the policy out in development, where Next needs eval for fast refresh", () => {
    expect(
      get(securityHeaders("https://abc.supabase.co", false), "Content-Security-Policy"),
    ).toBeUndefined();
  });
});

describe("siteUrl", () => {
  it("uses Vercel's production domain when set, else localhost", () => {
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "caaps.vercel.app" })).toBe(
      "https://caaps.vercel.app",
    );
    expect(siteUrl({})).toBe("http://localhost:3000");
  });
});

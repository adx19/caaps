/** The site's own address: Vercel's production domain when deployed, else the local dev server. */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const host = env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? `https://${host}` : "http://localhost:3000";
}

/**
 * Response headers for every page. The content policy allows only this site and the Supabase project
 * (Google sign-in goes there and on to Google); Next's inline start-up scripts need 'unsafe-inline'.
 * Development skips the policy, as fast refresh needs eval.
 */
export function securityHeaders(supabaseUrl: string, production: boolean) {
  const supabase = new URL(supabaseUrl).origin;
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    // Google profile pictures on "Your ledger".
    "img-src 'self' data: blob: https://lh3.googleusercontent.com",
    "font-src 'self'",
    `connect-src 'self' ${supabase}`,
    `form-action 'self' ${supabase} https://accounts.google.com`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
  return [
    ...(production ? [{ key: "Content-Security-Policy", value: `${csp};` }] : []),
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  ];
}

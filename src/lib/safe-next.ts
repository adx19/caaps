const BASE = "https://caaps.invalid";
const FALLBACK = "/papers";

const sameSite = (path: string) => {
  try {
    return new URL(path, BASE).origin === BASE;
  } catch {
    return false;
  }
};

/** Where to go after sign-in: only a path on this site, so a crafted link cannot send users elsewhere. */
export function safeNext(value: string | null): string {
  if (!value?.startsWith("/") || !sameSite(value)) return FALLBACK;
  const u = new URL(value, BASE);
  const out = u.pathname + u.search + u.hash;
  return sameSite(out) && !out.startsWith("//") ? out : FALLBACK;
}

import { execSync } from "node:child_process";
import * as z from "zod";

const StackEnv = z.object({
  API_URL: z.url(),
  PUBLISHABLE_KEY: z.string().min(1),
  SECRET_KEY: z.string().min(1),
});
export type LocalStack = { url: string; publishableKey: string; secretKey: string };

/**
 * Keys of the local Supabase stack (Docker), read from `supabase status`.
 * Browser tests sign in with a test user made here; this refuses any non-local project,
 * so the test login can never touch production.
 */
export function localStack(): LocalStack {
  return parseLocalStack(
    execSync("pnpm exec supabase status -o env", { encoding: "utf8", stdio: "pipe" }),
  );
}

/** Reads `supabase status -o env` output; throws unless the API is on this computer. */
export function parseLocalStack(out: string): LocalStack {
  const raw: Record<string, string> = {};
  for (const m of out.matchAll(/^([A-Z_]+)="?([^"\r\n]*)"?\r?$/gm)) raw[m[1]!] = m[2]!;
  const env = StackEnv.parse(raw);
  const host = new URL(env.API_URL).hostname;
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("Browser tests run only against the local Supabase stack.");
  return { url: env.API_URL, publishableKey: env.PUBLISHABLE_KEY, secretKey: env.SECRET_KEY };
}

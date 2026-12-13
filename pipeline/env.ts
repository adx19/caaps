import { existsSync } from "node:fs";
import path from "node:path";
import * as z from "zod";

export const ROOT = path.resolve(import.meta.dirname, "..");

const Env = z.object({
  GEMINI_API_KEY: z.string().min(10).optional(),
  REFERENCE_DIR: z.string().min(1).default("../reference"),
  CONTENT_DIR: z.string().min(1).default("../content"),
  NEXT_PUBLIC_SUPABASE_URL: z.url().optional(),
  SUPABASE_SECRET_KEY: z.string().min(20).optional(),
});

/** The .env to load: the repo's own, else the one in the folder above the repo (kept outside git), else none. */
export function envFile(root: string): string | null {
  for (const f of [path.join(root, ".env"), path.join(root, "..", ".env")])
    if (existsSync(f)) return path.resolve(f);
  return null;
}

/** Reads .env (if present) and the process environment, validated with Zod. Paths resolve from the repo root. */
export function loadEnv() {
  const file = envFile(ROOT);
  if (file) process.loadEnvFile(file);
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(
      `Bad environment: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
    );
  }
  return {
    geminiKey: parsed.data.GEMINI_API_KEY,
    referenceDir: path.resolve(ROOT, parsed.data.REFERENCE_DIR),
    contentDir: path.resolve(ROOT, parsed.data.CONTENT_DIR),
    supabaseUrl: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    supabaseSecretKey: parsed.data.SUPABASE_SECRET_KEY,
  };
}
export type Env = ReturnType<typeof loadEnv>;

import { loadEnv, type Env } from "../env.ts";
import { geminiTransport, type Transport } from "../gemini.ts";
import { contentPaths, type Paths } from "../store.ts";

export type Ctx = { env: Env; paths: Paths; transport: () => Transport };

export function makeContext(): Ctx {
  const env = loadEnv();
  const paths = contentPaths(env.contentDir);
  let t: Transport | undefined;
  return {
    env,
    paths,
    transport: () => {
      if (!env.geminiKey)
        throw new Error("GEMINI_API_KEY is not set (put it in .env; see .env.example)");
      return (t ??= geminiTransport(env.geminiKey, paths.fileCache));
    },
  };
}

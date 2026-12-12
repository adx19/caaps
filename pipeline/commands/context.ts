import { config } from "../config.ts";
import { loadEnv, type Env } from "../env.ts";
import { geminiTransport, type Transport } from "../gemini.ts";
import { contentPaths, type Paths } from "../store.ts";
import { callsToday, guardQuota } from "../usage.ts";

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
      const inner = geminiTransport(env.geminiKey, paths.fileCache);
      // Every request is counted, and none is sent past the model's daily limit in config.
      return (t ??= {
        send: (req) => {
          guardQuota(paths.callLog, req.model, config.rpd);
          return inner.send(req);
        },
      });
    },
  };
}

/** `pnpm quota`: today's requests per model (Pacific day) against the daily limits in config. */
export function quota(ctx: Ctx) {
  const used = callsToday(ctx.paths.callLog);
  const jobs = new Map<string, string[]>();
  for (const [job, model] of Object.entries(config.models))
    jobs.set(model, [...(jobs.get(model) ?? []), job]);
  for (const m of Object.keys(used)) if (!jobs.has(m)) jobs.set(m, []);
  console.log("Gemini requests today (resets 13:30 IST):");
  for (const [model, js] of jobs) {
    const n = used[model] ?? 0;
    const limit = config.rpd[model];
    console.log(
      `  ${model.padEnd(24)} ${String(n).padStart(4)} used, ${limit == null ? "limit not set" : `${Math.max(0, limit - n)} of ${limit} left`}  (${js.join(", ") || "no job"})`,
    );
  }
}

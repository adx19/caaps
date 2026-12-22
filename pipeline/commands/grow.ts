import path from "node:path";
import * as z from "zod";
import { PaperCode } from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import { istDay } from "../lib/backup.ts";
import { dStats, growOrder } from "../lib/grow.ts";
import { list, readJson } from "../store.ts";
import type { Ctx } from "./context.ts";
import { dgen } from "./dgen.ts";
import { gen } from "./gen.ts";
import { owner } from "./review.ts";

const Stats = z.array(
  z.object({
    paper: z.string(),
    live: z.number().int(),
    max_seen: z.number().int(),
    dlive: z.number().int(),
    dmax_seen: z.number().int(),
  }),
);
const BatchDay = z.object({ paper: z.string(), created_at: z.string() });

/** Papers with a batch (MCQ dir/pattern, or descriptive) created on this India day. */
function grownOn(dir: string, re: RegExp, day: string) {
  return new Set(
    list(dir, re)
      .map((f) => readJson(path.join(dir, f), BatchDay))
      .filter((b) => istDay(new Date(b.created_at)) === day)
      .map((b) => b.paper),
  );
}

/**
 * `pnpm grow`: reads each paper's pool on the hosted project and writes one new Gemini batch for each paper whose
 * most active student has few questions left unseen, lowest first, at most one a paper per India day: MCQs below
 * config.grow.belowUnseen (gen), descriptive questions below config.grow.dBelowUnseen (dgen). Checking and loading
 * follow in the daily run (run-batches.ps1). A quota stop ends the run; the planned batch resumes on the next run.
 * With `plan` (`--plan`) it only prints the "GROW PLANNED" lines and writes nothing: the daily run reads them to
 * keep the writer's quota for growth.
 */
export async function grow(ctx: Ctx, plan = false) {
  const { data, error } = await owner(ctx).rpc("pool_stats");
  if (error) throw new Error(`pool_stats: ${error.message}`);
  const stats = Stats.parse(data).filter((x) => PaperCode.safeParse(x.paper).success);
  const today = istDay(new Date());
  const grownToday = grownOn(ctx.paths.batchesDir, /^P[1-6]-B\d{3}\.json$/, today);
  const dGrownToday = grownOn(ctx.paths.dbatchesDir, /^P[1-6]-D\d{3}\.json$/, today);
  const { belowUnseen, standalone, cases, dBelowUnseen, dCount } = config.grow;
  for (const s of stats)
    console.log(
      `${s.paper}: MCQs ${s.live} live, ${s.live - s.max_seen} unseen for the most active student${grownToday.has(s.paper) ? " (grown today)" : ""}; descriptive ${s.dlive} live, ${s.dlive - s.dmax_seen} unseen${dGrownToday.has(s.paper) ? " (grown today)" : ""}`,
    );
  const order = growOrder(stats, belowUnseen, grownToday);
  const dOrder = growOrder(dStats(stats), dBelowUnseen, dGrownToday);
  if (!order.length && !dOrder.length)
    console.log(`No paper is low on unseen questions; nothing to write.`);
  if (plan) {
    for (const p of order)
      console.log(`GROW PLANNED ${p.paper}: ${standalone} MCQs + ${cases} case set(s)`);
    for (const p of dOrder) console.log(`GROW PLANNED ${p.paper}: ${dCount} descriptive questions`);
    return;
  }
  for (const p of order) {
    console.log(`GROW ${p.paper}: writing ${standalone} MCQs + ${cases} case set(s)`);
    await gen(ctx, PaperCode.parse(p.paper), standalone, cases);
  }
  for (const p of dOrder) {
    console.log(`GROW ${p.paper}: writing ${dCount} descriptive questions`);
    await dgen(ctx, PaperCode.parse(p.paper), dCount);
  }
}

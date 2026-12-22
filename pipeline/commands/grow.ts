import path from "node:path";
import * as z from "zod";
import { PaperCode } from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import { istDay } from "../lib/backup.ts";
import { growOrder } from "../lib/grow.ts";
import { list, readJson } from "../store.ts";
import type { Ctx } from "./context.ts";
import { gen } from "./gen.ts";
import { owner } from "./review.ts";

const Stats = z.array(
  z.object({ paper: z.string(), live: z.number().int(), max_seen: z.number().int() }),
);
const BatchDay = z.object({ paper: z.string(), created_at: z.string() });

/**
 * `pnpm grow`: reads each paper's pool on the hosted project and writes one new Gemini MCQ batch for each paper
 * whose most active student has fewer than config.grow.belowUnseen questions left unseen, lowest first, at most
 * one batch per paper per India day. Checking and loading follow in the daily run (run-batches.ps1). A quota stop
 * ends the run; the planned batch resumes on the next run.
 */
export async function grow(ctx: Ctx) {
  const { data, error } = await owner(ctx).rpc("pool_stats");
  if (error) throw new Error(`pool_stats: ${error.message}`);
  const stats = Stats.parse(data);
  const today = istDay(new Date());
  const grownToday = new Set(
    list(ctx.paths.batchesDir, /^P[1-6]-B\d{3}\.json$/)
      .map((f) => readJson(path.join(ctx.paths.batchesDir, f), BatchDay))
      .filter((b) => istDay(new Date(b.created_at)) === today)
      .map((b) => b.paper),
  );
  const { belowUnseen, standalone, cases } = config.grow;
  for (const s of stats.filter((x) => PaperCode.safeParse(x.paper).success))
    console.log(
      `${s.paper}: ${s.live} live, ${s.live - s.max_seen} unseen for the most active student${grownToday.has(s.paper) ? " (grown today)" : ""}`,
    );
  const order = growOrder(stats, belowUnseen, grownToday);
  if (!order.length)
    console.log(`No paper is below ${belowUnseen} unseen questions; nothing to write.`);
  for (const p of order) {
    console.log(`GROW ${p.paper}: writing ${standalone} questions + ${cases} case set(s)`);
    await gen(ctx, PaperCode.parse(p.paper), standalone, cases);
  }
}

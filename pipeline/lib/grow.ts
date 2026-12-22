import { PaperCode } from "../../src/lib/schema/index.ts";

/** One paper's pool on the hosted project: live questions, and the most any one student has seen. */
export type PoolStats = { paper: string; live: number; max_seen: number };
/** The same pool counts with dquestions in place of MCQs (pool_stats' dlive and dmax_seen). */
export type DPoolStats = PoolStats & { dlive: number; dmax_seen: number };

/** Descriptive counts in the shape growOrder reads, so descriptive growth follows the same rule. */
export const dStats = (stats: readonly DPoolStats[]): PoolStats[] =>
  stats.map((s) => ({ paper: s.paper, live: s.dlive, max_seen: s.dmax_seen }));

/**
 * Papers to top up today: those whose unseen pool for the most active student (live - max_seen) is below
 * `threshold`, not grown already today, the lowest first so a short Gemini quota goes where it is needed most.
 */
export function growOrder(
  stats: readonly PoolStats[],
  threshold: number,
  grownToday: ReadonlySet<string>,
) {
  return stats
    .filter((s) => PaperCode.safeParse(s.paper).success && !grownToday.has(s.paper))
    .map((s) => ({ ...s, unseen: s.live - s.max_seen }))
    .filter((s) => s.unseen < threshold)
    .sort((a, b) => a.unseen - b.unseen);
}

import type { PaperCode } from "../../src/lib/schema/index.ts";
import { rng } from "./rng.ts";

/** Part II as ICAI sets it (Jan 2026 papers): question number, marks and the section its sub-parts come from. */
export const PART2_PATTERN: Partial<
  Record<PaperCode, { question_no: number; marks: number; section: string | null }[]>
> = {
  P1: [1, 2, 3, 4, 5, 6].map((n) => ({ question_no: n, marks: 14, section: null })),
  P2: [1, 2, 3, 4, 5, 6].map((n) => ({ question_no: n, marks: 14, section: null })),
  P3: [
    ...[15, 10, 10, 10].map((m, i) => ({ question_no: i + 1, marks: m, section: "IT" })),
    ...[15, 10, 10, 10].map((m, i) => ({ question_no: i + 5, marks: m, section: "GST" })),
  ],
  P4: [1, 2, 3, 4, 5, 6].map((n) => ({ question_no: n, marks: 14, section: null })),
  P5: [1, 2, 3, 4, 5, 6].map((n) => ({ question_no: n, marks: 14, section: null })),
  P6: [
    ...[15, 10, 10, 10].map((m, i) => ({ question_no: i + 1, marks: m, section: "FM" })),
    ...[15, 10, 10, 10].map((m, i) => ({ question_no: i + 5, marks: m, section: "SM" })),
  ],
};

export type DItem = { local_id: string; marks: number; section: string | null; topic_code: string };
export type Part2Item = { question_no: number; label: string; local_id: string };

const LABELS = ["(a)", "(b)", "(c)", "(d)"];
const chapterOf = (topic: string) => topic.split(".").slice(0, 2).join(".");

/** 2 to 4 items, in the given order of preference, whose marks add up to target (depth-first). */
function pick(cands: readonly DItem[], target: number): DItem[] | null {
  const go = (from: number, left: number, chosen: DItem[]): DItem[] | null => {
    if (left === 0) return chosen.length >= 2 ? chosen : null;
    if (chosen.length === 4) return null;
    for (let i = from; i < cands.length; i++) {
      const c = cands[i]!;
      if (c.marks > left) continue;
      const r = go(i + 1, left - c.marks, [...chosen, c]);
      if (r) return r;
    }
    return null;
  };
  return go(0, target, []);
}

/**
 * Builds a full-paper mock's Part II from passed descriptive items not used in another full-paper mock: each
 * question is 2 to 4 items as sub-parts (a), (b), ... adding up to its marks; sub-parts may come from different
 * chapters, and chapters used less in this Part II are tried first.
 */
export function assemblePart2({
  paper,
  pool,
  used,
  rng,
}: {
  paper: PaperCode;
  pool: readonly DItem[];
  used: ReadonlySet<string>;
  rng: () => number;
}): { ok: true; items: Part2Item[] } | { ok: false; gap: string } {
  const pattern = PART2_PATTERN[paper];
  if (!pattern) return { ok: false, gap: `${paper} has no Part II pattern` };
  const taken = new Set(used);
  const chapterUse = new Map<string, number>();
  const shuffled = pool
    .map((p) => ({ p, r: rng() }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.p);
  const items: Part2Item[] = [];
  for (const q of pattern) {
    const cands = shuffled
      .filter((p) => !taken.has(p.local_id) && p.section === q.section)
      .sort(
        (a, b) =>
          (chapterUse.get(chapterOf(a.topic_code)) ?? 0) -
          (chapterUse.get(chapterOf(b.topic_code)) ?? 0),
      );
    const chosen = pick(cands, q.marks);
    if (!chosen)
      return {
        ok: false,
        gap: `${paper} Part II: Q${q.question_no} (${q.marks} marks) cannot be made from the ${cands.length} unused items left${q.section ? ` in ${q.section}` : ""}`,
      };
    chosen.forEach((c, i) => {
      taken.add(c.local_id);
      chapterUse.set(chapterOf(c.topic_code), (chapterUse.get(chapterOf(c.topic_code)) ?? 0) + 1);
      items.push({ question_no: q.question_no, label: LABELS[i]!, local_id: c.local_id });
    });
  }
  return { ok: true, items };
}

/**
 * Adds a Part II to each named mock that has none, in mock order, each from items no other full-paper mock uses.
 * A pool that cannot fill the next mock stops there (gap says why); later batches fill it on a later run.
 */
export function attachPart2({
  paper,
  mocks,
  pool,
  seed,
  tries = 50,
}: {
  paper: PaperCode;
  mocks: readonly { number: number; part2?: Part2Item[] | undefined }[];
  pool: readonly DItem[];
  seed: number;
  tries?: number;
}) {
  const used = new Set(mocks.flatMap((m) => m.part2 ?? []).map((x) => x.local_id));
  const added = new Map<number, Part2Item[]>();
  let gap: string | null = null;
  for (const m of [...mocks].sort((a, b) => a.number - b.number)) {
    if (m.part2?.length) continue;
    let last = "";
    for (let t = 0; t < tries && !added.has(m.number); t++) {
      const r = assemblePart2({ paper, pool, used, rng: rng(seed + t) });
      if (r.ok) {
        added.set(m.number, r.items);
        for (const x of r.items) used.add(x.local_id);
      } else last = r.gap;
    }
    if (!added.has(m.number)) {
      gap = `Mock ${m.number}: ${last}`;
      break;
    }
  }
  return { added, gap };
}

import { assemblePart2 } from "../../pipeline/lib/fullmock.ts";
import { assembleMocks, type PoolUnit } from "../../pipeline/lib/mocks.ts";
import * as z from "zod";
import { PaperCode, type Blueprint, type SectionName } from "./schema/index.ts";

/** A row of the mock_pool view: a live question without stem or key, and whether this student has seen it. */
export const PoolRow = z.object({
  id: z.guid(),
  case_id: z.guid().nullable(),
  topic_code: z.string(),
  marks: z.union([z.literal(1), z.literal(2)]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  section: z.string().nullable(),
  seen: z.boolean(),
});
export type PoolRow = z.infer<typeof PoolRow>;
/** A row of the dmock_pool view: a live descriptive question. */
export const DPoolRow = z.object({
  id: z.guid(),
  topic_code: z.string(),
  marks: z.number().int(),
  section: z.string().nullable(),
  seen: z.boolean(),
});
export type DPoolRow = z.infer<typeof DPoolRow>;
export type OwnMock =
  | {
      ok: true;
      questions: string[];
      dquestions: { id: string; question_no: number; label: string }[];
    }
  | { ok: false; gap: string };

const chapterOf = (topic: string) => topic.split(".").slice(0, 2).join(".");

/** Whole cases as one unit each, standalone questions one each; seen if any of its questions was. */
function units(pool: readonly PoolRow[]) {
  const byCase = new Map<string, PoolRow[]>();
  const out: { unit: PoolUnit; seen: boolean }[] = [];
  for (const q of pool) {
    if (q.case_id) byCase.set(q.case_id, [...(byCase.get(q.case_id) ?? []), q]);
    else out.push({ unit: { id: q.id, is_case: false, questions: [toPoolQ(q)] }, seen: q.seen });
  }
  for (const [id, qs] of byCase)
    out.push({
      unit: { id, is_case: true, questions: qs.map(toPoolQ) },
      seen: qs.some((q) => q.seen),
    });
  return out;
}
const toPoolQ = (q: PoolRow) => ({
  id: q.id,
  topic: chapterOf(q.topic_code),
  marks: q.marks,
  difficulty: q.difficulty,
  ...(q.section ? { section: q.section as SectionName } : {}),
});

/**
 * A fresh mock for one student by the named-mock rules (16 x 1 + 7 x 2, whole cases, topic and difficulty
 * tolerance, sections), from questions they have not seen if that is enough, else from the whole pool. A full
 * paper adds Part II by the ICAI pattern, unseen descriptive questions first.
 */
export function buildOwnMock(input: {
  paper: string;
  blueprint: Blueprint;
  pool: readonly PoolRow[];
  dpool: readonly DPoolRow[];
  full: boolean;
  rng: () => number;
}): OwnMock {
  const all = units(input.pool);
  const fresh = all.filter((u) => !u.seen).map((u) => u.unit);
  let gap = "";
  let questions: string[] | undefined;
  for (const pool of [fresh, all.map((u) => u.unit)]) {
    const r = assembleMocks({
      units: pool,
      blueprint: input.blueprint,
      count: 1,
      rng: input.rng,
      tries: 100,
    });
    if (r.mocks[0]) {
      questions = r.mocks[0].items.map((i) => i.question_id);
      break;
    }
    gap = r.gaps.join(" ");
  }
  if (!questions) return { ok: false, gap };
  if (!input.full) return { ok: true, questions, dquestions: [] };
  const paper = PaperCode.safeParse(input.paper);
  if (!paper.success) return { ok: false, gap: `${input.paper} has no Part II pattern` };

  const items = input.dpool.map((d) => ({
    local_id: d.id,
    marks: d.marks,
    section: d.section,
    topic_code: d.topic_code,
  }));
  for (const used of [
    new Set(input.dpool.filter((d) => d.seen).map((d) => d.id)),
    new Set<string>(),
  ]) {
    const r = assemblePart2({ paper: paper.data, pool: items, used, rng: input.rng });
    if (r.ok)
      return {
        ok: true,
        questions,
        dquestions: r.items.map((i) => ({
          id: i.local_id,
          question_no: i.question_no,
          label: i.label,
        })),
      };
    gap = r.gap;
  }
  return { ok: false, gap };
}

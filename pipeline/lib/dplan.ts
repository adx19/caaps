import * as z from "zod";
import {
  type ConceptList,
  DQuestion,
  SectionName,
  type Taxonomy,
} from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import type { DQOut } from "../model-schemas.ts";
import { checkersFor } from "../models.ts";

/** One descriptive question the writer is asked for: a concept of a chapter, its marks and difficulty. */
export const DSlot = z.object({
  slot_index: z.number().int(),
  topic_code: z.string(),
  concept_id: z.string(),
  concept: z.string(),
  figures: z.array(z.string()),
  common_mistakes: z.array(z.string()),
  marks: z.number().int(),
  difficulty: z.enum(["easy", "medium", "hard"]),
  kind: z.enum(["concept", "calculation"]),
  section: SectionName.optional(),
  examinable_detail: z.boolean(),
  limits_current: z.boolean(),
});
export type DSlot = z.infer<typeof DSlot>;

const chapterOf = (code: string) => code.split(".").slice(0, 2).join(".");

/**
 * Slots for a descriptive batch: each goes to the chapter with the fewest descriptive questions so far (counting
 * the slots already planned), with a sure concept from the RTP or statutory update not used before while the
 * chapter has unused ones; marks from `marksMenu` (sub-part sizes of the paper's Part II), difficulty from the
 * blueprint mix, a practical question for formula or figure concepts at the blueprint's calculation share.
 */
export function planDSlots(input: {
  taxonomy: Taxonomy;
  concepts: readonly ConceptList[];
  used: ReadonlySet<string>;
  chapterCounts: ReadonlyMap<string, number>;
  count: number;
  marksMenu: readonly number[];
  difficultyMix: { easy: number; medium: number; hard: number };
  calcShare: number;
  thresholdSources?: readonly string[];
  r: () => number;
}): DSlot[] {
  const { r, thresholdSources } = input;
  const limitsCurrent = (source: string) => !thresholdSources || thresholdSources.includes(source);
  const byChapter = new Map<
    string,
    { c: ConceptList["topics"][number]["concepts"][number]; topic: ConceptList["topics"][number] }[]
  >();
  for (const cl of input.concepts)
    for (const topic of cl.topics)
      for (const c of topic.concepts) {
        if (c.certainty !== "sure" || c.source === "memory") continue;
        if (c.type === "limit" && !limitsCurrent(c.source)) continue;
        byChapter.set(cl.chapter, [...(byChapter.get(cl.chapter) ?? []), { c, topic }]);
      }
  const counts = new Map(input.chapterCounts);
  const taken = new Set(input.used);
  const slots: DSlot[] = [];
  for (let i = 0; i < input.count; i++) {
    const chapters = [...byChapter.keys()].filter((ch) => byChapter.get(ch)!.length);
    if (!chapters.length) break;
    const fewest = Math.min(...chapters.map((ch) => counts.get(ch) ?? 0));
    const least = chapters.filter((ch) => (counts.get(ch) ?? 0) === fewest);
    const ch = least[Math.floor(r() * least.length)]!;
    const pool = byChapter.get(ch)!;
    const fresh = pool.filter((p) => !taken.has(p.c.id));
    const from = fresh.length ? fresh : pool;
    const pick = from[Math.floor(r() * from.length)]!;
    pool.splice(pool.indexOf(pick), 1);
    taken.add(pick.c.id);
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
    const d = input.difficultyMix;
    const x = r();
    const section = input.taxonomy.topics.find(
      (t) => t.code === chapterOf(pick.topic.topic_code),
    )?.section;
    const canCalc = pick.c.type === "formula" || pick.c.figures.length > 0;
    slots.push({
      slot_index: slots.length,
      topic_code: pick.topic.topic_code,
      concept_id: pick.c.id,
      concept: pick.c.statement,
      figures: pick.c.figures,
      common_mistakes: pick.topic.common_mistakes,
      marks: input.marksMenu[Math.floor(r() * input.marksMenu.length)]!,
      difficulty: x < d.easy ? "easy" : x < d.easy + d.medium ? "medium" : "hard",
      kind: canCalc && r() < input.calcShare ? "calculation" : "concept",
      ...(section ? { section } : {}),
      examinable_detail: pick.c.examinable_detail,
      limits_current: limitsCurrent(pick.c.source),
    });
  }
  return slots;
}

/** One model reply as a schema-valid descriptive question; topic, marks, difficulty and section come from its slot. */
export function toDQuestion(o: DQOut, slot: DSlot, local_id: string) {
  return DQuestion.safeParse({
    local_id,
    topic_code: slot.topic_code,
    concept: `${slot.concept_id} ${slot.concept}`.slice(0, 200),
    marks: slot.marks,
    difficulty: slot.difficulty,
    ...(slot.section ? { section: slot.section } : {}),
    stem: o.stem,
    parts: o.parts.map((p) => ({
      ...p,
      answer: p.answer.map(({ calc, ...a }) => ({
        ...a,
        ...(calc
          ? {
              calc: {
                ...calc,
                inputs: Object.fromEntries(calc.inputs.map((i) => [i.name, i.value])),
              },
            }
          : {}),
      })),
    })),
  });
}

/** The model that reviews descriptive answers; it never reviews a batch it wrote. */
export function dReviewerFor(writer: string) {
  checkersFor(writer);
  return config.models.verify;
}

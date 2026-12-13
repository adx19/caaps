import path from "node:path";
import * as z from "zod";
import {
  Batch,
  Blueprint,
  Case,
  ConceptList,
  Question,
  SectionName,
  Taxonomy,
  type PaperCode,
  type TagFile,
} from "../../src/lib/schema/index.ts";
import { config, paperConfig } from "../config.ts";
import { callJson } from "../gemini.ts";
import { balancedKeys, LETTERS } from "../lib/keys.ts";
import { rng } from "../lib/rng.ts";
import { GenOut, type QOut } from "../model-schemas.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import type { Ctx } from "./context.ts";
import { readTags } from "./read.ts";

export const Slot = z.object({
  slot_index: z.number().int(),
  topic_code: z.string(),
  concept_id: z.string(),
  concept: z.string(),
  figures: z.array(z.string()),
  common_mistakes: z.array(z.string()),
  marks: z.union([z.literal(1), z.literal(2)]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  kind: z.enum(["concept", "calculation"]),
  section: SectionName.optional(),
  examinable_detail: z.boolean(),
  key: z.enum(LETTERS),
});
export type Slot = z.infer<typeof Slot>;
const Plan = z.object({
  batch_id: z.string(),
  paper: z.string(),
  slots: z.array(Slot),
  /** One entry per G1 call: up to casesPerCall case sets (slot lists) or up to standalonePerCall standalone slots. */
  groups: z.array(
    z.object({ cases: z.array(z.array(z.number().int())), standalone: z.array(z.number().int()) }),
  ),
});
type Plan = z.infer<typeof Plan>;

const chapterOf = (code: string) => code.slice(0, 6);
const batchNo = (id: string) => Number(id.split("-B")[1]);

export function loadConcepts(ctx: Ctx, paper: PaperCode) {
  const dir = ctx.paths.conceptsDir(paper);
  return list(dir, /\.json$/).map((f) => readJson(path.join(dir, f), ConceptList));
}

export function paperBatchIds(ctx: Ctx, paper: PaperCode) {
  return list(ctx.paths.batchesDir, new RegExp(`^${paper}-B\\d{3}\\.json$`)).map((f) =>
    f.replace(/\.json$/, ""),
  );
}

/** Concept ids already used by this paper's batches, so new questions test new concepts. */
function usedConcepts(ctx: Ctx, paper: PaperCode) {
  const used = new Set<string>();
  for (const id of paperBatchIds(ctx, paper)) {
    const b = readJson(ctx.paths.batch(id), Batch);
    for (const q of [...b.standalone, ...b.cases.flatMap((c) => c.questions)])
      used.add(q.concept.split(" ")[0]!);
  }
  return used;
}

/** Chooses topics, concepts, marks, difficulty, kind and balanced key letters for one batch. */
export function planSlots(input: {
  blueprint: Blueprint;
  taxonomy: Taxonomy;
  concepts: ConceptList[];
  used: ReadonlySet<string>;
  standalone: number;
  cases: number;
  r: () => number;
}): Omit<Plan, "batch_id" | "paper"> {
  const { blueprint: b, r } = input;
  const sectionOf = (code: string) =>
    input.taxonomy.topics.find((t) => t.code === chapterOf(code))?.section;
  const pool = new Map<
    string,
    { c: ConceptList["topics"][number]["concepts"][number]; topic: ConceptList["topics"][number] }[]
  >();
  for (const cl of input.concepts) {
    for (const topic of cl.topics) {
      for (const c of topic.concepts) {
        if (c.certainty !== "sure" || c.source === "memory" || input.used.has(c.id)) continue;
        pool.set(cl.chapter, [...(pool.get(cl.chapter) ?? []), { c, topic }]);
      }
    }
  }
  const weight = (ch: string) => b.topic_weights.find((t) => t.topic_code === ch)?.weight ?? 0.02;
  const pickChapter = (ok: (ch: string) => boolean) => {
    const chs = [...pool.keys()].filter((ch) => pool.get(ch)!.length && ok(ch));
    const total = chs.reduce((s, ch) => s + weight(ch), 0);
    let x = r() * total;
    for (const ch of chs) if ((x -= weight(ch)) <= 0) return ch;
    return chs.at(-1);
  };
  /** 2-mark questions are application questions: medium or hard, in the blueprint's medium:hard ratio. */
  const pickDifficulty = (marks: 1 | 2) => {
    const d = b.difficulty_mix;
    if (marks === 2)
      return r() * (d.medium + d.hard) < d.medium || d.medium + d.hard === 0 ? "medium" : "hard";
    const x = r();
    return x < d.easy ? "easy" : x < d.easy + d.medium ? "medium" : "hard";
  };
  const slots: Omit<Slot, "key">[] = [];
  const takeSlot = (ch: string, marks: 1 | 2) => {
    const list = pool.get(ch)!;
    const { c, topic } = list.splice(Math.floor(r() * list.length), 1)[0]!;
    const canCalc = c.type === "formula" || c.type === "limit" || c.figures.length > 0;
    const section = sectionOf(topic.topic_code);
    slots.push({
      slot_index: slots.length,
      topic_code: topic.topic_code,
      concept_id: c.id,
      concept: c.statement,
      figures: c.figures,
      common_mistakes: topic.common_mistakes,
      marks,
      difficulty: pickDifficulty(marks),
      kind: canCalc && r() < b.calc_share ? "calculation" : "concept",
      ...(section ? { section } : {}),
      examinable_detail: c.examinable_detail,
    });
    return slots.length - 1;
  };
  const caseSlots: number[][] = [];
  for (let i = 0; i < input.cases; i++) {
    const ch = pickChapter(() => true);
    if (!ch) throw new Error("no concepts left to build a case");
    const section = sectionOf(ch);
    const size = b.case_size.min + Math.floor(r() * (b.case_size.max - b.case_size.min + 1));
    const twos = Math.max(1, Math.round((size * 7) / 23));
    const idx: number[] = [];
    for (let j = 0; j < size; j++) {
      const from = pool.get(ch)!.length ? ch : pickChapter((c) => sectionOf(c) === section);
      if (!from) throw new Error(`not enough concepts in ${ch} for a case of ${size}`);
      idx.push(takeSlot(from, j < twos ? 2 : 1));
    }
    caseSlots.push(idx);
  }
  const singles: number[] = [];
  for (let i = 0; i < input.standalone; i++) {
    const ch = pickChapter(() => true);
    if (!ch) throw new Error("no concepts left for standalone questions");
    singles.push(takeSlot(ch, r() < 7 / 23 ? 2 : 1));
  }
  const groups = groupCalls((i) => slots[i]!.section, singles, caseSlots);
  const keys = balancedKeys(slots.length, r);
  return { slots: slots.map((s, i) => ({ ...s, key: keys[i]! })), groups };
}

/**
 * Splits a batch into G1 calls: up to casesPerCall case sets or up to standalonePerCall standalone questions
 * per call. P3/P6: a call has one section, so cases and standalone questions are grouped by section first.
 */
export function groupCalls(
  sectionOf: (slot: number) => string | undefined,
  singles: readonly number[],
  cases: readonly number[][],
): Plan["groups"] {
  const bySection = <T>(items: readonly T[], key: (t: T) => string) => {
    const m = new Map<string, T[]>();
    for (const it of items) m.set(key(it), [...(m.get(key(it)) ?? []), it]);
    return [...m.values()];
  };
  const groups: Plan["groups"] = [];
  for (const cs of bySection(cases, (c) => sectionOf(c[0]!) ?? "-"))
    for (let i = 0; i < cs.length; i += config.casesPerCall)
      groups.push({ cases: cs.slice(i, i + config.casesPerCall), standalone: [] });
  for (const ss of bySection(singles, (s) => sectionOf(s) ?? "-"))
    for (let i = 0; i < ss.length; i += config.standalonePerCall)
      groups.push({ cases: [], standalone: ss.slice(i, i + config.standalonePerCall) });
  return groups;
}

/** Turns one model question into a schema-valid Question, taking topic/marks/difficulty/kind/section from its slot. */
export function toQuestion(o: QOut, slot: Slot, local_id: string) {
  return Question.safeParse({
    local_id,
    topic_code: slot.topic_code,
    concept: `${slot.concept_id} ${slot.concept}`.slice(0, 200),
    stem: o.stem,
    options: o.options,
    correct_index: o.correct_index,
    explanation: o.explanation,
    marks: slot.marks,
    difficulty: slot.difficulty,
    kind: slot.kind,
    ...(o.calc
      ? {
          calc: {
            ...o.calc,
            inputs: Object.fromEntries(o.calc.inputs.map((i) => [i.name, i.value])),
          },
        }
      : {}),
    ...(slot.section ? { section: slot.section } : {}),
  });
}

const issues = (e: z.ZodError) =>
  e.issues
    .slice(0, 3)
    .map((i) => `${i.path.join(".")}: ${i.message}`)
    .join("; ");

/** Style reference for G1: tag lines (never question text) from past papers for the chapters in a call. */
function styleTags(tags: readonly TagFile[], chapters: ReadonlySet<string>) {
  const rows = tags.flatMap((t) => t.rows).filter((r) => chapters.has(chapterOf(r.topic_code)));
  return (
    rows
      .slice(0, 12)
      .map(
        (r) =>
          `${r.marks} mark, ${r.difficulty}, ${r.kind}${r.case_id ? ", in a case" : ""}: ${r.skill}`,
      )
      .join("\n") || "(no past-paper tags for these topics)"
  );
}

export function genPrompt(paper: PaperCode, slots: readonly Slot[], task: string, style: string) {
  const p = paperConfig(paper);
  return fill(loadPrompt("gen").text, {
    paper_name: p.name,
    paper,
    section_or_none: slots[0]?.section ?? "none",
    attempt: config.attempt,
    applicability_block: p.applicability,
    task,
    slots: JSON.stringify(
      slots.map((s, i) => ({
        slot_index: i,
        topic_code: s.topic_code,
        concept: s.concept,
        figures: s.figures,
        common_mistakes: s.common_mistakes,
        marks: s.marks,
        difficulty: s.difficulty,
        kind: s.kind,
        examinable_detail: s.examinable_detail,
      })),
      null,
      1,
    ),
    key_letters: JSON.stringify(slots.map((s) => s.key)),
    style_tags: style,
  });
}

const marksText = (slots: readonly Slot[]) => {
  const ones = slots.filter((s) => s.marks === 1).length;
  return `${ones} of 1 mark, ${slots.length - ones} of 2 marks`;
};

/** G1 task line for one call; slot_index values are local to the call (cases first, in order). */
function taskText(slotsOf: (ids: readonly number[]) => Slot[], group: Plan["groups"][number]) {
  if (!group.cases.length)
    return `${group.standalone.length} standalone MCQs: ${marksText(slotsOf(group.standalone))}`;
  let at = 0;
  const parts = group.cases.map((ids, k) => {
    const from = at;
    at += ids.length;
    return `case ${k + 1} = slot_index ${from}-${at - 1} (${ids.length} MCQs: ${marksText(slotsOf(ids))})`;
  });
  return group.cases.length === 1
    ? `one case scenario with ${parts[0]}`
    : `${group.cases.length} separate case scenarios, returned in this order: ${parts.join("; ")}`;
}

export async function gen(ctx: Ctx, paper: PaperCode, standalone: number, cases: number) {
  const workRoot = path.dirname(ctx.paths.genWork("x"));
  const done = new Set(paperBatchIds(ctx, paper));
  const unfinished = list(workRoot, new RegExp(`^${paper}-B\\d{3}$`)).filter((id) => !done.has(id));
  let plan: Plan;
  if (unfinished[0]) {
    plan = readJson(path.join(ctx.paths.genWork(unfinished[0]), "plan.json"), Plan);
    console.log(
      `resuming unfinished batch ${plan.batch_id} (its own slot plan; --count/--cases ignored)`,
    );
  } else {
    const all = [...done, ...list(workRoot, new RegExp(`^${paper}-B\\d{3}$`))];
    const batch_id = `${paper}-B${String(Math.max(0, ...all.map(batchNo)) + 1).padStart(3, "0")}`;
    plan = {
      batch_id,
      paper,
      ...planSlots({
        blueprint: readJson(ctx.paths.blueprint(paper), Blueprint),
        taxonomy: readJson(ctx.paths.taxonomy(paper), Taxonomy),
        concepts: loadConcepts(ctx, paper),
        used: usedConcepts(ctx, paper),
        standalone,
        cases,
        r: rng(Date.now()),
      }),
    };
    writeJson(path.join(ctx.paths.genWork(batch_id), "plan.json"), plan);
    console.log(`new batch ${batch_id}: ${plan.slots.length} slots in ${plan.groups.length} calls`);
  }
  const tags = readTags(ctx, paper);
  const prompt = loadPrompt("gen");
  const replies: z.infer<typeof GenOut>[] = [];
  const slotsOf = (ids: readonly number[]) => ids.map((i) => plan.slots[i]!);
  const callSlots = (group: Plan["groups"][number]) => [...group.cases.flat(), ...group.standalone];
  for (const [g, group] of plan.groups.entries()) {
    const file = path.join(ctx.paths.genWork(plan.batch_id), `call-${g + 1}.json`);
    if (exists(file)) {
      replies.push(readJson(file, GenOut));
      continue;
    }
    const slots = slotsOf(callSlots(group));
    const task = taskText(slotsOf, group);
    console.log(`G1 call ${g + 1}/${plan.groups.length}: ${task}`);
    const reply = await callJson(ctx.transport(), GenOut, {
      model: config.models.generate,
      prompt: genPrompt(
        paper,
        slots,
        task,
        styleTags(tags, new Set(slots.map((s) => chapterOf(s.topic_code)))),
      ),
      docs: [],
    });
    writeJson(file, reply);
    replies.push(reply);
  }

  // Assemble: slot_index in each reply is local to its call.
  let qn = 0;
  let cn = 0;
  const qid = () => `${plan.batch_id}-Q${String(++qn).padStart(3, "0")}`;
  const batch: Batch = {
    batch_id: plan.batch_id,
    paper,
    attempt: config.attempt,
    applicable_from: paperConfig(paper).applicable.from,
    applicable_to: paperConfig(paper).applicable.to,
    blueprint_version: config.blueprintVersion,
    prompt_version: prompt.version,
    model: config.models.generate,
    created_at: new Date().toISOString(),
    cases: [],
    standalone: [],
    skipped: [],
  };
  for (const [g, group] of plan.groups.entries()) {
    const reply = replies[g]!;
    const ids = callSlots(group);
    const slotOf = (local: number) => plan.slots[ids[local] ?? -1];
    const skip = (local: number, reason: string) =>
      batch.skipped.push({ slot_index: ids[local] ?? local, reason });
    for (const s of reply.skipped) skip(s.slot_index, s.reason);
    const build = (os: QOut[]) => {
      const out: Question[] = [];
      for (const o of os) {
        const slot = slotOf(o.slot_index);
        if (!slot) continue;
        const q = toQuestion(o, slot, qid());
        if (q.success) out.push(q.data);
        else skip(o.slot_index, `schema: ${issues(q.error)}`);
      }
      return out;
    };
    group.cases.forEach((caseIds, k) => {
      const c = reply.cases[k];
      if (!c) return;
      const qs = build(c.questions);
      const section = plan.slots[caseIds[0]!]!.section;
      const parsed = Case.safeParse({
        local_id: `${plan.batch_id}-C${String(++cn).padStart(2, "0")}`,
        scenario: c.scenario,
        questions: qs,
        ...(section ? { section } : {}),
      });
      if (parsed.success) batch.cases.push(parsed.data);
      else
        for (const q of qs)
          batch.skipped.push({
            slot_index: -1,
            reason: `case dropped with ${q.local_id}: ${issues(parsed.error)}`,
          });
    });
    if (!group.cases.length) batch.standalone.push(...build(reply.standalone));
    const returned = new Set(
      [...reply.standalone, ...reply.cases.flatMap((c) => c.questions)].map((o) => o.slot_index),
    );
    const told = new Set(reply.skipped.map((s) => s.slot_index));
    ids.forEach((_, local) => {
      if (!returned.has(local) && !told.has(local)) skip(local, "not returned by the generator");
    });
  }
  batch.skipped = batch.skipped.map((s) => ({ ...s, slot_index: Math.max(0, s.slot_index) }));
  const valid = Batch.parse(batch);
  writeJson(ctx.paths.batch(valid.batch_id), valid);
  const nq = valid.standalone.length + valid.cases.reduce((s, c) => s + c.questions.length, 0);
  console.log(
    `Wrote ${ctx.paths.batch(valid.batch_id)}: ${valid.cases.length} cases, ${nq} questions, ${valid.skipped.length} skipped`,
  );
  console.log(`Next: pnpm check --batch ${valid.batch_id}`);
}

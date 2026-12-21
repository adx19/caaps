import path from "node:path";
import * as z from "zod";
import {
  Batch,
  Blueprint,
  Case,
  CheckFile,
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
import { topicRange } from "../lib/mocks.ts";
import { rng, shuffle } from "../lib/rng.ts";
import { GenOut, type QOut } from "../model-schemas.ts";
import { logConceptIssue } from "../lib/concept-issues.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import type { Ctx } from "./context.ts";
import { poolUnits } from "./mocks.ts";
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
  /** False when a monetary or numeric limit from this concept's source may be out of date (G1 skips such a question). */
  limits_current: z.boolean().default(true),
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

/** Concept ids of passed, held or not yet checked questions; a dropped question frees its concept. */
export function usedConceptIds(entries: readonly { batch: Batch; check: CheckFile | null }[]) {
  const used = new Set<string>();
  for (const { batch, check } of entries)
    for (const q of [...batch.standalone, ...batch.cases.flatMap((c) => c.questions)])
      if (check?.items[q.local_id]?.status !== "dropped") used.add(q.concept.split(" ")[0]!);
  return used;
}

function usedConcepts(ctx: Ctx, paper: PaperCode) {
  return usedConceptIds(
    paperBatchIds(ctx, paper).map((id) => ({
      batch: readJson(ctx.paths.batch(id), Batch),
      check: exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), CheckFile) : null,
    })),
  );
}

type PoolEntry = {
  c: ConceptList["topics"][number]["concepts"][number];
  topic: ConceptList["topics"][number];
};

/**
 * Chooses topics, concepts, marks, difficulty, kind and balanced key letters for one batch.
 * A chapter's unused concepts all go before any used one is reused. A case stays inside one
 * chapter and shrinks to what that chapter has left and to its topic limit in a named mock (never below 3);
 * missing case slots become standalone. Two-mark slots bring the passed pool (`pool`, questions not yet in a
 * named mock) plus this batch to at least 7 per 23, the mock ratio; when the pool already has enough, the batch tops up 1-mark.
 */
export function planSlots(input: {
  blueprint: Blueprint;
  taxonomy: Taxonomy;
  concepts: ConceptList[];
  used: ReadonlySet<string>;
  standalone: number;
  cases: number;
  r: () => number;
  /** Sources a monetary or numeric limit must come from to count as current (P2: the attempt's RTP). */
  thresholdSources?: readonly string[];
  /** Passed questions of the paper not yet in a named mock, by marks. */
  pool?: { one: number; two: number };
}): Omit<Plan, "batch_id" | "paper"> {
  const { blueprint: b, r, thresholdSources } = input;
  const sectionOf = (code: string) =>
    input.taxonomy.topics.find((t) => t.code === chapterOf(code))?.section;
  const limitsCurrent = (c: PoolEntry["c"]) =>
    !thresholdSources || thresholdSources.includes(c.source);
  const fresh = new Map<string, PoolEntry[]>();
  const reuse = new Map<string, PoolEntry[]>();
  for (const cl of input.concepts) {
    for (const topic of cl.topics) {
      for (const c of topic.concepts) {
        if (c.certainty !== "sure" || c.source === "memory") continue;
        if (c.type === "limit" && !limitsCurrent(c)) continue;
        const into = input.used.has(c.id) ? reuse : fresh;
        into.set(cl.chapter, [...(into.get(cl.chapter) ?? []), { c, topic }]);
      }
    }
  }
  const chapters = [...new Set([...fresh.keys(), ...reuse.keys()])];
  /** What the chapter can give next: its unused concepts, or once those are gone, the used ones. */
  const available = (ch: string) => fresh.get(ch)?.length || reuse.get(ch)?.length || 0;
  const weight = (ch: string) => b.topic_weights.find((t) => t.topic_code === ch)?.weight ?? 0.02;
  const pickChapter = (ok: (ch: string) => boolean) => {
    const chs = chapters.filter((ch) => available(ch) && ok(ch));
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
    const list = fresh.get(ch)?.length ? fresh.get(ch)! : reuse.get(ch)!;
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
      limits_current: limitsCurrent(c),
    });
    return slots.length - 1;
  };
  const caseSlots: number[][] = [];
  let leftover = 0;
  for (let i = 0; i < input.cases; i++) {
    const want = b.case_size.min + Math.floor(r() * (b.case_size.max - b.case_size.min + 1));
    // A case must fit in a named mock: no bigger than the chapter's topic limit there.
    const room = (c: string) => Math.min(available(c), topicRange(b, c)[1]);
    const ch = pickChapter((c) => room(c) >= 3);
    if (!ch) {
      leftover += want;
      continue;
    }
    const size = Math.min(want, room(ch));
    leftover += want - size;
    const twos = Math.max(1, Math.round((size * 7) / 23));
    caseSlots.push(Array.from({ length: size }, (_, j) => takeSlot(ch, j < twos ? 2 : 1)));
  }
  const n = input.standalone + leftover;
  const pool = input.pool ?? { one: 0, two: 0 };
  const total = slots.length + n;
  const wantTwos = Math.ceil((7 * (pool.one + pool.two + total)) / 23) - pool.two;
  const caseTwos = slots.filter((s) => s.marks === 2).length;
  const singleTwos = Math.min(n, Math.max(0, wantTwos - caseTwos));
  const marks = shuffle(
    Array.from({ length: n }, (_, i) => (i < singleTwos ? 2 : 1) as 1 | 2),
    r,
  );
  const singles: number[] = [];
  for (const m of marks) {
    const ch = pickChapter(() => true);
    if (!ch) throw new Error("no concepts left for standalone questions");
    singles.push(takeSlot(ch, m));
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
        limits_current: s.limits_current,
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

/** Passed questions of the paper that a new named mock could still use, by marks. */
function poolMarks(ctx: Ctx, paper: PaperCode) {
  const qs = poolUnits(ctx, paper).units.flatMap((u) => u.questions);
  const two = qs.filter((q) => q.marks === 2).length;
  console.error(`${paper} pool for the next mocks: ${qs.length - two}x1 + ${two}x2`);
  return { one: qs.length - two, two };
}

/** The slot plan of the paper's unfinished batch (planned, no batch file yet), else a new plan saved for the next batch id. */
function planOrResume(ctx: Ctx, paper: PaperCode, standalone: number, cases: number): Plan {
  const workRoot = path.dirname(ctx.paths.genWork("x"));
  const done = new Set(paperBatchIds(ctx, paper));
  const unfinished = list(workRoot, new RegExp(`^${paper}-B\\d{3}$`)).filter((id) => !done.has(id));
  let plan: Plan;
  if (unfinished[0]) {
    plan = readJson(path.join(ctx.paths.genWork(unfinished[0]), "plan.json"), Plan);
    console.error(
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
        thresholdSources: paperConfig(paper).thresholdSources,
        pool: poolMarks(ctx, paper),
        standalone,
        cases,
        r: rng(Date.now()),
      }),
    };
    writeJson(path.join(ctx.paths.genWork(batch_id), "plan.json"), plan);
    console.error(
      `new batch ${batch_id}: ${plan.slots.length} slots in ${plan.groups.length} calls`,
    );
  }
  return plan;
}

/**
 * `pnpm slots`: the planned slots of the paper's next batch, for a batch written outside G1 (by Claude, in
 * the batch format with model "claude"). Same plan as `gen` would write, kept until that batch file exists.
 */
export function slots(ctx: Ctx, paper: PaperCode, standalone: number, cases: number) {
  const plan = planOrResume(ctx, paper, standalone, cases);
  return {
    batch_id: plan.batch_id,
    paper: plan.paper,
    cases: plan.groups.flatMap((g) => g.cases),
    standalone: plan.groups.flatMap((g) => g.standalone),
    slots: plan.slots,
  };
}

export async function gen(ctx: Ctx, paper: PaperCode, standalone: number, cases: number) {
  const plan = planOrResume(ctx, paper, standalone, cases);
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
    for (const s of reply.skipped) {
      skip(s.slot_index, s.reason);
      const slot = slotOf(s.slot_index);
      if (slot && !s.reason.startsWith("threshold"))
        logConceptIssue(ctx.paths.conceptIssues, {
          paper,
          question: `${plan.batch_id} slot ${slot.slot_index}`,
          concept: `${slot.concept_id} ${slot.concept}`,
          by: "G1 refused",
          note: s.reason,
        });
    }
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

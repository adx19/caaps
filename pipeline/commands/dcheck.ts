import * as z from "zod";
import { DBatch, DQuestion, type PaperCode, Taxonomy } from "../../src/lib/schema/index.ts";
import { config, paperConfig } from "../config.ts";
import { callJson, type Transport } from "../gemini.ts";
import { checkCalc, repairAnswer } from "../lib/calc.ts";
import { nearestDuplicate } from "../lib/dup.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, list, readJson, writeJson, writeText } from "../store.ts";
import { dReviewerFor } from "../lib/dplan.ts";
import type { Ctx } from "./context.ts";

/** What `check` decided for each descriptive question of a batch. */
export const DCheckFile = z.object({
  batch_id: z.string(),
  items: z.record(
    z.string(),
    z.object({
      status: z.enum(["passed", "held", "dropped"]),
      reason: z.string().nullable(),
      checks_passed: z.array(z.string()),
      checks_failed: z.array(z.string()),
      review: z
        .object({
          model: z.string(),
          correct: z.boolean(),
          marks_ok: z.boolean(),
          missing: z.array(z.string()),
          note: z.string(),
        })
        .nullable(),
      /** The question with repaired calc answers, when a repair was needed. */
      replacement: z.unknown().optional(),
    }),
  ),
});
export type DCheckFile = z.infer<typeof DCheckFile>;

export const dQuestionText = (q: Pick<DQuestion, "stem" | "parts">) =>
  [q.stem, ...q.parts.map((p) => p.stem)].join(" | ");

/** The question with every point's calc.answer pointing to a step (see repairAnswer). */
export function repairWorkings(q: DQuestion): DQuestion {
  let changed = false;
  const parts = q.parts.map((p) => ({
    ...p,
    answer: p.answer.map((a) => {
      if (!a.calc) return a;
      const calc = repairAnswer(a.calc);
      if (calc === a.calc) return a;
      changed = true;
      return { ...a, calc };
    }),
  }));
  return changed ? { ...q, parts } : q;
}

/**
 * Code checks on one schema-valid descriptive question (marks adding up and underlining are enforced by Zod):
 * topic in the taxonomy, not a near duplicate, and every numerical point's working evaluates to a figure its
 * text states.
 */
export function dRuleChecks(
  q0: DQuestion,
  ctx: {
    topicCodes: ReadonlySet<string>;
    pool: readonly { id: string; text: string }[];
    dupThreshold: number;
  },
) {
  const q = repairWorkings(q0);
  const passed = ["schema", "marks_add_up", "underlined"];
  const failed: string[] = [];
  (ctx.topicCodes.has(q.topic_code) ? passed : failed).push("topic_in_taxonomy");
  q.parts.forEach((p, i) =>
    p.answer.forEach((a, k) => {
      if (!a.calc) return;
      const name = `working ${p.label ?? `part ${i + 1}`} ${k + 1}`;
      // The point's text is the one "option" that must show the value.
      const r = checkCalc(a.calc, [a.text.replaceAll("==", "")], 0);
      if (r.ok) passed.push(name);
      else
        failed.push(
          r.value === null ? `${name}: ${r.reason}` : `${name}: the text does not show ${r.value}`,
        );
    }),
  );
  const dup = nearestDuplicate(dQuestionText(q), ctx.pool);
  const isDup = dup !== null && dup.score >= ctx.dupThreshold;
  (isDup ? failed : passed).push(
    isDup ? `near_duplicate of ${dup.id} (${dup.score.toFixed(2)})` : "not_duplicate",
  );
  return { q, passed, failed };
}

const ReviewOut = z.object({
  results: z.array(
    z.object({
      item: z.number().int(),
      correct: z.boolean(),
      marks_ok: z.boolean(),
      missing: z.array(z.string()),
      note: z.string(),
    }),
  ),
});

const answerText = (q: DQuestion) =>
  q.parts
    .map(
      (p) =>
        `${p.label ?? "Answer"} (${p.marks} marks) ${p.stem}\n` +
        p.answer
          .map((a, k) => `  Point ${k + 1} [${a.marks} marks]: ${a.text.replaceAll("==", "")}`)
          .join("\n"),
    )
    .join("\n");

/** Gemini reviews each model answer (it is given the answer): correct law and figures, marks per part, anything missing. */
export async function reviewMany(transport: Transport, paper: PaperCode, qs: readonly DQuestion[]) {
  const out: (z.infer<typeof ReviewOut>["results"][number] | undefined)[] = qs.map(() => undefined);
  const per = 4;
  for (let i = 0; i < qs.length; i += per) {
    const chunk = qs.slice(i, i + per);
    const reply = await callJson(transport, ReviewOut, {
      model: config.models.verify,
      prompt: fill(loadPrompt("dreview").text, {
        attempt: config.attempt,
        applicability_block: paperConfig(paper).applicability,
        items: chunk
          .map(
            (q, k) =>
              `Item ${k + 1} (${q.marks} marks)\nQuestion: ${q.stem}\nModel answer:\n${answerText(q)}`,
          )
          .join("\n\n"),
      }),
      docs: [],
    });
    for (const r of reply.results)
      if (r.item >= 1 && r.item <= chunk.length && !out[i + r.item - 1]) out[i + r.item - 1] = r;
  }
  return out;
}

/** Descriptive questions of the paper's earlier batches that were not dropped: the near-duplicate pool. */
function earlierPool(ctx: Ctx, paper: PaperCode, batchId: string) {
  const pool: { id: string; text: string }[] = [];
  for (const f of list(ctx.paths.dbatchesDir, new RegExp(`^${paper}-D\\d{3}\\.json$`))) {
    const id = f.replace(/\.json$/, "");
    if (id >= batchId) continue;
    const check = exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), DCheckFile) : null;
    for (const q of readJson(ctx.paths.dbatch(id), DBatch).questions)
      if (check?.items[q.local_id]?.status !== "dropped")
        pool.push({ id: q.local_id, text: dQuestionText(q) });
  }
  return pool;
}

/**
 * `pnpm check --batch P1-D001`: code checks every question (a failure drops it: write a new one), then Gemini
 * reviews each model answer; correct, marks fine and nothing missing = passed, anything flagged = held for the
 * reviewer (`pnpm approve`). Questions already decided are skipped, so a stopped run resumes.
 */
export async function dcheck(ctx: Ctx, batchId: string) {
  const batch = readJson(ctx.paths.dbatch(batchId), DBatch);
  dReviewerFor(batch.model); // the reviewer never checks a batch it wrote
  const taxonomy = readJson(ctx.paths.taxonomy(batch.paper), Taxonomy);
  const state: DCheckFile = exists(ctx.paths.check(batchId))
    ? readJson(ctx.paths.check(batchId), DCheckFile)
    : { batch_id: batchId, items: {} };
  const want = paperConfig(batch.paper).applicable;
  const rangeOk = batch.applicable_from === want.from && batch.applicable_to === want.to;
  const pool = earlierPool(ctx, batch.paper, batchId);
  const toReview: { q: DQuestion; passed: string[] }[] = [];
  for (const q0 of batch.questions) {
    if (state.items[q0.local_id]) continue;
    const r = dRuleChecks(q0, {
      topicCodes: new Set(taxonomy.topics.map((t) => t.code)),
      pool: pool.filter((p) => p.id !== q0.local_id),
      dupThreshold: config.dupThreshold,
    });
    if (!rangeOk) r.failed.push(`applicable_range: need ${want.from}..${want.to ?? "open"}`);
    if (r.failed.length) {
      state.items[q0.local_id] = {
        status: "dropped",
        reason: `code checks failed: ${r.failed.join("; ")}`,
        checks_passed: r.passed,
        checks_failed: r.failed,
        review: null,
      };
      continue;
    }
    pool.push({ id: q0.local_id, text: dQuestionText(r.q) });
    toReview.push({ q: r.q, passed: r.passed });
  }
  console.log(`${batchId}: ${toReview.length} model answers to review`);
  const reviews = await reviewMany(
    ctx.transport(),
    batch.paper,
    toReview.map((t) => t.q),
  );
  toReview.forEach(({ q, passed }, i) => {
    const v = reviews[i];
    const original = batch.questions.find((x) => x.local_id === q.local_id)!;
    if (!v) {
      console.log(`  ${q.local_id}: no review returned; checked on the next run`);
      return;
    }
    const ok = v.correct && v.marks_ok && v.missing.length === 0;
    const flags = [
      ...(v.correct ? [] : ["not correct"]),
      ...(v.marks_ok ? [] : ["marks per part"]),
      ...(v.missing.length ? [`missing: ${v.missing.join("; ")}`] : []),
    ];
    state.items[q.local_id] = {
      status: ok ? "passed" : "held",
      reason: ok ? null : `reviewer flagged ${flags.join(", ")}${v.note ? `. ${v.note}` : ""}`,
      checks_passed: passed,
      checks_failed: [],
      review: { model: config.models.verify, ...v },
      ...(q !== original ? { replacement: q } : {}),
    };
  });
  writeJson(ctx.paths.check(batchId), state);
  writeDReport(ctx, batch, state);
  for (const q of batch.questions) {
    const s = state.items[q.local_id];
    if (s) console.log(`  ${q.local_id} ${s.status}${s.reason ? `: ${s.reason}` : ""}`);
  }
  console.log(`Report: ${ctx.paths.report(batchId)}`);
}

export function writeDReport(ctx: Ctx, batch: DBatch, state: DCheckFile) {
  const of = (st: string) => batch.questions.filter((q) => state.items[q.local_id]?.status === st);
  const lines = [
    `# Check report ${batch.batch_id} (descriptive)`,
    "",
    `${batch.paper}, ${batch.attempt}. Written by ${batch.model} (${batch.prompt_version}); model answers reviewed by ${config.models.verify} (${loadPrompt("dreview").version}). Report written ${new Date().toISOString()}.`,
    "",
    `Passed ${of("passed").length}, held ${of("held").length}, dropped ${of("dropped").length}, not checked yet ${batch.questions.filter((q) => !state.items[q.local_id]).length}.`,
    "",
    "## Held (not loaded until approved: pnpm approve --batch " + batch.batch_id + " --ids ...)",
    "",
    ...of("held").flatMap((q) => [
      `### ${q.local_id} (${q.topic_code}, ${q.marks} marks)`,
      "",
      q.stem,
      "",
      answerText(q),
      "",
      `Reviewer: ${state.items[q.local_id]!.reason}`,
      "",
    ]),
    "## Dropped",
    "",
    ...of("dropped").map((q) => `- ${q.local_id}: ${state.items[q.local_id]!.reason}`),
    "",
    "## Passed",
    "",
    ...of("passed").map((q) => `- ${q.local_id} (${q.topic_code}, ${q.marks} marks)`),
    "",
  ];
  writeText(ctx.paths.report(batch.batch_id), lines.join("\n"));
}

/** Approves held descriptive questions (the reviewer read them in the report). */
export function dapprove(ctx: Ctx, batchId: string, ids: string[]) {
  const state = readJson(ctx.paths.check(batchId), DCheckFile);
  const bad = ids.filter((id) => state.items[id]?.status !== "held");
  if (bad.length) throw new Error(`not held in ${batchId}: ${bad.join(", ")}`);
  for (const id of ids) state.items[id]!.status = "passed";
  writeJson(ctx.paths.check(batchId), state);
  writeDReport(ctx, readJson(ctx.paths.dbatch(batchId), DBatch), state);
  console.log(`Approved ${ids.length}: ${ids.join(", ")}`);
}

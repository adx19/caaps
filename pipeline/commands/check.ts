import {
  Batch,
  CheckFile,
  Question,
  Taxonomy,
  VerifierResult,
  type PaperCode,
} from "../../src/lib/schema/index.ts";
import { config, paperConfig } from "../config.ts";
import { callJson } from "../gemini.ts";
import { LETTERS } from "../lib/keys.ts";
import { decide, questionText, ruleChecks } from "../lib/rules.ts";
import { keyImbalance } from "../lib/keys.ts";
import { GenOut } from "../model-schemas.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, readJson, writeJson, writeText } from "../store.ts";
import type { Ctx } from "./context.ts";
import { genPrompt, loadConcepts, paperBatchIds, type Slot, toQuestion } from "./gen.ts";

type Item = { q: Question; scenario: string | null };
const itemsOf = (b: Batch): Item[] => [
  ...b.cases.flatMap((c) => c.questions.map((q) => ({ q, scenario: c.scenario }))),
  ...b.standalone.map((q) => ({ q, scenario: null })),
];

/** The question as it stands after check: the regenerated replacement if there is one. */
export function finalQuestion(q: Question, check: CheckFile | null): Question {
  const r = check?.items[q.local_id]?.replacement;
  return r ? Question.parse(r) : q;
}

export const readCheck = (ctx: Ctx, id: string) =>
  exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), CheckFile) : null;

/** Questions of this paper's earlier batches that were not dropped: the near-duplicate pool. */
function earlierPool(ctx: Ctx, paper: PaperCode, batchId: string) {
  const pool: { id: string; text: string }[] = [];
  for (const id of paperBatchIds(ctx, paper)) {
    if (id >= batchId) continue;
    const check = readCheck(ctx, id);
    for (const { q } of itemsOf(readJson(ctx.paths.batch(id), Batch))) {
      if (check?.items[q.local_id]?.status === "dropped") continue;
      pool.push({ id: q.local_id, text: questionText(finalQuestion(q, check)) });
    }
  }
  return pool;
}

async function verify(ctx: Ctx, paper: PaperCode, q: Question, scenario: string | null) {
  const o = q.options;
  return callJson(ctx.transport(), VerifierResult, {
    model: config.models.verify,
    prompt: fill(loadPrompt("verify").text, {
      attempt: config.attempt,
      applicability_block: paperConfig(paper).applicability,
      scenario: scenario ?? "(none)",
      marks: String(q.marks),
      stem: q.stem,
      a: o[0]!,
      b: o[1]!,
      c: o[2]!,
      d: o[3]!,
    }),
    docs: [],
  });
}

/** One regeneration: G1 for the same slot and key letter, with the failure note appended. */
async function regenerate(
  ctx: Ctx,
  paper: PaperCode,
  q: Question,
  scenario: string | null,
  note: string,
): Promise<Question | string> {
  const conceptId = q.concept.split(" ")[0]!;
  const topic = loadConcepts(ctx, paper)
    .flatMap((c) => c.topics)
    .find((t) => t.concepts.some((c) => c.id === conceptId));
  const concept = topic?.concepts.find((c) => c.id === conceptId);
  const slot: Slot = {
    slot_index: 0,
    topic_code: q.topic_code,
    concept_id: conceptId,
    concept: concept?.statement ?? q.concept.slice(conceptId.length + 1),
    figures: concept?.figures ?? [],
    common_mistakes: topic?.common_mistakes ?? [],
    marks: q.marks,
    difficulty: q.difficulty,
    kind: q.kind,
    ...(q.section ? { section: q.section } : {}),
    key: LETTERS[q.correct_index]!,
  };
  const task = scenario
    ? `one MCQ of ${q.marks} mark${q.marks === 2 ? "s" : ""} on the existing case scenario below; do not rewrite the case and return the question in "standalone".\nCase scenario:\n${scenario}`
    : `1 standalone MCQ of ${q.marks} mark${q.marks === 2 ? "s" : ""}`;
  const prompt =
    genPrompt(paper, [slot], task, "(see the earlier version's slot)") +
    fill(loadPrompt("regen-note").text, { note });
  const reply = await callJson(ctx.transport(), GenOut, {
    model: config.models.generate,
    prompt,
    docs: [],
  });
  const o = reply.standalone[0] ?? reply.cases[0]?.questions[0];
  if (!o) return `generator skipped it: ${reply.skipped[0]?.reason ?? "no question returned"}`;
  const parsed = toQuestion({ ...o, slot_index: 0 }, slot, q.local_id);
  return parsed.success
    ? parsed.data
    : `regenerated question invalid: ${parsed.error.issues[0]?.message}`;
}

export async function check(ctx: Ctx, batchId: string) {
  const batch = readJson(ctx.paths.batch(batchId), Batch);
  const paper = batch.paper;
  const topicCodes = new Set(
    readJson(ctx.paths.taxonomy(paper), Taxonomy).topics.map((t) => t.code),
  );
  const state: CheckFile = readCheck(ctx, batchId) ?? { batch_id: batchId, items: {} };
  const want = paperConfig(paper).applicable;
  const rangeOk = batch.applicable_from === want.from && batch.applicable_to === want.to;
  const items = itemsOf(batch);
  const pool = earlierPool(ctx, paper, batchId);
  for (const { q } of items) {
    const done = state.items[q.local_id];
    if (done && done.status !== "dropped")
      pool.push({ id: q.local_id, text: questionText(finalQuestion(q, state)) });
  }
  for (const [n, { q, scenario }] of items.entries()) {
    if (state.items[q.local_id]) continue;
    console.log(`check ${n + 1}/${items.length} ${q.local_id}`);
    let current = q;
    let regenerated = false;
    for (;;) {
      const rules = ruleChecks(current, { topicCodes, pool, dupThreshold: config.dupThreshold });
      if (!rangeOk) rules.failed.push(`applicable_range: need ${want.from}..${want.to ?? "open"}`);
      // Code checks first: a question that already fails them is not worth a verifier call.
      const verifier = rules.failed.length ? null : await verify(ctx, paper, current, scenario);
      const d = verifier
        ? decide(current.correct_index, verifier, rules.failed)
        : { status: "retry" as const, reason: `code checks failed: ${rules.failed.join("; ")}` };
      if (d.status === "retry" && !regenerated) {
        console.log(`  regenerating: ${d.reason}`);
        const next = await regenerate(ctx, paper, current, scenario, d.reason!);
        regenerated = true;
        if (typeof next !== "string") {
          current = next;
          continue;
        }
        d.reason = `${d.reason} | ${next}`;
      }
      const status = d.status === "retry" ? "dropped" : d.status;
      const blind = verifier?.answer ? LETTERS.indexOf(verifier.answer) : null;
      state.items[q.local_id] = {
        status,
        regenerated,
        reason: d.reason,
        verifier,
        result: {
          batch_id: batchId,
          prompt_version: batch.prompt_version,
          model: batch.model,
          blind_index: blind,
          blind_agrees: blind === current.correct_index,
          calc_ok: rules.calc?.ok ?? null,
          calc_value: rules.calc?.value ?? null,
          dup_of: rules.dup?.id ?? null,
          dup_score: rules.dup?.score ?? 0,
          checks_passed: rules.passed,
          checks_failed: rules.failed,
        },
        ...(regenerated && current !== q ? { replacement: current } : {}),
      };
      if (status !== "dropped") pool.push({ id: q.local_id, text: questionText(current) });
      console.log(`  ${status}${d.reason && status !== "passed" ? `: ${d.reason}` : ""}`);
      break;
    }
    writeJson(ctx.paths.check(batchId), state);
  }
  writeReport(ctx, batch, state);
  console.log(`Report: ${ctx.paths.report(batchId)}`);
}

export function writeReport(ctx: Ctx, batch: Batch, state: CheckFile) {
  const entries = itemsOf(batch).map(({ q, scenario }) => ({
    q: finalQuestion(q, state),
    scenario,
    s: state.items[q.local_id],
  }));
  const count = (st: string) => entries.filter((e) => e.s?.status === st).length;
  const keys = entries.filter((e) => e.s && e.s.status !== "dropped").map((e) => e.q.correct_index);
  const lines = [
    `# Check report ${batch.batch_id}`,
    "",
    `${batch.paper}, ${batch.attempt} (applicable ${batch.applicable_from} to ${batch.applicable_to ?? "open"}). Generator ${batch.model} (${batch.prompt_version}), verifier ${config.models.verify} (${loadPrompt("verify").version}). Report written ${new Date().toISOString()}.`,
    "",
    "| Total | Passed | Held | Dropped | Regenerated | Not checked yet | Skipped by generator |",
    "|---|---|---|---|---|---|---|",
    `| ${entries.length} | ${count("passed")} | ${count("held")} | ${count("dropped")} | ${entries.filter((e) => e.s?.regenerated).length} | ${entries.filter((e) => !e.s).length} | ${batch.skipped.length} |`,
    "",
    `Key letters of kept questions: ${LETTERS.map((l, i) => `${l} ${keys.filter((k) => k === i).length}`).join(", ")}${keyImbalance(keys) ? " (unbalanced)" : ""}.`,
    "",
    "## Held (verifier agrees, medium confidence; not loaded until approved)",
    "",
  ];
  for (const e of entries.filter((x) => x.s?.status === "held")) {
    lines.push(
      `### ${e.q.local_id} (${e.q.topic_code}, ${e.q.marks} mark${e.q.marks === 2 ? "s" : ""}, ${e.q.difficulty})`,
      "",
      ...(e.scenario ? [`Case: ${e.scenario}`, ""] : []),
      e.q.stem,
      "",
      ...e.q.options.map(
        (o, i) => `- ${LETTERS[i]}) ${o}${i === e.q.correct_index ? " (key)" : ""}`,
      ),
      "",
      `Explanation: ${e.q.explanation}`,
      "",
      `Verifier working: ${e.s!.verifier?.working ?? ""}`,
      "",
    );
  }
  lines.push(
    `Approve with: pnpm approve --batch ${batch.batch_id} --ids <comma-separated ids>`,
    "",
    "## Dropped",
    "",
    ...entries
      .filter((e) => e.s?.status === "dropped")
      .map((e) => `- ${e.q.local_id} (${e.q.topic_code}): ${e.s!.reason}`),
    "",
    "## Skipped by the generator",
    "",
    ...batch.skipped.map((s) => `- slot ${s.slot_index}: ${s.reason}`),
    "",
    "## Passed",
    "",
    ...entries
      .filter((e) => e.s?.status === "passed")
      .map(
        (e) =>
          `- ${e.q.local_id} (${e.q.topic_code}, ${e.q.marks}m, ${e.q.difficulty}, ${e.q.kind})${e.s!.regenerated ? " regenerated" : ""}`,
      ),
    "",
  );
  writeText(ctx.paths.report(batch.batch_id), lines.join("\n"));
}

export function approve(ctx: Ctx, batchId: string, ids: string[]) {
  const state = readCheck(ctx, batchId);
  if (!state) throw new Error(`no check results for ${batchId}; run check first`);
  const bad = ids.filter((id) => state.items[id]?.status !== "held");
  if (bad.length) throw new Error(`not held in ${batchId}: ${bad.join(", ")}`);
  for (const id of ids) state.items[id]!.status = "passed";
  writeJson(ctx.paths.check(batchId), state);
  writeReport(ctx, readJson(ctx.paths.batch(batchId), Batch), state);
  console.log(`Approved ${ids.length}: ${ids.join(", ")}`);
}

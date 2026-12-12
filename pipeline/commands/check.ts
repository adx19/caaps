import {
  Batch,
  CheckFile,
  Question,
  Taxonomy,
  VerifierResult,
  type PaperCode,
} from "../../src/lib/schema/index.ts";
import { config, paperConfig } from "../config.ts";
import * as z from "zod";
import { callJson, type Transport } from "../gemini.ts";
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

/** The verifier's reply for one call: one verdict per numbered item. */
const VerifyOut = z.object({ results: z.array(VerifierResult.extend({ item: z.number().int() })) });

/**
 * V1, blind: up to verifyPerCall questions per call, numbered from 1 in each call, with no key or
 * explanation. A question the reply leaves out gets no verdict (undefined) and is checked on the next run.
 */
export async function verifyMany(
  transport: Transport,
  paper: PaperCode,
  items: readonly Item[],
): Promise<(VerifierResult | undefined)[]> {
  const out: (VerifierResult | undefined)[] = Array.from({ length: items.length }, () => undefined);
  for (let i = 0; i < items.length; i += config.verifyPerCall) {
    const chunk = items.slice(i, i + config.verifyPerCall);
    const text = chunk
      .map(({ q, scenario }, k) => {
        const o = q.options;
        return [
          `Item ${k + 1}`,
          `Case (if any): ${scenario ?? "(none)"}`,
          `Question (${q.marks} marks): ${q.stem}`,
          `A) ${o[0]}  B) ${o[1]}  C) ${o[2]}  D) ${o[3]}`,
        ].join("\n");
      })
      .join("\n\n");
    const reply = await callJson(transport, VerifyOut, {
      model: config.models.verify,
      prompt: fill(loadPrompt("verify").text, {
        attempt: config.attempt,
        applicability_block: paperConfig(paper).applicability,
        items: text,
      }),
      docs: [],
    });
    for (const { item, ...v } of reply.results)
      if (item >= 1 && item <= chunk.length && !out[i + item - 1]) out[i + item - 1] = v;
  }
  return out;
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
  // Rounds: code checks, then one batched V1 pass; questions to regenerate come back in the next round.
  let round = items
    .filter(({ q }) => !state.items[q.local_id])
    .map((it) => ({ ...it, current: it.q, regenerated: false, note: "" }));
  while (round.length) {
    const next: typeof round = [];
    const checked = round.map((it) => {
      const rules = ruleChecks(it.current, {
        topicCodes,
        pool: pool.filter((p) => p.id !== it.q.local_id),
        dupThreshold: config.dupThreshold,
      });
      if (!rangeOk) rules.failed.push(`applicable_range: need ${want.from}..${want.to ?? "open"}`);
      // Tentatively in the pool so later questions in this round are compared with it.
      if (!rules.failed.length) pool.push({ id: it.q.local_id, text: questionText(it.current) });
      return { it, rules };
    });
    // Code checks first: a question that already fails them is not worth a verifier call.
    const toVerify = checked.filter((c) => !c.rules.failed.length);
    console.log(
      `round: ${round.length} questions, ${toVerify.length} to the verifier (${Math.ceil(toVerify.length / config.verifyPerCall)} calls)`,
    );
    const verdicts = await verifyMany(
      ctx.transport(),
      paper,
      toVerify.map((c) => ({ q: c.it.current, scenario: c.it.scenario })),
    );
    for (const { it, rules } of checked) {
      const id = it.q.local_id;
      const vi = toVerify.findIndex((c) => c.it === it);
      const verifier = vi >= 0 ? verdicts[vi]! : null;
      if (vi >= 0 && !verifier) {
        console.log(`  ${id}: no verdict returned; checked on the next run`);
        continue;
      }
      const d = verifier
        ? decide(it.current.correct_index, verifier, rules.failed)
        : { status: "retry" as const, reason: `code checks failed: ${rules.failed.join("; ")}` };
      if (d.status === "retry" && !it.regenerated) {
        console.log(`  ${id} regenerating: ${d.reason}`);
        const regen = await regenerate(ctx, paper, it.current, it.scenario, d.reason!);
        if (typeof regen !== "string") {
          next.push({ ...it, current: regen, regenerated: true });
          continue;
        }
        it.regenerated = true;
        d.reason = `${d.reason} | ${regen}`;
      }
      const status = d.status === "retry" ? "dropped" : d.status;
      const blind = verifier?.answer ? LETTERS.indexOf(verifier.answer) : null;
      state.items[id] = {
        status,
        regenerated: it.regenerated,
        reason: d.reason,
        verifier,
        result: {
          batch_id: batchId,
          prompt_version: batch.prompt_version,
          model: batch.model,
          blind_index: blind,
          blind_agrees: blind === it.current.correct_index,
          calc_ok: rules.calc?.ok ?? null,
          calc_value: rules.calc?.value ?? null,
          dup_of: rules.dup?.id ?? null,
          dup_score: rules.dup?.score ?? 0,
          checks_passed: rules.passed,
          checks_failed: rules.failed,
        },
        ...(it.current !== it.q ? { replacement: it.current } : {}),
      };
      const others = pool.filter((p) => p.id !== id);
      pool.length = 0;
      pool.push(
        ...others,
        ...(status !== "dropped" ? [{ id, text: questionText(it.current) }] : []),
      );
      console.log(`  ${id} ${status}${d.reason && status !== "passed" ? `: ${d.reason}` : ""}`);
      writeJson(ctx.paths.check(batchId), state);
    }
    round = next;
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

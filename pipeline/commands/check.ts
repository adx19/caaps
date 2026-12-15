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
import { callJson, QuotaStop, type Transport } from "../gemini.ts";
import { LETTERS } from "../lib/keys.ts";
import { decideAll, needsThird, questionText, ruleChecks } from "../lib/rules.ts";
import { keyImbalance } from "../lib/keys.ts";
import { GenOut } from "../model-schemas.ts";
import { logConceptIssue } from "../lib/concept-issues.ts";
import { modelsFor } from "../models.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, readJson, writeJson, writeText } from "../store.ts";
import type { Ctx } from "./context.ts";
import { genPrompt, loadConcepts, paperBatchIds, type Slot, toQuestion } from "./gen.ts";

/** A question as the checkers see it; outline = its chapter in the taxonomy, for V1's syllabus test. */
type Item = { q: Question; scenario: string | null; outline?: string };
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

/** The question's chapter and that chapter's units, from the taxonomy. */
export function chapterOutline(taxonomy: Taxonomy, code: string): string {
  const ch = code.split(".").slice(0, 2).join(".");
  const chapter = taxonomy.topics.find((t) => t.code === ch);
  const units = taxonomy.topics.filter((t) => t.level === "unit" && t.code.startsWith(`${ch}.`));
  const head = `${ch} ${chapter?.name ?? "(not in the taxonomy)"}`;
  return units.length
    ? `${head} (units: ${units.map((u) => `${u.code} ${u.name}`).join("; ")})`
    : head;
}

const itemText = ({ q, scenario }: Item, k: number) => {
  const o = q.options;
  return [
    `Item ${k + 1}`,
    `Case (if any): ${scenario ?? "(none)"}`,
    `Question (${q.marks} marks): ${q.stem}`,
    `A) ${o[0]}  B) ${o[1]}  C) ${o[2]}  D) ${o[3]}`,
  ];
};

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
  model: string = config.models.verify,
): Promise<(VerifierResult | undefined)[]> {
  const out: (VerifierResult | undefined)[] = Array.from({ length: items.length }, () => undefined);
  for (let i = 0; i < items.length; i += config.verifyPerCall) {
    const chunk = items.slice(i, i + config.verifyPerCall);
    const text = chunk
      .map((it, k) =>
        [...itemText(it, k), `Syllabus outline: ${it.outline ?? "(none)"}`].join("\n"),
      )
      .join("\n\n");
    const reply = await callJson(transport, VerifyOut, {
      model,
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

export type BlindResult = { checks: { model: string; v: VerifierResult }[]; skipped: string[] };

/**
 * All blind checks for one round, each a fresh call with no key or explanation: V1 on every item, the
 * second verifier on the items V1 did not reject, and the third (2-mark and calculation questions that
 * both would pass) while its daily quota lasts; out of quota, it is recorded as skipped. undefined = V1
 * or the second verifier returned no verdict: checked on the next run.
 */
export async function blindChecks(
  transport: Transport,
  paper: PaperCode,
  items: readonly Item[],
  v1: string = config.models.verify,
): Promise<(BlindResult | undefined)[]> {
  const { verify2, verify3 } = config.models;
  const out: (BlindResult | undefined)[] = (await verifyMany(transport, paper, items, v1)).map(
    (v) => (v ? { checks: [{ model: v1, v }], skipped: [] } : undefined),
  );
  const status = (i: number) => decideAll(items[i]!.q.correct_index, out[i]!.checks, []).status;
  const second = items.flatMap((_, i) => (out[i] && status(i) !== "retry" ? [i] : []));
  const v2 = second.length
    ? await verifyMany(
        transport,
        paper,
        second.map((i) => items[i]!),
        verify2,
      )
    : [];
  second.forEach((i, k) => {
    if (v2[k]) out[i]!.checks.push({ model: verify2, v: v2[k] });
    else out[i] = undefined;
  });
  const third = items.flatMap((it, i) =>
    out[i] && needsThird(it.q) && status(i) === "passed" ? [i] : [],
  );
  let v3: (VerifierResult | undefined)[] = [];
  if (third.length)
    try {
      v3 = await verifyMany(
        transport,
        paper,
        third.map((i) => items[i]!),
        verify3,
      );
    } catch (err) {
      if (!(err instanceof QuotaStop)) throw err;
      console.log(
        `  third check skipped for ${third.length} questions: ${verify3} is out of daily quota`,
      );
    }
  third.forEach((i, k) => {
    if (v3[k]) out[i]!.checks.push({ model: verify3, v: v3[k] });
    else out[i]!.skipped.push(verify3);
  });
  return out;
}

const ExplainOut = z.object({
  results: z.array(
    z.object({ item: z.number().int(), ok: z.boolean(), wrong_statement: z.string().nullable() }),
  ),
});
export type ExplainVerdict = { ok: boolean; note: string | null };

/** V2: up to explainPerCall questions per call, with key and explanation; flags any wrong statement in the explanation. */
export async function checkExplanations(
  transport: Transport,
  paper: PaperCode,
  items: readonly Item[],
): Promise<(ExplainVerdict | undefined)[]> {
  const out: (ExplainVerdict | undefined)[] = Array.from({ length: items.length }, () => undefined);
  for (let i = 0; i < items.length; i += config.explainPerCall) {
    const chunk = items.slice(i, i + config.explainPerCall);
    const text = chunk
      .map((it, k) =>
        [
          ...itemText(it, k),
          `Key: ${LETTERS[it.q.correct_index]}`,
          `Explanation: ${it.q.explanation}`,
        ].join("\n"),
      )
      .join("\n\n");
    const reply = await callJson(transport, ExplainOut, {
      model: config.models.explain,
      prompt: fill(loadPrompt("explain").text, {
        attempt: config.attempt,
        applicability_block: paperConfig(paper).applicability,
        items: text,
      }),
      docs: [],
    });
    for (const r of reply.results)
      if (r.item >= 1 && r.item <= chunk.length && !out[i + r.item - 1])
        out[i + r.item - 1] = { ok: r.ok, note: r.ok ? null : (r.wrong_statement ?? "flagged") };
  }
  return out;
}

const RewriteOut = z.object({
  results: z.array(
    z.object({ item: z.number().int(), explanation: z.string().trim().min(40).max(1500) }),
  ),
});

/** Rewrites only the explanations V2 flagged (generator model), up to explainPerCall per call. */
export async function rewriteExplanations(
  transport: Transport,
  paper: PaperCode,
  items: readonly (Item & { note: string })[],
  model: string = config.models.generate,
): Promise<(string | undefined)[]> {
  const out: (string | undefined)[] = Array.from({ length: items.length }, () => undefined);
  for (let i = 0; i < items.length; i += config.explainPerCall) {
    const chunk = items.slice(i, i + config.explainPerCall);
    const text = chunk
      .map((it, k) =>
        [
          ...itemText(it, k),
          `Key: ${LETTERS[it.q.correct_index]}`,
          `Current explanation: ${it.q.explanation}`,
          `Reviewer note: ${it.note}`,
        ].join("\n"),
      )
      .join("\n\n");
    const reply = await callJson(transport, RewriteOut, {
      model,
      prompt: fill(loadPrompt("explain-fix").text, {
        attempt: config.attempt,
        applicability_block: paperConfig(paper).applicability,
        items: text,
      }),
      docs: [],
    });
    for (const r of reply.results)
      if (r.item >= 1 && r.item <= chunk.length && !out[i + r.item - 1])
        out[i + r.item - 1] = r.explanation;
  }
  return out;
}

/** One regeneration: G1 for the same slot and key letter, with the failure note appended. */
async function regenerate(
  ctx: Ctx,
  paper: PaperCode,
  model: string,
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
    examinable_detail: concept?.examinable_detail ?? false,
    limits_current:
      !concept ||
      !paperConfig(paper).thresholdSources ||
      paperConfig(paper).thresholdSources!.includes(concept.source),
    key: LETTERS[q.correct_index]!,
  };
  const task = scenario
    ? `one MCQ of ${q.marks} mark${q.marks === 2 ? "s" : ""} on the existing case scenario below; do not rewrite the case and return the question in "standalone".\nCase scenario:\n${scenario}`
    : `1 standalone MCQ of ${q.marks} mark${q.marks === 2 ? "s" : ""}`;
  const prompt =
    genPrompt(paper, [slot], task, "(see the earlier version's slot)") +
    fill(loadPrompt("regen-note").text, { note });
  const reply = await callJson(ctx.transport(), GenOut, {
    model,
    prompt,
    docs: [],
  });
  const o = reply.standalone[0] ?? reply.cases[0]?.questions[0];
  if (!o) {
    const reason = reply.skipped[0]?.reason ?? "no question returned";
    if (reply.skipped[0] && !reason.startsWith("threshold"))
      logConceptIssue(ctx.paths.conceptIssues, {
        paper,
        question: q.local_id,
        concept: q.concept,
        by: "G1 refused",
        note: reason,
      });
    return `generator skipped it: ${reason}`;
  }
  const parsed = toQuestion({ ...o, slot_index: 0 }, slot, q.local_id);
  return parsed.success
    ? parsed.data
    : `regenerated question invalid: ${parsed.error.issues[0]?.message}`;
}

export async function check(ctx: Ctx, batchId: string) {
  const batch = readJson(ctx.paths.batch(batchId), Batch);
  const paper = batch.paper;
  const taxonomy = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const topicCodes = new Set(taxonomy.topics.map((t) => t.code));
  const state: CheckFile = readCheck(ctx, batchId) ?? { batch_id: batchId, items: {} };
  const want = paperConfig(paper).applicable;
  const rangeOk = batch.applicable_from === want.from && batch.applicable_to === want.to;
  const items = itemsOf(batch).map((it) => ({
    ...it,
    outline: chapterOutline(taxonomy, it.q.topic_code),
  }));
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
      `round: ${round.length} questions, ${toVerify.length} to the blind checkers (V1: ${Math.ceil(toVerify.length / config.verifyPerCall)} calls)`,
    );
    const verdicts = await blindChecks(
      ctx.transport(),
      paper,
      toVerify.map((c) => ({ q: c.it.current, scenario: c.it.scenario, outline: c.it.outline })),
      modelsFor(batchId).verify,
    );
    for (const { it, rules } of checked) {
      const id = it.q.local_id;
      const vi = toVerify.findIndex((c) => c.it === it);
      const all = vi >= 0 ? verdicts[vi] : null;
      if (vi >= 0 && !all) {
        console.log(`  ${id}: no verdict returned; checked on the next run`);
        continue;
      }
      const verifier = all?.checks[0]?.v ?? null;
      for (const { model, v } of all?.checks ?? [])
        if (v.answer === null || v.flags.some((f) => f === "outdated_law" || f === "no_correct"))
          logConceptIssue(ctx.paths.conceptIssues, {
            paper,
            question: id,
            concept: it.current.concept,
            by: "V1 flagged",
            note: `${model}: ${v.flags.join(", ") || "no answer"}: ${v.flag_note || v.working}`,
          });
      const d = all
        ? decideAll(it.current.correct_index, all.checks, rules.failed)
        : {
            status: "retry" as const,
            reason: `code checks failed: ${rules.failed.join("; ")}`,
            passed: [] as string[],
          };
      if (d.status === "retry" && !it.regenerated) {
        console.log(`  ${id} regenerating: ${d.reason}`);
        const regen = await regenerate(
          ctx,
          paper,
          modelsFor(batchId).generate,
          it.current,
          it.scenario,
          d.reason!,
        );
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
        ...(all ? { more_verifiers: all.checks.slice(1) } : {}),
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
          checkers_passed: d.passed,
          checkers_skipped: all?.skipped ?? [],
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
  await explanationPass(ctx, paper, batchId, items, state);
  writeReport(ctx, batch, state);
  console.log(`Report: ${ctx.paths.report(batchId)}`);
}

/**
 * V2 on every kept question not yet checked: a flagged explanation is rewritten once (explanation only)
 * and checked again; if it is still flagged, or the rewrite fails, the question is held for the reviewer.
 */
async function explanationPass(
  ctx: Ctx,
  paper: PaperCode,
  batchId: string,
  items: readonly Item[],
  state: CheckFile,
) {
  const kept = items
    .filter(({ q }) => {
      const s = state.items[q.local_id];
      return s && s.status !== "dropped" && !s.explanation;
    })
    .map((it) => ({ ...it, q: finalQuestion(it.q, state) }));
  if (!kept.length) return;
  console.log(
    `V2: ${kept.length} explanations (${Math.ceil(kept.length / config.explainPerCall)} calls)`,
  );
  const first = await checkExplanations(ctx.transport(), paper, kept);
  const flagged = kept.flatMap((it, i) =>
    first[i] && !first[i].ok ? [{ ...it, note: first[i].note ?? "" }] : [],
  );
  const texts = flagged.length
    ? await rewriteExplanations(ctx.transport(), paper, flagged, modelsFor(batchId).generate)
    : [];
  const fixed = flagged.flatMap((it, i) =>
    texts[i] ? [{ ...it, q: { ...it.q, explanation: texts[i] } }] : [],
  );
  const again = fixed.length ? await checkExplanations(ctx.transport(), paper, fixed) : [];
  for (const [i, it] of kept.entries()) {
    const v = first[i];
    const id = it.q.local_id;
    if (!v) {
      console.log(`  ${id}: no explanation verdict; checked on the next run`);
      continue;
    }
    const s = state.items[id]!;
    if (v.ok) {
      s.explanation = { ok: true, note: null, rewritten: false };
      continue;
    }
    const fi = fixed.findIndex((f) => f.q.local_id === id);
    if (fi >= 0 && again[fi]?.ok) {
      s.replacement = fixed[fi]!.q;
      s.explanation = { ok: true, note: v.note, rewritten: true };
      console.log(`  ${id} explanation rewritten: ${v.note}`);
    } else {
      const note = (fi >= 0 ? again[fi]?.note : null) ?? v.note;
      s.status = "held";
      s.explanation = { ok: false, note, rewritten: fi >= 0 };
      s.reason = `explanation flagged: ${note}`;
      console.log(`  ${id} held: explanation flagged: ${note}`);
    }
  }
  writeJson(ctx.paths.check(batchId), state);
}

/** Which blind checkers passed a question (agree, high, no flags) and which were skipped. */
const checkersLine = (r: CheckFile["items"][string]["result"]) =>
  r.checkers_passed
    ? `Checkers passed: ${r.checkers_passed.join(", ") || "none"}${r.checkers_skipped?.length ? `; skipped (no quota): ${r.checkers_skipped.join(", ")}` : ""}.`
    : "Checked by one verifier (before 15 Dec 2026).";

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
    `${batch.paper}, ${batch.attempt} (applicable ${batch.applicable_from} to ${batch.applicable_to ?? "open"}). Generator ${batch.model} (${batch.prompt_version}), blind checkers ${modelsFor(batch.batch_id).verify} and ${config.models.verify2}, plus ${config.models.verify3} for 2-mark and calculation questions while its daily quota lasts (${loadPrompt("verify").version}), explanation check ${config.models.explain} (${loadPrompt("explain").version}). Report written ${new Date().toISOString()}.`,
    "",
    "| Total | Passed | Held | Dropped | Regenerated | Not checked yet | Skipped by generator |",
    "|---|---|---|---|---|---|---|",
    `| ${entries.length} | ${count("passed")} | ${count("held")} | ${count("dropped")} | ${entries.filter((e) => e.s?.regenerated).length} | ${entries.filter((e) => !e.s).length} | ${batch.skipped.length} |`,
    "",
    `Key letters of kept questions: ${LETTERS.map((l, i) => `${l} ${keys.filter((k) => k === i).length}`).join(", ")}${keyImbalance(keys) ? " (unbalanced)" : ""}.`,
    "",
    "## Held (every checker agrees, at least one with medium confidence, or the explanation is flagged; not loaded until approved)",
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
      ...(e.s!.more_verifiers ?? []).flatMap((m) => [
        `${m.model} (${m.v.confidence}): ${m.v.working}`,
        "",
      ]),
      checkersLine(e.s!.result),
      "",
      ...(e.s!.explanation && !e.s!.explanation.ok
        ? [`Explanation check: ${e.s!.explanation.note ?? ""}`, ""]
        : []),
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
          `- ${e.q.local_id} (${e.q.topic_code}, ${e.q.marks}m, ${e.q.difficulty}, ${e.q.kind})${e.s!.regenerated ? " regenerated" : ""}${e.s!.explanation?.rewritten ? " explanation rewritten" : ""}. ${checkersLine(e.s!.result)}`,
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

/** Drops questions the reviewer rejects (they never reach Supabase or a mock). */
export function retireItems(state: CheckFile, ids: string[], reason: string): CheckFile {
  const missing = ids.filter((id) => !state.items[id]);
  if (missing.length) throw new Error(`not in ${state.batch_id}: ${missing.join(", ")}`);
  for (const id of ids) {
    state.items[id]!.status = "dropped";
    state.items[id]!.reason = `retired by reviewer: ${reason}`;
  }
  return state;
}

export function retire(ctx: Ctx, batchId: string, ids: string[], reason: string) {
  const state = readCheck(ctx, batchId);
  if (!state) throw new Error(`no check results for ${batchId}; run check first`);
  writeJson(ctx.paths.check(batchId), retireItems(state, ids, reason));
  writeReport(ctx, readJson(ctx.paths.batch(batchId), Batch), state);
  console.log(`Retired ${ids.length}: ${ids.join(", ")}`);
}

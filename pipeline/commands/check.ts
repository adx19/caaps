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
import {
  decideAll,
  decideStronger,
  questionText,
  repairCalcAnswer,
  ruleChecks,
} from "../lib/rules.ts";
import { keyImbalance } from "../lib/keys.ts";
import { GenOut } from "../model-schemas.ts";
import { logConceptIssue } from "../lib/concept-issues.ts";
import { checkersFor, writerOf } from "../models.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, readJson, writeJson, writeText } from "../store.ts";
import type { Ctx } from "./context.ts";
import { genPrompt, loadConcepts, paperBatchIds, type Slot, toQuestion } from "./gen.ts";

/** A question as the checkers see it; outline = its chapter in the taxonomy, for V1's syllabus test. */
export type Item = { q: Question; scenario: string | null; outline?: string };
export const itemsOf = (b: Batch): Item[] => [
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
 * One blind checker: up to verifyPerCall questions per call, numbered from 1 in each call, with no key or
 * explanation. A question the reply leaves out gets no verdict (undefined). With untilQuota, a daily quota
 * stop ends the run early and keeps the verdicts so far (the rest stay undefined) instead of throwing.
 */
export async function verifyMany(
  transport: Transport,
  paper: PaperCode,
  items: readonly Item[],
  model: string = config.models.verify,
  untilQuota = false,
): Promise<(VerifierResult | undefined)[]> {
  const out: (VerifierResult | undefined)[] = Array.from({ length: items.length }, () => undefined);
  for (let i = 0; i < items.length; i += config.verifyPerCall) {
    const chunk = items.slice(i, i + config.verifyPerCall);
    const text = chunk
      .map((it, k) =>
        [...itemText(it, k), `Syllabus outline: ${it.outline ?? "(none)"}`].join("\n"),
      )
      .join("\n\n");
    let reply: z.infer<typeof VerifyOut>;
    try {
      reply = await callJson(transport, VerifyOut, {
        model,
        prompt: fill(loadPrompt("verify").text, {
          attempt: config.attempt,
          applicability_block: paperConfig(paper).applicability,
          items: text,
        }),
        docs: [],
      });
    } catch (err) {
      if (!untilQuota || !(err instanceof QuotaStop)) throw err;
      console.log(`  ${model} is out of daily quota: ${items.length - i} questions skip it`);
      break;
    }
    for (const { item, ...v } of reply.results)
      if (item >= 1 && item <= chunk.length && !out[i + item - 1]) out[i + item - 1] = v;
  }
  return out;
}

export type BlindResult = { checks: { model: string; v: VerifierResult }[]; skipped: string[] };

/**
 * All blind checks for one round, each a fresh call with no key or explanation, never on the writer's
 * model: the main checker on every item, then each extra checker on the items not yet rejected, while its
 * daily quota lasts (out of quota or no verdict = recorded as skipped). A `reserved` model is kept for the
 * writer (growth) and skipped without a call. undefined = the main checker returned no verdict: checked on the
 * next run.
 */
export async function blindChecks(
  transport: Transport,
  paper: PaperCode,
  items: readonly Item[],
  writer: string,
  reserved: readonly string[] = [],
): Promise<(BlindResult | undefined)[]> {
  const { main, extra } = checkersFor(writer);
  const out: (BlindResult | undefined)[] = (await verifyMany(transport, paper, items, main)).map(
    (v) => (v ? { checks: [{ model: main, v }], skipped: [] } : undefined),
  );
  for (const model of extra) {
    const open = items.flatMap((it, i) =>
      out[i] && decideAll(it.q.correct_index, out[i].checks, []).status !== "retry" ? [i] : [],
    );
    if (!open.length) break;
    if (reserved.includes(model)) {
      for (const i of open) out[i]!.skipped.push(model);
      continue;
    }
    const vs = await verifyMany(
      transport,
      paper,
      open.map((i) => items[i]!),
      model,
      true,
    );
    open.forEach((i, k) => {
      if (vs[k]) out[i]!.checks.push({ model, v: vs[k] });
      else out[i]!.skipped.push(model);
    });
  }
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

/**
 * `pnpm check --batch`. With `reserved` (`--reserve-writer`: the daily run, before growth), those models are
 * kept for the writer: they check nothing, and a question that needs the writer (a regeneration or an
 * explanation rewrite) is left unrecorded, so a later run checks it again with the quota growth left.
 */
export async function check(ctx: Ctx, batchId: string, reserved: readonly string[] = []) {
  const batch = readJson(ctx.paths.batch(batchId), Batch);
  const paper = batch.paper;
  const taxonomy = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const topicCodes = new Set(taxonomy.topics.map((t) => t.code));
  const state: CheckFile = readCheck(ctx, batchId) ?? { batch_id: batchId, items: {} };
  const want = paperConfig(paper).applicable;
  const rangeOk = batch.applicable_from === want.from && batch.applicable_to === want.to;
  const writer = writerOf(batch);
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
  // A number G1 put in calc.answer instead of a step name is repaired before the code checks (kept as the replacement).
  let round = items
    .filter(({ q }) => !state.items[q.local_id])
    .map((it) => ({ ...it, current: repairCalcAnswer(it.q), regenerated: false, note: "" }));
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
      `round: ${round.length} questions, ${toVerify.length} to the blind checkers (main: ${Math.ceil(toVerify.length / config.verifyPerCall)} calls)`,
    );
    const verdicts = await blindChecks(
      ctx.transport(),
      paper,
      toVerify.map((c) => ({ q: c.it.current, scenario: c.it.scenario, outline: c.it.outline })),
      batch.model,
      reserved,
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
      // Rejected only by the main checker (flash-lite), code checks passed: held until 3.6-flash or 3.8-flash decide.
      const onlyMain =
        d.status === "retry" &&
        writer === "claude" &&
        !rules.failed.length &&
        all?.checks.length === 1;
      if (onlyMain) {
        d.status = "held";
        d.reason = `rejected only by ${d.reason}; waits for ${checkersFor(batch.model).extra.join(" or ")}`;
      } else if (d.status === "retry" && writer === "claude") {
        // Gemini never rewrites a question Claude wrote: it is dropped, its concept is free for a new batch.
        d.reason = `${d.reason} | written by Claude: write a new question in a later batch`;
      } else if (
        d.status === "retry" &&
        !it.regenerated &&
        reserved.includes(config.models.generate)
      ) {
        console.log(
          `  ${id}: needs regenerating (${d.reason}); waits for the writer's quota, checked on a later run`,
        );
        continue;
      } else if (d.status === "retry" && !it.regenerated) {
        console.log(`  ${id} regenerating: ${d.reason}`);
        const regen = await regenerate(
          ctx,
          paper,
          config.models.generate,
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
        ...(onlyMain ? { awaiting_stronger: true } : {}),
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
  await strongerPass(ctx, paper, batchId, items, state, batch.model, reserved);
  await explanationPass(ctx, paper, batchId, items, state, writer, reserved);
  writeReport(ctx, batch, state);
  console.log(`Report: ${ctx.paths.report(batchId)}`);
}

/**
 * Questions held because only flash-lite rejected them (awaiting_stronger), checked blind by the extra checkers
 * (3.6-flash, 3.8-flash; never the writer or a reserved model) while their quota lasts, and settled by
 * decideStronger. With no verdict yet they stay held for a later run.
 */
async function strongerPass(
  ctx: Ctx,
  paper: PaperCode,
  batchId: string,
  items: readonly Item[],
  state: CheckFile,
  writer: string,
  reserved: readonly string[],
) {
  const open = items
    .filter(({ q }) => state.items[q.local_id]?.awaiting_stronger)
    .map((it) => ({ ...it, q: finalQuestion(it.q, state) }));
  if (!open.length) return;
  const models = checkersFor(writer).extra.filter((m) => !reserved.includes(m));
  const checks = open.map(() => [] as { model: string; v: VerifierResult }[]);
  for (const model of models) {
    const vs = await verifyMany(ctx.transport(), paper, open, model, true);
    vs.forEach((v, i) => {
      if (v) checks[i]!.push({ model, v });
    });
  }
  for (const [i, it] of open.entries()) {
    const id = it.q.local_id;
    const s = state.items[id]!;
    const d = decideStronger(it.q.correct_index, checks[i]!);
    if (!d) {
      console.log(`  ${id}: still waits for a stronger checker`);
      continue;
    }
    delete s.awaiting_stronger;
    s.more_verifiers = [...(s.more_verifiers ?? []), ...checks[i]!];
    s.result.checkers_passed = d.passed;
    s.result.checkers_skipped = models.filter((m) => !checks[i]!.some((c) => c.model === m));
    const explanationHeld = d.status === "passed" && s.explanation?.ok === false;
    if (!explanationHeld) {
      s.status = d.status;
      s.reason = d.reason;
    }
    console.log(`  ${id} ${s.status} after the stronger check${d.reason ? `: ${d.reason}` : ""}`);
  }
  writeJson(ctx.paths.check(batchId), state);
}

/**
 * V2 on every kept question not yet checked: a flagged explanation is rewritten once by Gemini's G1
 * (explanation only; never for a Claude batch) and checked again; if it is still flagged, or there is no
 * rewrite, the question is held for the reviewer.
 */
async function explanationPass(
  ctx: Ctx,
  paper: PaperCode,
  batchId: string,
  items: readonly Item[],
  state: CheckFile,
  writer: "claude" | "gemini",
  reserved: readonly string[],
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
  const waits = writer === "gemini" && reserved.includes(config.models.generate);
  const texts =
    flagged.length && writer === "gemini" && !waits
      ? await rewriteExplanations(ctx.transport(), paper, flagged, config.models.generate)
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
    if (waits) {
      delete state.items[id];
      console.log(
        `  ${id}: explanation flagged (${v.note}); the rewrite waits for the writer's quota, checked on a later run`,
      );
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
    `${batch.paper}, ${batch.attempt} (applicable ${batch.applicable_from} to ${batch.applicable_to ?? "open"}). Written by ${batch.model} (${batch.prompt_version}), blind checker ${checkersFor(batch.model).main} on every question, plus ${checkersFor(batch.model).extra.join(" and ")} while their daily quota lasts (${loadPrompt("verify").version}), explanation check ${config.models.explain} (${loadPrompt("explain").version}). Report written ${new Date().toISOString()}.`,
    "",
    "| Total | Passed | Held | Dropped | Regenerated | Not checked yet | Skipped by generator |",
    "|---|---|---|---|---|---|---|",
    `| ${entries.length} | ${count("passed")} | ${count("held")} | ${count("dropped")} | ${entries.filter((e) => e.s?.regenerated).length} | ${entries.filter((e) => !e.s).length} | ${batch.skipped.length} |`,
    "",
    `Key letters of kept questions: ${LETTERS.map((l, i) => `${l} ${keys.filter((k) => k === i).length}`).join(", ")}${keyImbalance(keys) ? " (unbalanced)" : ""}.`,
    "",
    "## Held (every checker agrees, at least one with medium confidence; or the explanation is flagged; or only flash-lite rejected it and it waits for a stronger checker; or the stronger checkers disagree. Not loaded until approved)",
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
  for (const id of ids) {
    state.items[id]!.status = "passed";
    delete state.items[id]!.awaiting_stronger;
  }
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

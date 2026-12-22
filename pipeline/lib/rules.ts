import type { Question, VerifierResult } from "../../src/lib/schema/index.ts";
import { checkCalc, repairAnswer } from "./calc.ts";
import { nearestDuplicate } from "./dup.ts";
import { LETTERS } from "./keys.ts";

const ALL_NONE =
  /\b(all|none|both)\s+of\s+(the\s+)?above\b|\bboth\s+\(?[a-d]\)?\s+and\s+\(?[a-d]\)?/i;

export const questionText = (q: Pick<Question, "stem" | "options">) =>
  [q.stem, ...q.options].join(" | ");

/** Code checks on one schema-valid question (schema, distinct options and section are already enforced by Zod). */
export function ruleChecks(
  q: Question,
  ctx: {
    topicCodes: ReadonlySet<string>;
    pool: readonly { id: string; text: string }[];
    dupThreshold: number;
  },
) {
  const passed = ["schema", "distinct_options", "section"];
  const failed: string[] = [];
  (q.options.some((o) => ALL_NONE.test(o)) ? failed : passed).push("no_all_none_of_above");
  (ctx.topicCodes.has(q.topic_code) ? passed : failed).push("topic_in_taxonomy");
  let calc: { ok: boolean; value: number | null; reason: string | null } | null = null;
  if (q.kind === "calculation" && q.calc) {
    calc = checkCalc(q.calc, q.options, q.correct_index);
    (calc.ok ? passed : failed).push(calc.ok ? "calc" : `calc: ${calc.reason}`);
  }
  const dup = nearestDuplicate(questionText(q), ctx.pool);
  const isDup = dup !== null && dup.score >= ctx.dupThreshold;
  (isDup ? failed : passed).push(
    isDup ? `near_duplicate of ${dup.id} (${dup.score.toFixed(2)})` : "not_duplicate",
  );
  return { passed, failed, calc, dup };
}

/** The question with calc.answer pointing to a step (see repairAnswer); the same object when nothing changes. */
export function repairCalcAnswer(q: Question): Question {
  if (!q.calc) return q;
  const calc = repairAnswer(q.calc);
  return calc === q.calc ? q : { ...q, calc };
}

/**
 * Every blind checker must agree with the key at high confidence with no flags to pass. Any rejection
 * (disagree, low, flags, no answer) means retry; otherwise medium confidence on any checker means held.
 * `passed` lists the models that agreed with high confidence and no flags.
 */
export function decideAll(
  keyIndex: number,
  checks: readonly { model: string; v: VerifierResult }[],
  failed: readonly string[],
): { status: "passed" | "held" | "retry"; reason: string | null; passed: string[] } {
  const each = checks.map((c) => ({ model: c.model, d: decide(keyIndex, c.v, failed) }));
  const passed = each.filter((e) => e.d.status === "passed").map((e) => e.model);
  const worst = each.find((e) => e.d.status === "retry") ?? each.find((e) => e.d.status === "held");
  if (!worst) return { status: "passed", reason: null, passed };
  return { status: worst.d.status, reason: `${worst.model}: ${worst.d.reason}`, passed };
}

/**
 * A question only the main checker (flash-lite) rejected, decided by the stronger checkers (3.6-flash, 3.8-flash)
 * that gave a verdict: every one agrees with high confidence and no flags = passed, every one gives another
 * answer = dropped, anything else (they split, or agree with a flag or less than high confidence) = held for the
 * reviewer with each checker's working. null = none has given a verdict yet.
 */
export function decideStronger(
  keyIndex: number,
  checks: readonly { model: string; v: VerifierResult }[],
): { status: "passed" | "held" | "dropped"; reason: string | null; passed: string[] } | null {
  if (!checks.length) return null;
  const key = LETTERS[keyIndex]!;
  const passed = checks
    .filter((c) => decide(keyIndex, c.v, []).status === "passed")
    .map((c) => c.model);
  if (passed.length === checks.length) return { status: "passed", reason: null, passed };
  const said = checks
    .map(
      (c) =>
        `${c.model} answered ${c.v.answer ?? "none"} (${c.v.confidence})${c.v.flags.length ? `, flags ${c.v.flags.join(", ")} ${c.v.flag_note}` : ""}: ${c.v.working}`,
    )
    .join(" | ");
  if (checks.every((c) => c.v.answer !== key))
    return {
      status: "dropped",
      reason: `stronger checkers reject it (key ${key}): ${said}`,
      passed,
    };
  return { status: "held", reason: `checkers disagree on the law (key ${key}): ${said}`, passed };
}
export function decide(
  keyIndex: number,
  v: VerifierResult,
  failed: readonly string[],
): { status: "passed" | "held" | "retry"; reason: string | null } {
  const key = LETTERS[keyIndex]!;
  if (failed.length) return { status: "retry", reason: `code checks failed: ${failed.join("; ")}` };
  if (v.answer !== key)
    return {
      status: "retry",
      reason: `blind verifier answered ${v.answer ?? "none"}, key is ${key}. Its working: ${v.working}`,
    };
  if (v.flags.length)
    return { status: "retry", reason: `verifier flags: ${v.flags.join(", ")}. ${v.flag_note}` };
  if (v.confidence === "high") return { status: "passed", reason: null };
  if (v.confidence === "medium")
    return { status: "held", reason: "verifier agrees with medium confidence" };
  return {
    status: "retry",
    reason: `verifier agrees with low confidence. Its working: ${v.working}`,
  };
}

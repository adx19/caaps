import type { Question, VerifierResult } from "../../src/lib/schema/index.ts";
import { checkCalc } from "./calc.ts";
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

/** Pass = V1 agrees + high + no flags + all code checks; agree + medium = held; anything else = regenerate (or drop). */
/** 2-mark and calculation questions get the third blind check while its quota lasts. */
export const needsThird = (q: Pick<Question, "marks" | "kind">) =>
  q.marks === 2 || q.kind === "calculation";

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

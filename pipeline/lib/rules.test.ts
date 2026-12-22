import { describe, expect, it } from "vite-plus/test";
import { Question, type VerifierResult } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import fc from "fast-check";
import { decide, decideAll, decideStronger, repairCalcAnswer, ruleChecks } from "./rules.ts";

const v = (o: Partial<VerifierResult> = {}): VerifierResult => ({
  answer: "C",
  confidence: "high",
  working: "w",
  flags: [],
  flag_note: "",
  ...o,
});
const ctx = { topicCodes: new Set(["P2.C03"]), pool: [], dupThreshold: 0.6 };

describe("decide", () => {
  it("passes agree + high + no flags, holds agree + medium, retries the rest", () => {
    expect(decide(2, v(), []).status).toBe("passed");
    expect(decide(2, v({ confidence: "medium" }), []).status).toBe("held");
    expect(decide(2, v({ confidence: "low" }), []).status).toBe("retry");
    expect(decide(1, v(), []).status).toBe("retry");
    expect(decide(2, v({ answer: null }), []).status).toBe("retry");
    expect(decide(2, v({ flags: ["ambiguous_wording"] }), []).status).toBe("retry");
    expect(decide(2, v(), ["topic_in_taxonomy"]).status).toBe("retry");
  });
});

describe("decideAll (every blind checker must agree)", () => {
  const A = "gemini-3.8-flash";
  const B = "gemini-3.5-flash-lite";
  it("passes only when both agree with high confidence and no flags, and lists who passed it", () => {
    expect(
      decideAll(
        2,
        [
          { model: A, v: v() },
          { model: B, v: v() },
        ],
        [],
      ),
    ).toEqual({
      status: "passed",
      reason: null,
      passed: [A, B],
    });
  });
  it("holds when either agrees with medium confidence and none rejects", () => {
    const d = decideAll(
      2,
      [
        { model: A, v: v() },
        { model: B, v: v({ confidence: "medium" }) },
      ],
      [],
    );
    expect(d.status).toBe("held");
    expect(d.reason).toContain(B);
    expect(d.passed).toEqual([A]);
  });
  it("retries when any checker disagrees, is low or flags, even if another holds", () => {
    const d = decideAll(
      2,
      [
        { model: A, v: v({ confidence: "medium" }) },
        { model: B, v: v({ answer: "A" }) },
      ],
      [],
    );
    expect(d.status).toBe("retry");
    expect(d.reason).toContain(B);
    expect(
      decideAll(
        2,
        [
          { model: A, v: v() },
          { model: B, v: v({ flags: ["trick_question"] }) },
        ],
        [],
      ).status,
    ).toBe("retry");
  });
  it("retries on failed code checks", () => {
    expect(decideAll(2, [{ model: A, v: v() }], ["calc"]).status).toBe("retry");
  });
  it("property: passed iff every verdict is agree + high + no flags", () => {
    const verdict = fc.record({
      answer: fc.constantFrom("A", "B", "C", "D", null),
      confidence: fc.constantFrom("high", "medium", "low"),
      flags: fc.constantFrom<VerifierResult["flags"]>([], ["ambiguous_wording"]),
    });
    fc.assert(
      fc.property(fc.array(verdict, { minLength: 1, maxLength: 3 }), (vs) => {
        const checks = vs.map((x, i) => ({ model: `m${i}`, v: v(x) }));
        const all = vs.every((x) => x.answer === "C" && x.confidence === "high" && !x.flags.length);
        expect(decideAll(2, checks, []).status === "passed").toBe(all);
      }),
    );
  });
});

describe("repairCalcAnswer", () => {
  const calcQ = (answer: string) =>
    Question.parse(
      q({
        stem: "A company pays a fee of 1,000 for each of 15 directors. What is the total fee?",
        options: ["₹ 15,000", "₹ 1,500", "₹ 10,000", "₹ 16,000"],
        correct_index: 0,
        kind: "calculation",
        calc: {
          inputs: { fee: 1000, directors: 15 },
          steps: [{ name: "total_fee", expr: "fee * directors" }],
          answer,
          unit: "INR",
        },
      }),
    );
  it("turns a number in calc.answer into the step name, so the calc code check passes", () => {
    expect(ruleChecks(calcQ("₹ 15,000"), ctx).failed[0]).toMatch(/answer step missing/);
    const fixed = repairCalcAnswer(calcQ("₹ 15,000"));
    expect(fixed.calc!.answer).toBe("total_fee");
    expect(ruleChecks(fixed, ctx).failed).toEqual([]);
  });
  it("returns the same question when nothing needs repair", () => {
    const ok = calcQ("total_fee");
    expect(repairCalcAnswer(ok)).toBe(ok);
    const concept = Question.parse(q());
    expect(repairCalcAnswer(concept)).toBe(concept);
  });
});

describe("ruleChecks", () => {
  it("fails all/none of the above, unknown topics, wrong calc and near-duplicates", () => {
    expect(ruleChecks(Question.parse(q()), ctx).failed).toEqual([]);
    expect(
      ruleChecks(Question.parse(q({ options: ["One", "Two", "Three", "None of the above"] })), ctx)
        .failed,
    ).toEqual(["no_all_none_of_above"]);
    expect(ruleChecks(Question.parse(q({ topic_code: "P2.C09" })), ctx).failed).toEqual([
      "topic_in_taxonomy",
    ]);
    const calc = Question.parse(
      q({
        kind: "calculation",
        options: ["₹ 10", "₹ 20", "₹ 30", "₹ 40"],
        correct_index: 0,
        calc: {
          inputs: { a: 10 },
          steps: [{ name: "v", expr: "a * 2" }],
          answer: "v",
          unit: "INR",
        },
      }),
    );
    expect(ruleChecks(calc, ctx).failed[0]).toMatch(/^calc: keyed option/);
    const dup = ruleChecks(Question.parse(q()), {
      ...ctx,
      pool: [{ id: "old", text: [q().stem, ...q().options].join(" | ") }],
    });
    expect(dup.failed[0]).toMatch(/^near_duplicate of old/);
  });
});

describe("decideStronger (a question only flash-lite rejected, re-checked by 3.6-flash or 3.8-flash)", () => {
  const a = "gemini-3.6-flash";
  const b = "gemini-3.8-flash";
  it("waits (null) while no stronger checker has given a verdict", () => {
    expect(decideStronger(2, [])).toBeNull();
  });
  it("passes when every stronger checker agrees with high confidence and no flags", () => {
    expect(decideStronger(2, [{ model: a, v: v() }])).toEqual({
      status: "passed",
      reason: null,
      passed: [a],
    });
    expect(
      decideStronger(2, [
        { model: a, v: v() },
        { model: b, v: v() },
      ])!.status,
    ).toBe("passed");
  });
  it("drops when every stronger checker gives another answer", () => {
    const d = decideStronger(2, [
      { model: a, v: v({ answer: "B", working: "s.57(iia): Rs 15,000" }) },
      { model: b, v: v({ answer: null }) },
    ])!;
    expect(d.status).toBe("dropped");
    expect(d.reason).toContain("s.57(iia): Rs 15,000");
  });
  it("holds for the reviewer with each checker's working when they disagree on the law", () => {
    const d = decideStronger(2, [
      { model: a, v: v({ working: "s.115BAC(2) denies 10(32)" }) },
      { model: b, v: v({ answer: "D", working: "10(32) is allowed" }) },
    ])!;
    expect(d.status).toBe("held");
    expect(d.reason).toContain(`${a} answered C (high): s.115BAC(2) denies 10(32)`);
    expect(d.reason).toContain(`${b} answered D (high): 10(32) is allowed`);
    expect(d.passed).toEqual([a]);
  });
  it("holds when a stronger checker agrees but flags the law or is not sure", () => {
    expect(
      decideStronger(2, [{ model: a, v: v({ flags: ["outdated_law"], flag_note: "old slabs?" }) }])!
        .status,
    ).toBe("held");
    expect(decideStronger(2, [{ model: a, v: v({ confidence: "medium" }) }])!.status).toBe("held");
  });
});

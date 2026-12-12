import { describe, expect, it } from "vite-plus/test";
import { Question, type VerifierResult } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { decide, ruleChecks } from "./rules.ts";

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

import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { checkCalc, evaluateCalc, evaluateExpr, extractNumbers, repairAnswer } from "./calc.ts";

const calc = (
  steps: { name: string; expr: string }[],
  inputs: Record<string, number>,
  answer: string,
) => ({
  inputs,
  steps,
  answer,
  unit: "INR" as const,
  tolerance: 0.5,
});

describe("evaluateExpr", () => {
  it("does + - * / min max round with brackets on named values", () => {
    expect(evaluateExpr("(a + b) * 2 - c / 4", { a: 1, b: 2, c: 8 })).toBe(4);
    expect(evaluateExpr("max(a, b) - min(a, b)", { a: 3, b: 10 })).toBe(7);
    expect(evaluateExpr("round(a / 3, 2)", { a: 10 })).toBe(3.33);
    expect(evaluateExpr("-a + 5", { a: 2 })).toBe(3);
  });
  it("does a square root (EOQ, Baumol), never of a negative number", () => {
    expect(evaluateExpr("sqrt(2 * a * b / c)", { a: 36000, b: 200, c: 10 })).toBe(1200);
    expect(() => evaluateExpr("sqrt(a - 5)", { a: 1 })).toThrow("square root of a negative number");
    expect(() => evaluateExpr("sqrt(a, 2)", { a: 1 })).toThrow();
  });
  it("rejects anything else", () => {
    for (const bad of [
      "a ^ 2",
      "a = 5",
      "import('fs')",
      "evaluate('1')",
      "a.constructor",
      "f(x) = x",
      "[1,2]",
      "a ? 1 : 2",
      "a % 2",
      "unknown_name + 1",
      "2 a",
      "'x'",
    ]) {
      expect(() => evaluateExpr(bad, { a: 4 }), bad).toThrow();
    }
  });
  it("rejects division by zero", () => {
    expect(() => evaluateExpr("a / 0", { a: 1 })).toThrow();
  });
  it("matches plain arithmetic for any numbers", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e6, max: 1e6 }), fc.integer({ min: 1, max: 1e6 }), (a, b) => {
        expect(evaluateExpr("a * b + a / b - b", { a, b })).toBeCloseTo(a * b + a / b - b, 6);
      }),
    );
  });
});

describe("evaluateCalc", () => {
  it("chains steps, each step usable by later ones", () => {
    const c = calc(
      [
        { name: "gross", expr: "salary + bonus" },
        { name: "tax", expr: "round(gross * rate / 100)" },
      ],
      { salary: 500000, bonus: 25000, rate: 10 },
      "tax",
    );
    expect(evaluateCalc(c)).toBe(52500);
  });
  it("fails when the answer step is missing or a step name shadows an input", () => {
    expect(() => evaluateCalc(calc([{ name: "x", expr: "a" }], { a: 1 }, "y"))).toThrow();
    expect(() => evaluateCalc(calc([{ name: "a", expr: "a + 1" }], { a: 1 }, "a"))).toThrow();
  });
});

describe("extractNumbers", () => {
  it("reads Indian grouping, rupees, percent, decimals and negatives", () => {
    expect(extractNumbers("₹ 1,25,000")).toEqual([125000]);
    expect(extractNumbers("12.5%")).toEqual([12.5]);
    expect(extractNumbers("Loss of ₹ (4,500)")).toEqual([-4500]);
    expect(extractNumbers("-3,200 and 7")).toEqual([-3200, 7]);
    expect(extractNumbers("Nil")).toEqual([0]);
  });
});

describe("checkCalc", () => {
  const c = calc([{ name: "v", expr: "a * 2" }], { a: 62500 }, "v");
  it("passes when only the keyed option shows the value", () => {
    const r = checkCalc(c, ["₹ 1,00,000", "₹ 1,25,000", "₹ 62,500", "₹ 1,50,000"], 1);
    expect(r.ok).toBe(true);
    expect(r.value).toBe(125000);
  });
  it("fails when the keyed option differs or another option also matches", () => {
    expect(checkCalc(c, ["₹ 1,00,000", "₹ 1,25,000", "₹ 62,500", "₹ 1,50,000"], 0).ok).toBe(false);
    expect(checkCalc(c, ["₹ 1,25,000.2", "₹ 1,25,000", "₹ 62,500", "₹ 1,50,000"], 1).ok).toBe(
      false,
    );
  });
});

describe("repairAnswer (calc.answer must name a step)", () => {
  const steps = [
    { name: "gross", expr: "a * 2" },
    { name: "net", expr: "gross - b" },
  ];
  it("keeps an answer that already names a step", () => {
    const c = calc(steps, { a: 15000, b: 1000 }, "net");
    expect(repairAnswer(c)).toBe(c);
  });
  it("points a number to the step that has that value", () => {
    expect(repairAnswer(calc(steps, { a: 15000, b: 1000 }, "30000")).answer).toBe("gross");
    expect(repairAnswer(calc(steps, { a: 1500000, b: 1000 }, "₹ 30,00,000")).answer).toBe("gross");
    expect(repairAnswer(calc(steps, { a: 15000, b: 1000 }, "₹ 29,000")).answer).toBe("net");
  });
  it("falls back to the last step when no step has that value, so the code check still compares it", () => {
    expect(repairAnswer(calc(steps, { a: 15000, b: 1000 }, "15000")).answer).toBe("net");
  });
  it("leaves the calc alone when its steps do not evaluate", () => {
    const c = calc([{ name: "x", expr: "unknown * 2" }], { a: 1 }, "5");
    expect(repairAnswer(c)).toBe(c);
  });
  it("always ends with an answer evaluateCalc accepts when the steps evaluate", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000 }), fc.string(), (a, answer) => {
        const c = repairAnswer(calc(steps, { a, b: 1 }, answer));
        expect(() => evaluateCalc(c)).not.toThrow();
      }),
    );
  });
});

import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { checkCalc, evaluateCalc, evaluateExpr, extractNumbers } from "./calc.ts";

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
  it("rejects anything else", () => {
    for (const bad of [
      "a ^ 2",
      "sqrt(a)",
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

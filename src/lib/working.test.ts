import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { evaluateExpr } from "../../pipeline/lib/calc.ts";
import { evaluate, label, workingRows } from "./working.ts";

const fee = {
  inputs: { fee: 1000, directors: 15, rate: 0.18 },
  steps: [
    { name: "total_fee", expr: "fee * directors" },
    { name: "gst", expr: "round(total_fee * rate, 2)" },
    { name: "payable", expr: "total_fee + gst" },
  ],
  answer: "payable",
  unit: "INR" as const,
  tolerance: 0.5,
};

describe("evaluate (the app's copy of the pipeline's calc arithmetic)", () => {
  it("does + - * / min max round, brackets and unary minus on named values", () => {
    expect(evaluate("(a + b) * 2 - c / 4", { a: 1, b: 2, c: 8 })).toBe(4);
    expect(evaluate("max(a, b) - min(a, b, 1)", { a: 3, b: 10 })).toBe(9);
    expect(evaluate("round(a / 3, 2)", { a: 10 })).toBe(3.33);
    expect(evaluate("-a + 5", { a: 2 })).toBe(3);
    expect(evaluate("1.5e3 + .5", {})).toBe(1500.5);
    expect(evaluate("sqrt(2 * a * b / c)", { a: 36000, b: 200, c: 10 })).toBe(1200);
  });
  it("refuses what the pipeline refuses", () => {
    for (const bad of [
      "a ^ 2",
      "sqrt(a - 5)",
      "sqrt(a, 2)",
      "a b",
      "2a",
      "a / 0",
      "unknown + 1",
      "(a",
      "a +",
    ])
      expect(() => evaluate(bad, { a: 1 })).toThrow();
  });
  it("gives the same value as the pipeline for any arithmetic on named values", () => {
    const leaf = fc.oneof(
      fc.constantFrom("a", "b", "c"),
      fc.integer({ min: 0, max: 9999 }).map(String),
    );
    const { expr } = fc.letrec((tie) => {
      const sub = () => tie("expr") as fc.Arbitrary<string>;
      return {
        expr: fc.oneof(
          { depthSize: "small", withCrossShrink: true },
          leaf,
          fc
            .tuple(sub(), fc.constantFrom("+", "-", "*", "/"), sub())
            .map(([x, op, y]) => `(${x} ${op} ${y})`),
          sub().map((x) => `-${x}`),
          fc.tuple(sub(), sub()).map(([x, y]) => `max(${x}, ${y})`),
          sub().map((x) => `round(${x}, 2)`),
          sub().map((x) => `sqrt(${x})`),
        ),
      };
    });
    fc.assert(
      fc.property(
        expr,
        fc.integer({ min: -1e6, max: 1e6 }),
        fc.integer({ min: 1, max: 1e5 }),
        (e, a, b) => {
          const scope = { a, b, c: 7 };
          let want: number | string;
          try {
            want = evaluateExpr(e as string, scope);
          } catch {
            want = "throws";
          }
          let got: number | string;
          try {
            got = evaluate(e as string, scope);
          } catch {
            got = "throws";
          }
          if (typeof want === "number" && typeof got === "number") expect(got).toBeCloseTo(want, 6);
          else expect(got).toBe(want);
        },
      ),
    );
  });
});

describe("workingRows", () => {
  it("lists the given figures, then each step with its working and value, the answer last with its unit", () => {
    expect(workingRows(fee)).toEqual([
      { label: "Fee", working: null, value: "1,000", answer: false },
      { label: "Directors", working: null, value: "15", answer: false },
      { label: "Rate", working: null, value: "0.18", answer: false },
      { label: "Total fee", working: "Fee × Directors", value: "15,000", answer: false },
      { label: "Gst", working: "Round(Total fee × Rate, 2)", value: "2,700", answer: false },
      { label: "Payable", working: "Total fee + Gst", value: "₹ 17,700", answer: true },
    ]);
  });
  it("writes Indian digit grouping, percent and plain units on the answer", () => {
    const one = (unit: "INR" | "percent" | "days", v: number) =>
      workingRows({
        inputs: { x: v },
        steps: [{ name: "y", expr: "x / 1" }],
        answer: "y",
        unit,
        tolerance: 0.5,
      })!.at(-1)!.value;
    expect(one("INR", 3000000)).toBe("₹ 30,00,000");
    expect(one("INR", -4500.5)).toBe("₹ -4,500.5");
    expect(one("percent", 12.5)).toBe("12.5%");
    expect(one("days", 45)).toBe("45 days");
  });
  it("gives no table when the steps do not evaluate", () => {
    expect(
      workingRows({ ...fee, steps: [{ name: "x", expr: "nope * 2" }], answer: "x" }),
    ).toBeNull();
  });
  it("labels step names for reading", () => {
    expect(label("taxable_income_ay")).toBe("Taxable income ay");
  });
});

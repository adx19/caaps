import { parse, type MathNode } from "mathjs";
import type { Calc } from "../../src/lib/schema/index.ts";

const OPS: Record<string, (a: number, b: number) => number> = {
  add: (a, b) => a + b,
  subtract: (a, b) => a - b,
  multiply: (a, b) => a * b,
  divide: (a, b) => {
    if (b === 0) throw new Error("division by zero");
    return a / b;
  },
};

const roundTo = (x: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round((x + Math.sign(x) * Number.EPSILON) * f) / f;
};

/**
 * Evaluates arithmetic on named values: + - * / unary minus, brackets, min, max, round, sqrt.
 * mathjs is used only to parse; this walker evaluates the tree and rejects every other node.
 */
export function evaluateExpr(expr: string, scope: Readonly<Record<string, number>>): number {
  const walk = (n: MathNode): number => {
    switch (n.type) {
      case "ConstantNode": {
        const v = (n as unknown as { value: unknown }).value;
        if (typeof v !== "number") throw new Error("only numeric constants allowed");
        return v;
      }
      case "SymbolNode": {
        const name = (n as unknown as { name: string }).name;
        const v = Object.hasOwn(scope, name) ? scope[name] : undefined;
        if (v === undefined) throw new Error(`unknown name: ${name}`);
        return v;
      }
      case "ParenthesisNode":
        return walk((n as unknown as { content: MathNode }).content);
      case "OperatorNode": {
        const o = n as unknown as { fn: string; args: MathNode[]; implicit?: boolean };
        if (o.implicit) throw new Error("implicit multiplication not allowed");
        if (o.fn === "unaryMinus" && o.args.length === 1) return -walk(o.args[0]!);
        if (o.fn === "unaryPlus" && o.args.length === 1) return walk(o.args[0]!);
        const op = OPS[o.fn];
        if (!op || o.args.length !== 2) throw new Error(`operator not allowed: ${o.fn}`);
        return op(walk(o.args[0]!), walk(o.args[1]!));
      }
      case "FunctionNode": {
        const f = n as unknown as { fn: MathNode; args: MathNode[] };
        if (f.fn.type !== "SymbolNode") throw new Error("function not allowed");
        const name = (f.fn as unknown as { name: string }).name;
        const args = f.args.map(walk);
        if ((name === "min" || name === "max") && args.length >= 1) return Math[name](...args);
        if (name === "sqrt" && args.length === 1) {
          if (args[0]! < 0) throw new Error("square root of a negative number");
          return Math.sqrt(args[0]!);
        }
        if (name === "round" && (args.length === 1 || args.length === 2)) {
          const digits = args[1] ?? 0;
          if (!Number.isInteger(digits) || digits < 0 || digits > 6)
            throw new Error("round digits must be 0-6");
          return roundTo(args[0]!, digits);
        }
        throw new Error(`function not allowed: ${name}`);
      }
      default:
        throw new Error(`expression part not allowed: ${n.type}`);
    }
  };
  const value = walk(parse(expr));
  if (!Number.isFinite(value)) throw new Error("result is not a finite number");
  return value;
}

/** Runs a question's calc steps in order; each step's name becomes usable by later steps. */
export function evaluateCalc(calc: Calc): number {
  const scope: Record<string, number> = { ...calc.inputs };
  for (const step of calc.steps) {
    if (Object.hasOwn(scope, step.name)) throw new Error(`step name reused: ${step.name}`);
    scope[step.name] = evaluateExpr(step.expr, scope);
  }
  const answer = Object.hasOwn(scope, calc.answer) ? scope[calc.answer] : undefined;
  if (answer === undefined || Object.hasOwn(calc.inputs, calc.answer))
    throw new Error(`answer step missing: ${calc.answer}`);
  return answer;
}

/**
 * G1 sometimes puts the result itself ("15000", "₹ 30,00,000") in calc.answer instead of a step name. Points
 * the answer to the step whose value is that number, else to the last step (the code check then compares
 * that value with the keyed option). Returns the same calc when the answer already names a step or the steps
 * do not evaluate.
 */
export function repairAnswer(calc: Calc): Calc {
  if (calc.steps.some((s) => s.name === calc.answer)) return calc;
  const scope: Record<string, number> = { ...calc.inputs };
  try {
    for (const step of calc.steps) {
      if (Object.hasOwn(scope, step.name)) return calc;
      scope[step.name] = evaluateExpr(step.expr, scope);
    }
  } catch {
    return calc;
  }
  const n = extractNumbers(calc.answer)[0];
  const match =
    n === undefined
      ? undefined
      : calc.steps.findLast((s) => Math.abs(scope[s.name]! - n) <= calc.tolerance);
  return { ...calc, answer: (match ?? calc.steps.at(-1)!).name };
}

/** Numbers shown in an option: Indian digit grouping, ₹, %, decimals, "-" or (brackets) for negatives, Nil = 0. */
export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(\()?\s*(-)?(\d[\d,]*(?:\.\d+)?)\s*(\))?/g)) {
    const v = Number(m[3]!.replaceAll(",", ""));
    if (Number.isNaN(v)) continue;
    out.push((m[1] && m[4]) || m[2] ? -v : v);
  }
  if (!out.length && /\b(nil|zero)\b/i.test(text)) out.push(0);
  return out;
}

export function checkCalc(calc: Calc, options: readonly string[], correctIndex: number) {
  let value: number;
  try {
    value = evaluateCalc(calc);
  } catch (e) {
    return { ok: false, value: null, reason: `calc error: ${(e as Error).message}` };
  }
  const shows = (opt: string) =>
    extractNumbers(opt).some((n) => Math.abs(n - value) <= calc.tolerance);
  if (!shows(options[correctIndex] ?? ""))
    return { ok: false, value, reason: `keyed option does not show ${value}` };
  const other = options.findIndex((o, i) => i !== correctIndex && shows(o));
  if (other >= 0)
    return { ok: false, value, reason: `option ${"ABCD"[other]} also shows ${value}` };
  return { ok: true, value, reason: null };
}

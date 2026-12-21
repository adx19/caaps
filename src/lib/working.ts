import { Calc } from "./schema/question.ts";

/** The calc of a calculation question as it leaves the database (gen_meta.calc), checked where it enters; a bad one shows no table. */
export const Working = Calc.nullish().catch(null);

/**
 * Arithmetic on named values, the same as the pipeline's calc check (pipeline/lib/calc.ts) but without
 * mathjs, so it can run in the browser: + - * / unary minus, brackets, min, max, round(x, 0-6), sqrt.
 */
export function evaluate(expr: string, scope: Readonly<Record<string, number>>): number {
  const tokens =
    expr.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?|[a-z_][a-z0-9_]*|\S/gi) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const take = (t?: string) => {
    const got = tokens[i++];
    if (got === undefined || (t !== undefined && got !== t))
      throw new Error(`expected ${t ?? "more"}`);
    return got;
  };
  const sum = (): number => {
    let v = product();
    while (peek() === "+" || peek() === "-") v = take() === "+" ? v + product() : v - product();
    return v;
  };
  const product = (): number => {
    let v = unary();
    while (peek() === "*" || peek() === "/") {
      const op = take();
      const r = unary();
      if (op === "/" && r === 0) throw new Error("division by zero");
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const unary = (): number => {
    const sign = peek();
    if (sign === "-" || sign === "+") {
      take();
      return sign === "-" ? -unary() : unary();
    }
    return primary();
  };
  const primary = (): number => {
    const t = take();
    if (t === "(") {
      const v = sum();
      take(")");
      return v;
    }
    if (/^[\d.]/.test(t)) return Number(t);
    if (!/^[a-z_]/i.test(t)) throw new Error(`unexpected ${t}`);
    if (peek() !== "(") {
      const v = Object.hasOwn(scope, t) ? scope[t] : undefined;
      if (v === undefined) throw new Error(`unknown name: ${t}`);
      return v;
    }
    take("(");
    const args = [sum()];
    while (peek() === ",") {
      take();
      args.push(sum());
    }
    take(")");
    if ((t === "min" || t === "max") && args.length) return Math[t](...args);
    if (t === "sqrt" && args.length === 1) {
      if (args[0]! < 0) throw new Error("square root of a negative number");
      return Math.sqrt(args[0]!);
    }
    if (t === "round" && args.length <= 2) {
      const digits = args[1] ?? 0;
      if (!Number.isInteger(digits) || digits < 0 || digits > 6)
        throw new Error("round digits must be 0-6");
      const f = 10 ** digits;
      return Math.round((args[0]! + Math.sign(args[0]!) * Number.EPSILON) * f) / f;
    }
    throw new Error(`function not allowed: ${t}`);
  };
  const v = sum();
  if (i !== tokens.length) throw new Error(`unexpected ${tokens[i]}`);
  if (!Number.isFinite(v)) throw new Error("result is not a finite number");
  return v;
}

/** A step or input name for reading: taxable_income -> Taxable income. */
export const label = (name: string) => {
  const s = name.replaceAll("_", " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const number = (v: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(v);
const withUnit = (v: number, unit: Calc["unit"]) =>
  unit === "INR"
    ? `₹ ${number(v)}`
    : unit === "percent"
      ? `${number(v)}%`
      : unit === "units" || unit === "days" || unit === "years"
        ? `${number(v)} ${unit}`
        : number(v);

export type WorkingRow = { label: string; working: string | null; value: string; answer: boolean };

/**
 * The step-by-step working table: the given figures, then each step with its formula in words and its value;
 * the answer step carries the unit. null when the steps do not evaluate (the table is then left out).
 */
export function workingRows(calc: Calc): WorkingRow[] | null {
  const scope: Record<string, number> = { ...calc.inputs };
  const rows: WorkingRow[] = Object.entries(calc.inputs).map(([name, v]) => ({
    label: label(name),
    working: null,
    value: number(v),
    answer: false,
  }));
  try {
    for (const step of calc.steps) {
      const v = evaluate(step.expr, scope);
      scope[step.name] = v;
      const answer = step.name === calc.answer;
      rows.push({
        label: label(step.name),
        working: step.expr
          .replace(/(?<![\d.])\b[a-z_][a-z0-9_]*/gi, label)
          .replaceAll("*", "×")
          .replaceAll("/", "÷"),
        value: answer ? withUnit(v, calc.unit) : number(v),
        answer,
      });
    }
  } catch {
    return null;
  }
  return rows;
}

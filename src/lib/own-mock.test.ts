import { describe, expect, test } from "vite-plus/test";
import { rng } from "../../pipeline/lib/rng.ts";
import { buildOwnMock, type DPoolRow, type PoolRow } from "./own-mock.ts";
import type { Blueprint } from "./schema/index.ts";

const blueprint: Blueprint = {
  paper: "P2",
  attempt: "JAN-2027",
  version: 1,
  total_questions: 23,
  total_marks: 30,
  minutes: 23,
  marks_mix: { one: 16, two: 7 },
  cases: { min: 1, max: 1 },
  case_size: { min: 3, max: 4 },
  topic_weights: [
    { topic_code: "P2.C01", weight: 0.5 },
    { topic_code: "P2.C02", weight: 0.5 },
  ],
  difficulty_mix: { easy: 0.25, medium: 0.5, hard: 0.25 },
  calc_share: 0,
};
const DIFFS = ["easy", "medium", "medium", "hard"] as const;

/** `copies` full sets of questions: per set one 3-question case and 13 one-mark + 7 two-mark standalone. */
function pool(copies: number, seen: (copy: number) => boolean): PoolRow[] {
  const rows: PoolRow[] = [];
  for (let c = 0; c < copies; c++) {
    const q = (i: number, marks: 1 | 2, case_id: string | null): PoolRow => ({
      id: `q${c}-${i}`,
      case_id,
      topic_code: `P2.C0${(i % 2) + 1}.1`,
      marks,
      difficulty: DIFFS[i % 4]!,
      section: null,
      seen: seen(c),
    });
    for (let i = 0; i < 3; i++) rows.push({ ...q(i, 1, `case${c}`), topic_code: "P2.C01" });
    for (let i = 3; i < 16; i++) rows.push(q(i, 1, null));
    for (let i = 16; i < 23; i++) rows.push(q(i, 2, null));
  }
  return rows;
}

describe("buildOwnMock", () => {
  test("builds 23 questions, 16 x 1 + 7 x 2, with the whole case", () => {
    const p = pool(1, () => false);
    const r = buildOwnMock({
      paper: "P2",
      blueprint,
      pool: p,
      dpool: [],
      full: false,
      rng: rng(1),
    });
    if (!r.ok) throw new Error(r.gap);
    const chosen = p.filter((q) => r.questions.includes(q.id));
    expect(r.questions).toHaveLength(23);
    expect(chosen.filter((q) => q.marks === 1)).toHaveLength(16);
    expect(chosen.filter((q) => q.case_id === "case0")).toHaveLength(3);
  });

  test("prefers questions the student has not seen", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const p = pool(2, (c) => c === 0);
      const r = buildOwnMock({
        paper: "P2",
        blueprint,
        pool: p,
        dpool: [],
        full: false,
        rng: rng(seed),
      });
      if (!r.ok) throw new Error(r.gap);
      expect(r.questions.every((id) => id.startsWith("q1-"))).toBe(true);
    }
  });

  test("uses seen questions when the unseen ones are too few", () => {
    const p = pool(1, () => true);
    const r = buildOwnMock({
      paper: "P2",
      blueprint,
      pool: p,
      dpool: [],
      full: false,
      rng: rng(3),
    });
    expect(r.ok).toBe(true);
  });

  test("says so when the pool cannot make a mock", () => {
    const p = pool(1, () => false).filter((q) => q.marks === 1);
    const r = buildOwnMock({
      paper: "P2",
      blueprint,
      pool: p,
      dpool: [],
      full: false,
      rng: rng(3),
    });
    expect(r.ok).toBe(false);
  });

  test("a full paper adds Part II, unseen items first", () => {
    const dpool: DPoolRow[] = Array.from({ length: 24 }, (_, i) => ({
      id: `d${i}`,
      topic_code: `P2.C0${(i % 2) + 1}`,
      marks: 7,
      section: null,
      seen: i < 12,
    }));
    const r = buildOwnMock({
      paper: "P2",
      blueprint,
      pool: pool(1, () => false),
      dpool,
      full: true,
      rng: rng(5),
    });
    if (!r.ok) throw new Error(r.gap);
    expect(r.dquestions).toHaveLength(12);
    expect(r.dquestions.every((d) => Number(d.id.slice(1)) >= 12)).toBe(true);
    expect(r.dquestions[0]).toEqual({ id: expect.any(String), question_no: 1, label: "(a)" });
  });

  test("a full paper without enough Part II items is refused", () => {
    const r = buildOwnMock({
      paper: "P2",
      blueprint,
      pool: pool(1, () => false),
      dpool: [],
      full: true,
      rng: rng(5),
    });
    expect(r.ok).toBe(false);
  });
});

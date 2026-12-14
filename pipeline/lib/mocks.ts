import type { Blueprint, SectionName } from "../../src/lib/schema/index.ts";
import { shuffle } from "./rng.ts";

export type PoolQ = {
  id: string;
  /** Chapter code, e.g. P2.C03. */
  topic: string;
  marks: 1 | 2;
  difficulty: "easy" | "medium" | "hard";
  section?: SectionName;
};
/** A whole case (all its questions go together) or one standalone question. */
export type PoolUnit = { id: string; is_case: boolean; questions: PoolQ[] };
export type MockPick = {
  items: { question_id: string; case_id: string | null }[];
  /** Topic tolerance the mock was built with: 1 normally, 2 when the pool is too thin for 1. */
  tolerance: 1 | 2;
};

const DIFFS = ["easy", "medium", "hard"] as const;

/** How many questions of a chapter a named mock may hold: [min, max], target +/- `tol`. */
export function topicRange(b: Blueprint, topic: string, tol = 1): [number, number] {
  const t = b.topic_weights.find((x) => x.topic_code === topic);
  const target = (t?.weight ?? 0) * 23;
  return [
    t?.min_q ?? Math.max(0, Math.ceil(target - tol - 1e-9)),
    t?.max_q ?? Math.floor(target + tol + 1e-9),
  ];
}

/** Every rule a named mock must meet; empty list = valid. */
export function validateMock(qs: readonly PoolQ[], b: Blueprint, tol = 1): string[] {
  const v: string[] = [];
  if (qs.length !== 23) v.push(`${qs.length} questions, need 23`);
  const ones = qs.filter((q) => q.marks === 1).length;
  if (ones !== 16 || qs.length - ones !== 7)
    v.push(`marks mix ${ones}x1 + ${qs.length - ones}x2, need 16x1 + 7x2`);
  for (const s of b.sections ?? []) {
    const inS = qs.filter((q) => q.section === s.name);
    const marks = inS.reduce((a, q) => a + q.marks, 0);
    if (inS.length !== s.questions || marks !== s.marks)
      v.push(
        `section ${s.name}: ${inS.length} Qs / ${marks} marks, need ${s.questions} / ${s.marks}`,
      );
  }
  const topics = new Set([...b.topic_weights.map((t) => t.topic_code), ...qs.map((q) => q.topic)]);
  for (const t of topics) {
    const n = qs.filter((q) => q.topic === t).length;
    const [lo, hi] = topicRange(b, t, tol);
    if (n < lo || n > hi) v.push(`topic ${t}: ${n} Qs, need ${lo}-${hi}`);
  }
  for (const d of DIFFS) {
    const n = qs.filter((q) => q.difficulty === d).length;
    if (Math.abs(n - b.difficulty_mix[d] * 23) > 2)
      v.push(`difficulty ${d}: ${n} Qs, need ${(b.difficulty_mix[d] * 23).toFixed(1)} +/- 2`);
  }
  return v;
}

/** Question count needed per (section, marks) cell. */
function cells(b: Blueprint): Map<string, number> {
  const m = new Map<string, number>();
  if (!b.sections) {
    m.set("-|1", 16);
    m.set("-|2", 7);
  } else {
    for (const s of b.sections) {
      m.set(`${s.name}|1`, 2 * s.questions - s.marks);
      m.set(`${s.name}|2`, s.marks - s.questions);
    }
  }
  return m;
}
const cellOf = (q: PoolQ, b: Blueprint) => `${b.sections ? q.section : "-"}|${q.marks}`;

function tryOne(
  units: readonly PoolUnit[],
  b: Blueprint,
  r: () => number,
  tol: number,
): { pick?: PoolUnit[]; problems: string[] } {
  const cases = shuffle(
    units.filter((u) => u.is_case),
    r,
  );
  const singles = units.filter((u) => !u.is_case);
  const k = Math.min(cases.length, b.cases.min + Math.floor(r() * (b.cases.max - b.cases.min + 1)));
  if (k < b.cases.min)
    return { problems: [`only ${cases.length} cases available, need ${b.cases.min}`] };

  const need = cells(b);
  const chosen: PoolUnit[] = [];
  for (const c of cases) {
    if (chosen.length === k) break;
    const fits =
      c.questions.every((q) => (need.get(cellOf(q, b)) ?? 0) > 0) &&
      [...need.keys()].every(
        (key) => c.questions.filter((q) => cellOf(q, b) === key).length <= need.get(key)!,
      );
    if (!fits) continue;
    for (const q of c.questions) need.set(cellOf(q, b), need.get(cellOf(q, b))! - 1);
    chosen.push(c);
  }
  if (chosen.length < k)
    return { problems: [`no ${k} cases fit the marks/section counts together`] };

  const topicN = new Map<string, number>();
  const diffN = new Map<string, number>();
  const add = (q: PoolQ) => {
    topicN.set(q.topic, (topicN.get(q.topic) ?? 0) + 1);
    diffN.set(q.difficulty, (diffN.get(q.difficulty) ?? 0) + 1);
  };
  chosen.flatMap((c) => c.questions).forEach(add);

  const taken = new Set<string>();
  for (const key of shuffle([...need.keys()], r)) {
    for (let i = 0; i < need.get(key)!; i++) {
      let best: PoolUnit | undefined;
      let bestScore = -Infinity;
      for (const s of singles) {
        const q = s.questions[0]!;
        if (taken.has(s.id) || cellOf(q, b) !== key) continue;
        const [, hi] = topicRange(b, q.topic, tol);
        const tw = b.topic_weights.find((t) => t.topic_code === q.topic)?.weight ?? 0;
        const topicGap = tw * 23 - (topicN.get(q.topic) ?? 0);
        const diffGap = b.difficulty_mix[q.difficulty] * 23 - (diffN.get(q.difficulty) ?? 0);
        const score =
          ((topicN.get(q.topic) ?? 0) >= hi ? -50 : topicGap) + 0.5 * diffGap + r() * 0.8;
        if (score > bestScore) {
          bestScore = score;
          best = s;
        }
      }
      if (!best)
        return {
          problems: [
            `not enough standalone questions for ${key.replace("-|", "")}-mark${key.startsWith("-") ? "" : " in " + key.split("|")[0]}`,
          ],
        };
      taken.add(best.id);
      chosen.push(best);
      add(best.questions[0]!);
    }
  }
  const problems = validateMock(
    chosen.flatMap((u) => u.questions),
    b,
    tol,
  );
  return problems.length ? { problems } : { pick: chosen, problems };
}

/**
 * Builds up to `count` named mocks from whole cases and standalone questions, never reusing a question.
 * Each mock is tried with topic tolerance +/-1 first, then +/-2 if the pool is too thin.
 * Stops at the first mock it cannot build and reports the most common reasons as gaps.
 */
export function assembleMocks(input: {
  units: readonly PoolUnit[];
  blueprint: Blueprint;
  count: number;
  rng: () => number;
  tries?: number;
}): { mocks: MockPick[]; gaps: string[] } {
  const mocks: MockPick[] = [];
  let available = [...input.units];
  for (let m = 0; m < input.count; m++) {
    let tally = new Map<string, number>();
    let pick: PoolUnit[] | undefined;
    let tolerance: 1 | 2 = 1;
    for (const tol of [1, 2] as const) {
      tally = new Map();
      tolerance = tol;
      for (let t = 0; t < (input.tries ?? 300) && !pick; t++) {
        const res = tryOne(available, input.blueprint, input.rng, tol);
        pick = res.pick;
        for (const p of res.problems) tally.set(p, (tally.get(p) ?? 0) + 1);
      }
      if (pick) break;
    }
    if (!pick) {
      const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
      return {
        mocks,
        gaps: [
          `mock ${m + 1} of ${input.count} could not be built; most common problems:`,
          ...top.map(([p, n]) => `- ${p} (${n} tries)`),
        ],
      };
    }
    const used = new Set(pick.map((u) => u.id));
    available = available.filter((u) => !used.has(u.id));
    const ordered = [...pick.filter((u) => u.is_case), ...pick.filter((u) => !u.is_case)];
    mocks.push({
      items: ordered.flatMap((u) =>
        u.questions.map((q) => ({ question_id: q.id, case_id: u.is_case ? u.id : null })),
      ),
      tolerance,
    });
  }
  return { mocks, gaps: [] };
}

import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { Blueprint, type TagFile, type TagRow } from "../../src/lib/schema/index.ts";
import { buildBlueprint } from "./blueprint.ts";
import { assembleMocks, type PoolUnit, validateMock } from "./mocks.ts";
import { rng } from "./rng.ts";

const row = (o: Partial<TagRow>): TagRow => ({
  q_no: 1,
  marks: 2,
  section: null,
  case_id: null,
  case_size: null,
  topic_code: "P2.C01",
  kind: "concept",
  difficulty: "medium",
  skill: "x",
  ...o,
});
const file = (rows: TagRow[], is_mtp = false, paper: "P2" | "P3" = "P2"): TagFile => ({
  paper,
  attempt: is_mtp ? "JAN-2027" : "SEP-2026",
  source: is_mtp ? "MTP.pdf" : "past.pdf",
  is_mtp,
  prompt_version: "tag-v1",
  model: "m",
  rows,
});

describe("buildBlueprint", () => {
  it("weights chapters by question count, ignores UNMAPPED, sums to 1", () => {
    const tags = [
      file([
        row({ topic_code: "P2.C01.1" }),
        row({ topic_code: "P2.C01.2" }),
        row({ topic_code: "P2.C02", kind: "calculation", difficulty: "hard" }),
        row({ topic_code: "UNMAPPED" }),
      ]),
    ];
    const b = buildBlueprint({ paper: "P2", attempt: "JAN-2027", version: 1, tags });
    expect(Blueprint.safeParse(b).success).toBe(true);
    const w = Object.fromEntries(b.topic_weights.map((t) => [t.topic_code, t.weight]));
    expect(w["P2.C01"]).toBeCloseTo(2 / 3, 3);
    expect(w["P2.C02"]).toBeCloseTo(1 / 3, 3);
    // style shares count every tagged row, UNMAPPED included (only topic weights skip it)
    expect(b.calc_share).toBeCloseTo(1 / 4, 3);
    expect(b.difficulty_mix.hard).toBeCloseTo(1 / 4, 3);
  });

  it("takes cases and P3 sections from the MTP and fits sections to 23 Qs / 30 marks", () => {
    const mtpRows = [
      ...Array.from({ length: 4 }, (_, i) =>
        row({
          q_no: i + 1,
          marks: 1,
          section: "IT",
          case_id: "C1",
          case_size: 4,
          topic_code: "P3.C01",
        }),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        row({ q_no: i + 5, marks: i < 6 ? 1 : 2, section: "IT", topic_code: "P3.C02" }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        row({ q_no: i + 15, marks: i < 6 ? 1 : 2, section: "GST", topic_code: "P3.C10" }),
      ),
    ];
    const past = file(
      [row({ section: "IT", topic_code: "P3.C01", case_id: "C1", case_size: 6 })],
      false,
      "P3",
    );
    const b = buildBlueprint({
      paper: "P3",
      attempt: "JAN-2027",
      version: 1,
      tags: [past, file(mtpRows, true, "P3")],
    });
    expect(Blueprint.safeParse(b).success).toBe(true);
    expect(b.cases).toEqual({ min: 1, max: 1 });
    expect(b.case_size).toEqual({ min: 4, max: 4 });
    expect(b.sections).toEqual([
      { name: "IT", questions: 14, marks: 18 },
      { name: "GST", questions: 9, marks: 12 },
    ]);
  });

  it("takes the shape from the attempt's pattern when only old-pattern tags exist; topics still count them", () => {
    const old: TagFile = {
      ...file(
        [
          row({ section: "IT", topic_code: "P3.C01", case_id: "C1", case_size: 5 }),
          row({ section: "IT", topic_code: "P3.C01", case_id: "C1", case_size: 5 }),
          row({ section: "GST", topic_code: "P3.C10" }),
        ],
        true,
        "P3",
      ),
      attempt: "MAY-2025",
      source: "model-test-papers-2025",
    };
    const pattern = {
      cases: { min: 1, max: 2 },
      case_size: { min: 3, max: 6 },
      sections: [
        { name: "IT" as const, questions: 12, marks: 15 },
        { name: "GST" as const, questions: 11, marks: 15 },
      ],
    };
    const b = buildBlueprint({
      paper: "P3",
      attempt: "JAN-2027",
      version: 1,
      tags: [old],
      pattern,
    });
    expect(Blueprint.safeParse(b).success).toBe(true);
    expect(b.marks_mix).toEqual({ one: 16, two: 7 });
    expect(b.cases).toEqual(pattern.cases);
    expect(b.case_size).toEqual(pattern.case_size);
    expect(b.sections).toEqual(pattern.sections);
    expect(b.topic_weights.map((t) => t.topic_code)).toEqual(["P3.C01", "P3.C10"]);
  });

  it("keeps section totals exact for any MTP split", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 30 }), (it, gst) => {
        const rows = [
          ...Array.from({ length: it }, () => row({ section: "IT", topic_code: "P3.C01" })),
          ...Array.from({ length: gst }, () =>
            row({ section: "GST", topic_code: "P3.C10", marks: 1 }),
          ),
        ];
        const b = buildBlueprint({
          paper: "P3",
          attempt: "JAN-2027",
          version: 1,
          tags: [file(rows, true, "P3")],
        });
        expect(Blueprint.safeParse(b).success).toBe(true);
      }),
    );
  });
});

// ---------- mock assembler ----------

const bp = (over: Partial<Blueprint> = {}): Blueprint =>
  Blueprint.parse({
    paper: "P2",
    attempt: "JAN-2027",
    version: 1,
    total_questions: 23,
    total_marks: 30,
    minutes: 54,
    marks_mix: { one: 16, two: 7 },
    cases: { min: 1, max: 2 },
    case_size: { min: 3, max: 5 },
    topic_weights: [
      { topic_code: "P2.C01", weight: 0.4 },
      { topic_code: "P2.C02", weight: 0.3 },
      { topic_code: "P2.C03", weight: 0.3 },
    ],
    difficulty_mix: { easy: 0.3, medium: 0.5, hard: 0.2 },
    calc_share: 0,
    ...over,
  });

const topics = ["P2.C01", "P2.C02", "P2.C03"];
const diffs = ["easy", "medium", "medium", "hard", "easy"] as const;

/** A pool built from a seed: singles spread over topics, difficulties and marks, plus cases. */
function pool(seed: number, singles: number, cases: number): PoolUnit[] {
  const r = rng(seed);
  const units: PoolUnit[] = [];
  for (let i = 0; i < singles; i++) {
    units.push({
      id: `S${i}`,
      is_case: false,
      questions: [
        {
          id: `S${i}`,
          topic: topics[Math.floor(r() * 3)]!,
          marks: r() < 0.68 ? 1 : 2,
          difficulty: diffs[Math.floor(r() * diffs.length)]!,
        },
      ],
    });
  }
  for (let c = 0; c < cases; c++) {
    const size = 3 + Math.floor(r() * 3);
    units.push({
      id: `C${c}`,
      is_case: true,
      questions: Array.from({ length: size }, (_, j) => ({
        id: `C${c}Q${j}`,
        topic: topics[c % 3]!,
        marks: j === 0 ? 2 : 1,
        difficulty: diffs[(c + j) % diffs.length]!,
      })),
    });
  }
  return units;
}

describe("assembleMocks", () => {
  it("builds 3 mocks from a rich pool", () => {
    const { mocks } = assembleMocks({
      units: pool(7, 200, 8),
      blueprint: bp(),
      count: 3,
      rng: rng(1),
    });
    expect(mocks).toHaveLength(3);
    expect(mocks.map((m) => m.tolerance)).toEqual([1, 1, 1]);
  });

  /** The rich pool with chapter C03 cut down to its first `keep` standalone questions. */
  const thinC03 = (keep: number) => {
    let left = keep;
    return pool(7, 200, 8).filter(
      (u) => u.questions[0]!.topic !== "P2.C03" || (!u.is_case && left-- > 0),
    );
  };

  it("falls back to topic tolerance +/-2 only when +/-1 cannot build the mock", () => {
    // C03 target is 6.9 Qs: +/-1 needs 6, +/-2 needs 5.
    const { mocks } = assembleMocks({
      units: thinC03(5),
      blueprint: bp(),
      count: 1,
      rng: rng(1),
    });
    expect(mocks).toHaveLength(1);
    expect(mocks[0]!.tolerance).toBe(2);
  });

  it("never loosens past +/-2", () => {
    const { mocks, gaps } = assembleMocks({
      units: thinC03(4),
      blueprint: bp(),
      count: 1,
      rng: rng(1),
    });
    expect(mocks).toHaveLength(0);
    expect(gaps.join("\n")).toMatch(/topic P2\.C03: 4 Qs, need 5-/);
  });

  it("reports a gap when the pool is too small", () => {
    const { mocks, gaps } = assembleMocks({
      units: pool(3, 10, 0),
      blueprint: bp(),
      count: 1,
      rng: rng(1),
    });
    expect(mocks).toHaveLength(0);
    expect(gaps.length).toBeGreaterThan(0);
  });

  it("always yields 23 Qs = 16x1 + 7x2 = 30 marks, whole cases, no shared questions", () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: 40, max: 220 }),
        fc.integer({ min: 0, max: 8 }),
        fc.integer({ min: 1, max: 5 }),
        (seed, singles, cases, count) => {
          const units = pool(seed, singles, cases);
          const blueprint = bp();
          const { mocks } = assembleMocks({ units, blueprint, count, rng: rng(seed) });
          const byId = new Map(
            units.flatMap((u) => u.questions.map((q) => [q.id, { q, u }] as const)),
          );
          const used = new Set<string>();
          for (const m of mocks) {
            expect(m.items).toHaveLength(23);
            const qs = m.items.map((i) => byId.get(i.question_id)!.q);
            expect(qs.filter((q) => q.marks === 1)).toHaveLength(16);
            expect(qs.filter((q) => q.marks === 2)).toHaveLength(7);
            expect(qs.reduce((s, q) => s + q.marks, 0)).toBe(30);
            expect(m.tolerance).toBeLessThanOrEqual(2);
            expect(validateMock(qs, blueprint, m.tolerance)).toEqual([]);
            for (const i of m.items) {
              expect(used.has(i.question_id)).toBe(false);
              used.add(i.question_id);
            }
            for (const caseId of new Set(m.items.map((i) => i.case_id).filter(Boolean))) {
              const unit = units.find((u) => u.id === caseId)!;
              expect(unit.questions.every((q) => m.items.some((i) => i.question_id === q.id))).toBe(
                true,
              );
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("keeps P3 section counts exact", () => {
    const blueprint = bp({
      paper: "P3",
      topic_weights: [
        { topic_code: "P3.C01", weight: 0.6 },
        { topic_code: "P3.C10", weight: 0.4 },
      ],
      sections: [
        { name: "IT", questions: 14, marks: 18 },
        { name: "GST", questions: 9, marks: 12 },
      ],
      cases: { min: 0, max: 1 },
    });
    const r = rng(5);
    const units: PoolUnit[] = Array.from({ length: 160 }, (_, i) => {
      const it = i % 5 < 3;
      return {
        id: `S${i}`,
        is_case: false,
        questions: [
          {
            id: `S${i}`,
            topic: it ? "P3.C01" : "P3.C10",
            section: it ? ("IT" as const) : ("GST" as const),
            marks: r() < 0.7 ? (1 as const) : (2 as const),
            difficulty: diffs[i % diffs.length]!,
          },
        ],
      };
    });
    const { mocks } = assembleMocks({ units, blueprint, count: 2, rng: rng(2) });
    expect(mocks.length).toBe(2);
    for (const m of mocks) {
      const qs = m.items.map((i) => units.find((u) => u.id === i.question_id)!.questions[0]!);
      expect(qs.filter((q) => q.section === "IT")).toHaveLength(14);
      expect(qs.filter((q) => q.section === "IT").reduce((s, q) => s + q.marks, 0)).toBe(18);
    }
  });
});

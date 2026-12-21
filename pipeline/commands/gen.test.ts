import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import {
  Batch,
  type Blueprint,
  type CheckFile,
  ConceptList,
  type Taxonomy,
} from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { topicRange } from "../lib/mocks.ts";
import { rng } from "../lib/rng.ts";
import { contentPaths } from "../store.ts";
import type { Ctx } from "./context.ts";
import { groupCalls, planSlots, slots, usedConceptIds } from "./gen.ts";

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe("groupCalls (G1 batching)", () => {
  it("puts up to 2 case sets or up to 10 standalone questions in one call", () => {
    const cases = [range(0, 4), range(4, 3), range(7, 5)];
    const groups = groupCalls(() => undefined, range(12, 23), cases);
    expect(groups.map((g) => [g.cases.length, g.standalone.length])).toEqual([
      [2, 0],
      [1, 0],
      [0, 10],
      [0, 10],
      [0, 3],
    ]);
  });

  it("covers every slot once and never mixes sections in a call", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("IT", "GST"), { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 4 }),
        (sections, nCases) => {
          // the first nCases * 3 slots form cases of 3 (one section each), the rest are standalone
          const nc = Math.min(nCases, Math.floor(sections.length / 3));
          const cases = range(0, nc).map((c) => range(c * 3, 3));
          const sectionOf = (i: number) => sections[nc ? Math.floor(i / 3) * 3 : i];
          const singles = range(nc * 3, sections.length - nc * 3);
          const groups = groupCalls(
            (i) => (i < nc * 3 ? sectionOf(i) : sections[i]),
            singles,
            cases,
          );
          const seen = groups
            .flatMap((g) => [...g.cases.flat(), ...g.standalone])
            .sort((a, b) => a - b);
          expect(seen).toEqual(range(0, sections.length));
          for (const g of groups) {
            expect(g.cases.length <= 2 && g.standalone.length <= 10).toBe(true);
            expect(g.cases.length > 0 && g.standalone.length > 0).toBe(false);
            const secs = new Set(
              [...g.cases.flat(), ...g.standalone].map((i) =>
                i < nc * 3 ? sectionOf(i) : sections[i],
              ),
            );
            expect(secs.size).toBe(1);
          }
        },
      ),
    );
  });
});

describe("planSlots", () => {
  const concept = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    statement: `The rule that concept ${id} states.`,
    type: "provision" as const,
    figures: [],
    source: "rtp" as const,
    certainty: "sure" as const,
    ...over,
  });
  const concepts = [
    {
      paper: "P2",
      chapter: "P2.C01",
      attempt: "JAN-2027",
      prompt_version: "concepts-v2",
      model: "m",
      topics: [
        {
          topic_code: "P2.C01",
          concepts: [
            ...Array.from({ length: 20 }, (_, i) => concept(`S${i}`)),
            concept("M1", { source: "memory" }),
            concept("M2", { source: "memory" }),
            concept("X1", { examinable_detail: true }),
          ],
          common_mistakes: ["mixing up the limits"],
        },
      ],
    },
  ].map((c) => ConceptList.parse(c));
  const taxonomy = {
    paper: "P2",
    edition: "July, 2024",
    topics: [{ code: "P2.C01", name: "Chapter", level: "chapter" }],
  } as Taxonomy;
  const blueprint = (easy: number) =>
    ({
      topic_weights: [{ topic_code: "P2.C01", weight: 1 }],
      difficulty_mix: { easy, medium: (1 - easy) / 2, hard: (1 - easy) / 2 },
      calc_share: 0,
      case_size: { min: 3, max: 5 },
    }) as unknown as Blueprint;
  const plan = (seed: number, easy = 1) =>
    planSlots({
      blueprint: blueprint(easy),
      taxonomy,
      concepts,
      used: new Set(),
      standalone: 10,
      cases: 1,
      r: rng(seed),
    });

  it("never uses a concept whose only source is memory", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        expect(plan(seed).slots.map((s) => s.concept_id)).not.toContain("M1");
        expect(plan(seed).slots.map((s) => s.concept_id)).not.toContain("M2");
      }),
    );
  });

  it("makes every 2-mark slot medium or hard, even when the mix is all easy", () => {
    fc.assert(
      fc.property(fc.integer(), fc.constantFrom(0, 0.5, 1), (seed, easy) => {
        for (const s of plan(seed, easy).slots)
          if (s.marks === 2) expect(s.difficulty).not.toBe("easy");
      }),
    );
  });

  const twos = (p: { slots: { marks: number }[] }) => p.slots.filter((s) => s.marks === 2).length;
  const planFor = (seed: number, standalone: number, pool?: { one: number; two: number }) =>
    planSlots({
      blueprint: blueprint(0.4),
      taxonomy,
      concepts,
      used: new Set(),
      standalone,
      cases: 0,
      r: rng(seed),
      ...(pool ? { pool } : {}),
    });

  it("plans exactly the mock ratio, 7 two-mark slots per 23, for an empty pool", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        expect(twos(planFor(seed, 21))).toBe(7);
        expect(twos(planFor(seed, 10))).toBe(4);
      }),
    );
  });

  it("tops up two-mark slots when the pool is short of them for its next mock", () => {
    // Pool 20x1 + 5x2; after 12 more the pool should hold ceil(7 * 37 / 23) = 12 two-mark.
    expect(twos(planFor(1, 12, { one: 20, two: 5 }))).toBe(7);
  });

  it("tops up one-mark slots when the pool already has enough two-mark", () => {
    expect(twos(planFor(1, 10, { one: 2, two: 30 }))).toBe(0);
  });

  it("leaves the pool plus the batch at least 7 two-mark per 23 whenever the batch can reach it", () => {
    fc.assert(
      fc.property(
        fc.integer(),
        fc.integer({ min: 0, max: 60 }),
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 1, max: 21 }),
        (seed, one, two, n) => {
          const t = twos(planFor(seed, n, { one, two }));
          const after = one + two + n;
          const want = Math.ceil((7 * after) / 23);
          expect(two + t).toBe(Math.min(Math.max(want, two), two + n));
        },
      ),
    );
  });

  it("tells G1 which concepts make a rule, form or circular number examinable", () => {
    const slots = Array.from({ length: 40 }, (_, seed) => plan(seed).slots).flat();
    expect(slots.find((s) => s.concept_id === "X1")?.examinable_detail).toBe(true);
    expect(slots.find((s) => s.concept_id === "S0")?.examinable_detail).toBe(false);
  });
});

const mk = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  statement: `The rule that concept ${id} states.`,
  type: "provision" as const,
  figures: [],
  source: "rtp" as const,
  certainty: "sure" as const,
  ...over,
});
const chapterList = (ch: string, concepts: ReturnType<typeof mk>[]) =>
  ConceptList.parse({
    paper: "P2",
    chapter: ch,
    attempt: "JAN-2027",
    prompt_version: "concepts-v2",
    model: "m",
    topics: [{ topic_code: ch, concepts, common_mistakes: ["a mistake"] }],
  });
const tax2 = {
  paper: "P2",
  edition: "July, 2024",
  topics: [
    { code: "P2.C01", name: "One", level: "chapter" },
    { code: "P2.C02", name: "Two", level: "chapter" },
  ],
} as Taxonomy;
const bp = (w1: number, w2: number, size: number) =>
  ({
    topic_weights: [
      { topic_code: "P2.C01", weight: w1 },
      { topic_code: "P2.C02", weight: w2 },
    ],
    difficulty_mix: { easy: 0.4, medium: 0.4, hard: 0.2 },
    calc_share: 0,
    case_size: { min: size, max: size },
  }) as unknown as Blueprint;
const chapterOfSlot = (code: string) => code.slice(0, 6);

describe("planSlots: cases", () => {
  const concepts = [
    chapterList(
      "P2.C01",
      ["A0", "A1", "A2", "A3"].map((id) => mk(id)),
    ),
    chapterList(
      "P2.C02",
      Array.from({ length: 20 }, (_, i) => mk(`B${i}`)),
    ),
  ];

  it("keeps a case inside one chapter, shrinks it to fit, and turns leftovers into standalone questions", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const p = planSlots({
          blueprint: bp(1, 0.001, 6),
          taxonomy: tax2,
          concepts,
          used: new Set(),
          standalone: 2,
          cases: 1,
          r: rng(seed),
        });
        expect(p.slots).toHaveLength(2 + 6);
        const caseSlots = p.groups.flatMap((g) => g.cases);
        expect(caseSlots).toHaveLength(1);
        const one = caseSlots[0]!;
        expect(one.length).toBeGreaterThanOrEqual(3);
        expect(new Set(one.map((i) => chapterOfSlot(p.slots[i]!.topic_code))).size).toBe(1);
      }),
    );
  });

  it("never makes a case bigger than a named mock allows for its chapter", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        // P2.C01 weight 0.1: 2.3 questions per mock, so at most 3; P2.C02 weight 0.9: at most 21.
        const b = bp(0.1, 0.9, 6);
        const p = planSlots({
          blueprint: b,
          taxonomy: tax2,
          concepts,
          used: new Set(),
          standalone: 0,
          cases: 1,
          r: rng(seed),
        });
        for (const c of p.groups.flatMap((g) => g.cases)) {
          const ch = chapterOfSlot(p.slots[c[0]!]!.topic_code);
          expect(c.length).toBeLessThanOrEqual(topicRange(b, ch)[1]);
        }
      }),
    );
  });

  it("never builds a case smaller than 3", () => {
    const small = [
      chapterList(
        "P2.C01",
        ["A0", "A1"].map((id) => mk(id)),
      ),
      chapterList(
        "P2.C02",
        ["B0", "B1"].map((id) => mk(id)),
      ),
    ];
    const p = planSlots({
      blueprint: bp(1, 1, 4),
      taxonomy: tax2,
      concepts: small,
      used: new Set(),
      standalone: 0,
      cases: 1,
      r: rng(1),
    });
    expect(p.groups.flatMap((g) => g.cases)).toHaveLength(0);
    expect(p.slots).toHaveLength(4);
  });
});

describe("planSlots: concept reuse", () => {
  it("uses every unused concept of a chapter before reusing one", () => {
    const concepts = [
      chapterList(
        "P2.C01",
        Array.from({ length: 10 }, (_, i) => mk(`A${i}`)),
      ),
    ];
    const used = new Set(Array.from({ length: 8 }, (_, i) => `A${i}`));
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const p = planSlots({
          blueprint: bp(1, 0, 3),
          taxonomy: tax2,
          concepts,
          used,
          standalone: 4,
          cases: 0,
          r: rng(seed),
        });
        const ids = p.slots.map((s) => s.concept_id);
        expect(ids).toContain("A8");
        expect(ids).toContain("A9");
        expect(new Set(ids).size).toBe(4);
      }),
    );
  });

  it("counts passed, held and unchecked questions as used; a dropped question frees its concept", () => {
    const batch = Batch.parse({
      batch_id: "P2-B001",
      paper: "P2",
      attempt: "JAN-2027",
      applicable_from: "JAN-2027",
      applicable_to: null,
      blueprint_version: 1,
      prompt_version: "gen-v2",
      model: "m",
      created_at: "2026-12-13T00:00:00.000Z",
      cases: [],
      standalone: ["passed", "held", "dropped", "unchecked"].map((st, i) =>
        q({
          local_id: `P2-B001-Q00${i + 1}`,
          concept: `P2.C03#${i + 1} ${st} concept`,
          stem: `Question number ${i + 1} stem?`,
        }),
      ),
      skipped: [],
    });
    const item = (status: "passed" | "held" | "dropped") => ({
      status,
      regenerated: false,
      result: {} as never,
      verifier: null,
      reason: null,
    });
    const check: CheckFile = {
      batch_id: "P2-B001",
      items: {
        "P2-B001-Q001": item("passed"),
        "P2-B001-Q002": item("held"),
        "P2-B001-Q003": item("dropped"),
      },
    };
    expect([...usedConceptIds([{ batch, check }])].sort()).toEqual([
      "P2.C03#1",
      "P2.C03#2",
      "P2.C03#4",
    ]);
  });
});

describe("planSlots: thresholds", () => {
  const concepts = [
    chapterList("P2.C01", [
      mk("L-rtp", { type: "limit", source: "rtp" }),
      mk("L-outline", { type: "limit", source: "outline" }),
      mk("P-outline", { source: "outline" }),
    ]),
  ];
  it("for a paper whose limits must come from the RTP, never plans a limit concept from another source", () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const p = planSlots({
          blueprint: bp(1, 0, 3),
          taxonomy: tax2,
          concepts,
          used: new Set(),
          standalone: 2,
          cases: 0,
          r: rng(seed),
          thresholdSources: ["rtp"],
        });
        expect(p.slots.map((s) => s.concept_id)).not.toContain("L-outline");
        for (const s of p.slots) expect(s.limits_current).toBe(s.concept_id === "L-rtp");
      }),
    );
  });
  it("other papers keep every limit concept", () => {
    const p = planSlots({
      blueprint: bp(1, 0, 3),
      taxonomy: tax2,
      concepts,
      used: new Set(),
      standalone: 3,
      cases: 0,
      r: rng(2),
    });
    expect(p.slots.map((s) => s.concept_id).sort()).toEqual(["L-outline", "L-rtp", "P-outline"]);
    for (const s of p.slots) expect(s.limits_current).toBe(true);
  });
});

describe("slots (plans a batch for another writer)", () => {
  const setup = () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-slots-"));
    const paths = contentPaths(root);
    const put = (file: string, data: unknown) => {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(data));
    };
    put(paths.taxonomy("P2"), {
      paper: "P2",
      edition: "July, 2024",
      topics: [{ code: "P2.C01", name: "Chapter", level: "chapter" }],
    });
    put(paths.blueprint("P2"), {
      paper: "P2",
      attempt: "JAN-2027",
      version: 1,
      total_questions: 23,
      total_marks: 30,
      minutes: 54,
      marks_mix: { one: 16, two: 7 },
      cases: { min: 1, max: 2 },
      topic_weights: [{ topic_code: "P2.C01", weight: 1, min_q: 0, max_q: 23 }],
      difficulty_mix: { easy: 0.4, medium: 0.4, hard: 0.2 },
      calc_share: 0,
      case_size: { min: 3, max: 4 },
    });
    put(path.join(paths.conceptsDir("P2"), "P2.C01.json"), {
      paper: "P2",
      chapter: "P2.C01",
      attempt: "JAN-2027",
      prompt_version: "concepts-v2",
      model: "m",
      topics: [
        {
          topic_code: "P2.C01",
          concepts: Array.from({ length: 20 }, (_, i) => ({
            id: `S${i}`,
            statement: `The rule that concept S${i} states.`,
            type: "provision",
            figures: [],
            source: "rtp",
            certainty: "sure",
          })),
          common_mistakes: ["mixing up the limits"],
        },
      ],
    });
    return { ctx: { env: { contentDir: root }, paths } as unknown as Ctx, paths, put };
  };

  it("gives the next batch id, the case sets and every slot with its key letter, and the same plan until the batch is written", () => {
    const { ctx, paths, put } = setup();
    const first = slots(ctx, "P2", 5, 1);
    expect(first.batch_id).toBe("P2-B001");
    expect(first.slots).toHaveLength(first.cases.flat().length + first.standalone.length);
    expect(first.cases).toHaveLength(1);
    for (const s of first.slots) {
      expect(s).toMatchObject({ topic_code: "P2.C01", kind: "concept" });
      expect(["A", "B", "C", "D"]).toContain(s.key);
      expect([1, 2]).toContain(s.marks);
      expect(s.concept).toMatch(/concept S\d+ states/);
    }
    expect(slots(ctx, "P2", 9, 0)).toEqual(first);
    put(paths.batch("P2-B001"), {
      batch_id: "P2-B001",
      paper: "P2",
      attempt: "JAN-2027",
      applicable_from: "JAN-2027",
      applicable_to: null,
      blueprint_version: 1,
      prompt_version: "gen-v4",
      model: "claude",
      created_at: "2026-12-21T00:00:00.000Z",
      cases: [],
      standalone: [],
      skipped: [],
    });
    expect(slots(ctx, "P2", 5, 1).batch_id).toBe("P2-B002");
  });
});

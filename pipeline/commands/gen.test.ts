import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { type Blueprint, ConceptList, type Taxonomy } from "../../src/lib/schema/index.ts";
import { rng } from "../lib/rng.ts";
import { groupCalls, planSlots } from "./gen.ts";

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

  it("tells G1 which concepts make a rule, form or circular number examinable", () => {
    const slots = Array.from({ length: 40 }, (_, seed) => plan(seed).slots).flat();
    expect(slots.find((s) => s.concept_id === "X1")?.examinable_detail).toBe(true);
    expect(slots.find((s) => s.concept_id === "S0")?.examinable_detail).toBe(false);
  });
});

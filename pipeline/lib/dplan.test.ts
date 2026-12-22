import { describe, expect, test } from "vite-plus/test";
import type { ConceptList, Taxonomy } from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import { dReviewerFor, planDSlots, toDQuestion } from "./dplan.ts";
import { rng } from "./rng.ts";

const concept = (id: string, type: "provision" | "formula" = "provision") => ({
  id,
  statement: `Concept ${id}: a rule the study material teaches at Intermediate level.`,
  type,
  figures: type === "formula" ? ["25%"] : [],
  source: "rtp" as const,
  certainty: "sure" as const,
  examinable_detail: false,
});
const list = (chapter: string, ids: string[]): ConceptList => ({
  paper: "P3",
  chapter,
  attempt: "JAN-2027",
  prompt_version: "concepts-v1",
  model: "m",
  topics: [
    { topic_code: chapter, concepts: ids.map((i) => concept(i)), common_mistakes: ["a slip"] },
  ],
});
const taxonomy = {
  topics: [
    { code: "P3.C01", section: "IT" },
    { code: "P3.C10", section: "GST" },
  ],
} as unknown as Taxonomy;
const mix = { easy: 0.3, medium: 0.4, hard: 0.3 };

describe("planDSlots", () => {
  test("fills the chapters with the fewest descriptive questions first, with their section", () => {
    const slots = planDSlots({
      taxonomy,
      concepts: [list("P3.C01", ["a1", "a2", "a3"]), list("P3.C10", ["g1", "g2", "g3"])],
      used: new Set(),
      chapterCounts: new Map([["P3.C01", 5]]),
      count: 2,
      marksMenu: [4, 5, 6],
      difficultyMix: mix,
      calcShare: 0.5,
      r: rng(1),
    });
    expect(slots.map((s) => s.topic_code)).toEqual(["P3.C10", "P3.C10"]);
    expect(slots.every((s) => s.section === "GST" && [4, 5, 6].includes(s.marks))).toBe(true);
    expect(new Set(slots.map((s) => s.concept_id)).size).toBe(2);
  });

  test("never reuses a concept while the chapter has unused ones", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const slots = planDSlots({
        taxonomy,
        concepts: [list("P3.C01", ["a1", "a2"])],
        used: new Set(["a1"]),
        chapterCounts: new Map(),
        count: 1,
        marksMenu: [5],
        difficultyMix: mix,
        calcShare: 0,
        r: rng(seed),
      });
      expect(slots[0]?.concept_id).toBe("a2");
    }
  });
});

describe("toDQuestion", () => {
  const slot = {
    slot_index: 0,
    topic_code: "P3.C10",
    concept_id: "g1",
    concept: "Concept g1",
    figures: [],
    common_mistakes: [],
    marks: 4,
    difficulty: "medium" as const,
    kind: "calculation" as const,
    section: "GST" as const,
    examinable_detail: false,
    limits_current: true,
  };
  const reply = (marks: [number, number]) => ({
    slot_index: 0,
    stem: "Ravi Traders supplies goods worth ₹ 1,00,000 on 01.10.2026. Compute the GST payable.",
    parts: [
      {
        label: null,
        marks: 4,
        stem: "",
        answer: [
          {
            text: "Under ==Section 15==, the value is the transaction value.",
            marks: marks[0],
            key: "Section 15",
            calc: null,
          },
          {
            text: "GST at 18% = ==₹ 18,000==.",
            marks: marks[1],
            key: "Correct tax",
            calc: {
              inputs: [{ name: "value", value: 100000 }],
              steps: [{ name: "tax", expr: "value * 18 / 100" }],
              answer: "tax",
              unit: "INR" as const,
              tolerance: 0.5,
            },
          },
        ],
      },
    ],
  });

  test("takes topic, marks, difficulty and section from the slot and keeps the working", () => {
    const q = toDQuestion(reply([2, 2]), slot, "P3-D007-Q001");
    if (!q.success) throw new Error(q.error.message);
    expect(q.data).toMatchObject({
      local_id: "P3-D007-Q001",
      topic_code: "P3.C10",
      marks: 4,
      section: "GST",
    });
    expect(q.data.parts[0]?.answer[1]?.calc?.inputs).toEqual({ value: 100000 });
  });

  test("refuses a model answer whose points do not add up to the part's marks", () => {
    expect(toDQuestion(reply([2, 1]), slot, "P3-D007-Q001").success).toBe(false);
  });
});

describe("dReviewerFor", () => {
  test("the descriptive reviewer is never the writer", () => {
    expect(dReviewerFor(config.models.generate)).toBe(config.models.verify);
    expect(() => dReviewerFor(config.models.verify)).toThrow(/never the writer/);
  });
});

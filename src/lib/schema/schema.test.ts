import { describe, expect, it } from "vite-plus/test";
import { Batch, Blueprint, Case, Question } from "./index.ts";
import { q } from "./test-fixtures.ts";

describe("Question", () => {
  it("accepts a valid question", () => {
    expect(Question.safeParse(q()).success).toBe(true);
  });
  it("rejects options that repeat after normalising case and spaces", () => {
    expect(Question.safeParse(q({ options: ["Two", " two ", "Three", "Seven"] })).success).toBe(
      false,
    );
  });
  it("requires calc for calculation questions", () => {
    expect(Question.safeParse(q({ kind: "calculation" })).success).toBe(false);
  });
  it("requires a section for P3 and P6 only", () => {
    expect(Question.safeParse(q({ topic_code: "P3.C02" })).success).toBe(false);
    expect(Question.safeParse(q({ topic_code: "P3.C02", section: "IT" })).success).toBe(true);
    expect(Question.safeParse(q({ topic_code: "P3.C02", section: "FM" })).success).toBe(false);
    expect(Question.safeParse(q({ section: "IT" })).success).toBe(false);
  });
  it("rejects marks other than 1 or 2 and bad topic codes", () => {
    expect(Question.safeParse(q({ marks: 3 })).success).toBe(false);
    expect(Question.safeParse(q({ topic_code: "P2.3" })).success).toBe(false);
  });
});

describe("Case", () => {
  const scenario = "x".repeat(300);
  it("needs 3 to 6 questions sharing the case section", () => {
    const three = [q(), q(), q()];
    expect(Case.safeParse({ local_id: "C", scenario, questions: three }).success).toBe(true);
    expect(Case.safeParse({ local_id: "C", scenario, questions: three.slice(0, 2) }).success).toBe(
      false,
    );
    const p3 = [1, 2, 3].map(() => q({ topic_code: "P3.C01", section: "IT" }));
    expect(Case.safeParse({ local_id: "C", section: "GST", scenario, questions: p3 }).success).toBe(
      false,
    );
    expect(Case.safeParse({ local_id: "C", section: "IT", scenario, questions: p3 }).success).toBe(
      true,
    );
  });
});

describe("Batch", () => {
  it("requires skipped and a valid attempt", () => {
    const b = {
      batch_id: "P2-B001",
      paper: "P2",
      attempt: "JAN-2027",
      applicable_from: "JAN-2027",
      applicable_to: null,
      blueprint_version: 1,
      prompt_version: "gen-v1",
      model: "m",
      created_at: new Date().toISOString(),
      cases: [],
      standalone: [q()],
      skipped: [],
    };
    expect(Batch.safeParse(b).success).toBe(true);
    expect(Batch.safeParse({ ...b, skipped: undefined }).success).toBe(false);
    expect(Batch.safeParse({ ...b, attempt: "JAN-27" }).success).toBe(false);
  });
});

describe("Blueprint", () => {
  const base = {
    paper: "P3",
    attempt: "JAN-2027",
    version: 1,
    total_questions: 23,
    total_marks: 30,
    minutes: 23,
    marks_mix: { one: 16, two: 7 },
    cases: { min: 1, max: 2 },
    case_size: { min: 3, max: 6 },
    sections: [
      { name: "IT", questions: 14, marks: 18 },
      { name: "GST", questions: 9, marks: 12 },
    ],
    topic_weights: [
      { topic_code: "P3.C01", weight: 0.6 },
      { topic_code: "P3.C10", weight: 0.4 },
    ],
    difficulty_mix: { easy: 0.3, medium: 0.5, hard: 0.2 },
    calc_share: 0.4,
  };
  it("accepts a consistent blueprint", () => {
    expect(Blueprint.safeParse(base).success).toBe(true);
  });
  it("sets the exam-pace mock to 23 minutes, one a question", () => {
    expect(Blueprint.safeParse({ ...base, minutes: 54 }).success).toBe(false);
  });
  it("rejects weights, mixes or sections that do not add up", () => {
    expect(
      Blueprint.safeParse({ ...base, topic_weights: [{ topic_code: "P3.C01", weight: 0.5 }] })
        .success,
    ).toBe(false);
    expect(
      Blueprint.safeParse({ ...base, difficulty_mix: { easy: 0.5, medium: 0.5, hard: 0.2 } })
        .success,
    ).toBe(false);
    expect(
      Blueprint.safeParse({ ...base, sections: [{ name: "IT", questions: 23, marks: 29 }] })
        .success,
    ).toBe(false);
    expect(Blueprint.safeParse({ ...base, total_questions: 24 }).success).toBe(false);
  });
});

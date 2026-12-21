import { describe, expect, it } from "vite-plus/test";
import { DBatch, DQuestion, underlined } from "./descriptive.ts";
import { dq } from "./test-fixtures.ts";

describe("DQuestion", () => {
  it("accepts a question whose parts and points add up", () => {
    expect(DQuestion.safeParse(dq()).success).toBe(true);
  });
  it("refuses parts that do not add up to the question's marks", () => {
    expect(DQuestion.safeParse(dq({ marks: 6 })).error?.issues[0]?.message).toMatch(
      /parts add up to 5, not 6/,
    );
  });
  it("refuses a part whose points do not add up to its marks", () => {
    const parts = dq().parts;
    parts[1]!.marks = 3;
    expect(DQuestion.safeParse(dq({ marks: 6, parts })).error?.issues[0]?.message).toMatch(
      /points add up to 2, not 3/,
    );
  });
  it("needs at least one underlined key word in each part, with balanced markers", () => {
    const parts = dq().parts;
    parts[1]!.answer[0]!.text = "When substantially all the activities are complete.";
    expect(DQuestion.safeParse(dq({ parts })).success).toBe(false);
    parts[1]!.answer[0]!.text = "When ==substantially all the activities are complete.";
    expect(DQuestion.safeParse(dq({ parts })).success).toBe(false);
  });
  it("allows half marks but nothing finer", () => {
    const parts = dq().parts;
    parts[1]!.answer = [
      { text: "==One== point.", marks: 1.5, key: "a" },
      { text: "==Two== point.", marks: 0.5, key: "b" },
    ];
    expect(DQuestion.safeParse(dq({ parts })).success).toBe(true);
    parts[1]!.answer[1]!.marks = 0.25;
    parts[1]!.answer[0]!.marks = 1.75;
    expect(DQuestion.safeParse(dq({ parts })).success).toBe(false);
  });
  it("needs a section on P3 and none on P1", () => {
    expect(DQuestion.safeParse(dq({ topic_code: "P3.C01" })).success).toBe(false);
    expect(DQuestion.safeParse(dq({ topic_code: "P3.C01", section: "IT" })).success).toBe(true);
    expect(DQuestion.safeParse(dq({ section: "IT" })).success).toBe(false);
  });
});

describe("DBatch", () => {
  it("is a P1-D001 style batch of descriptive questions", () => {
    const b = {
      batch_id: "P1-D001",
      paper: "P1",
      attempt: "JAN-2027",
      applicable_from: "JAN-2027",
      applicable_to: null,
      prompt_version: "dgen-v1",
      model: "claude",
      created_at: "2026-12-21T00:00:00.000Z",
      questions: [dq()],
    };
    expect(DBatch.safeParse(b).success).toBe(true);
    expect(DBatch.safeParse({ ...b, batch_id: "P1-B001" }).success).toBe(false);
  });
});

describe("underlined", () => {
  it("splits text into plain and underlined runs", () => {
    expect(underlined("A ==key== and ==another one== end")).toEqual([
      { text: "A ", key: false },
      { text: "key", key: true },
      { text: " and ", key: false },
      { text: "another one", key: true },
      { text: " end", key: false },
    ]);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { blocks, part2Total } from "./descriptive.ts";

describe("part2Total (ICAI choice rule)", () => {
  const q = (marks: number, self: number | null, section: string | null = null) => ({
    marks,
    self_marks: self,
    section,
  });
  it("counts Q1 and the best 4 of Q2-Q6 (P1, P2)", () => {
    const r = part2Total([q(14, 10), q(14, 2), q(14, 9), q(14, 8), q(14, 7), q(14, 6)]);
    expect(r).toEqual({ scored: 10 + 9 + 8 + 7 + 6, max: 70, unmarked: 0 });
  });
  it("applies the rule per section (P3: Q1 + 2 of Q2-4, Q5 + 2 of Q6-8)", () => {
    const it = q(15, 12, "IT");
    const gst = q(15, 11, "GST");
    const r = part2Total([
      it,
      q(10, 6, "IT"),
      q(10, 8, "IT"),
      q(10, 1, "IT"),
      gst,
      q(10, 5, "GST"),
      q(10, 5, "GST"),
      q(10, 9, "GST"),
    ]);
    expect(r).toEqual({ scored: 12 + 8 + 6 + 11 + 9 + 5, max: 70, unmarked: 0 });
  });
  it("counts unmarked questions as 0 and says how many there are", () => {
    expect(part2Total([q(5, null), q(5, 4)])).toEqual({ scored: 4, max: 10, unmarked: 1 });
  });
  it("has nothing to choose with two questions or fewer", () => {
    expect(part2Total([q(5, 2), q(5, 4)])).toEqual({ scored: 6, max: 10, unmarked: 0 });
    expect(part2Total([q(5, 3.5)])).toEqual({ scored: 3.5, max: 5, unmarked: 0 });
  });
});

describe("part2Total with sub-parts", () => {
  it("adds sub-parts into their question before applying the choice rule", () => {
    const sub = (question_no: number, marks: number, self: number | null) => ({
      question_no,
      marks,
      self_marks: self,
      section: null,
    });
    // Q1 (a) 7 + (b) 7; Q2-Q6 as 14 each in two sub-parts; Q4 scored lowest and is left out.
    const qs = [
      sub(1, 7, 5),
      sub(1, 7, 6),
      ...[2, 3, 4, 5, 6].flatMap((n) => [sub(n, 6, n === 4 ? 1 : 4), sub(n, 8, n === 4 ? 1 : 5)]),
    ];
    expect(part2Total(qs)).toEqual({ scored: 11 + 9 * 4, max: 70, unmarked: 0 });
  });
});

describe("blocks (stem text and tables)", () => {
  it("splits paragraphs and turns | lines into table rows", () => {
    expect(blocks("Intro line.\n\n| Item | ₹ |\n| Rent | 1,000 |\nAfter the table.")).toEqual([
      { kind: "text", text: "Intro line." },
      {
        kind: "table",
        rows: [
          ["Item", "₹"],
          ["Rent", "1,000"],
        ],
      },
      { kind: "text", text: "After the table." },
    ]);
  });
  it("drops a markdown divider row", () => {
    expect(blocks("| A | B |\n|---|---|\n| 1 | 2 |")).toEqual([
      {
        kind: "table",
        rows: [
          ["A", "B"],
          ["1", "2"],
        ],
      },
    ]);
  });
});

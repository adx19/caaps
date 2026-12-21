import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { assemblePart2, attachPart2, PART2_PATTERN } from "./fullmock.ts";
import { rng } from "./rng.ts";

const item = (n: number, marks: number, section: string | null = null, chapter = n % 5) => ({
  local_id: `X-D${String(n).padStart(3, "0")}`,
  marks,
  section,
  topic_code: `P1.C${String(chapter + 1).padStart(2, "0")}`,
});

describe("PART2_PATTERN (ICAI papers)", () => {
  it("P4 and P5 are like P1 and P2: six questions of 14 marks", () => {
    for (const p of ["P4", "P5"] as const) expect(PART2_PATTERN[p]).toEqual(PART2_PATTERN.P1!);
  });
  it("P6 is like P3 with sections FM (Q1-Q4) and SM (Q5-Q8): 15, 10, 10, 10 each", () => {
    expect(PART2_PATTERN.P6!.map((q) => `${q.question_no}:${q.section}:${q.marks}`)).toEqual([
      "1:FM:15",
      "2:FM:10",
      "3:FM:10",
      "4:FM:10",
      "5:SM:15",
      "6:SM:10",
      "7:SM:10",
      "8:SM:10",
    ]);
  });
});

describe("assemblePart2", () => {
  it("builds six 14-mark questions for P1 from 2-4 sub-parts each, labelled (a), (b), ...", () => {
    const pool = Array.from({ length: 24 }, (_, i) => item(i, [6, 8, 7, 7, 4, 5][i % 6]!));
    const r = assemblePart2({ paper: "P1", pool, used: new Set(), rng: rng(1) });
    if (!r.ok) throw new Error(r.gap);
    const byQ = Map.groupBy(r.items, (x) => x.question_no);
    expect([...byQ.keys()]).toEqual([1, 2, 3, 4, 5, 6]);
    for (const subs of byQ.values()) {
      expect(subs.length).toBeGreaterThanOrEqual(2);
      expect(subs.length).toBeLessThanOrEqual(4);
      expect(subs.reduce((s, x) => s + pool.find((p) => p.local_id === x.local_id)!.marks, 0)).toBe(
        14,
      );
      expect(subs.map((x) => x.label)).toEqual(["(a)", "(b)", "(c)", "(d)"].slice(0, subs.length));
    }
    expect(new Set(r.items.map((x) => x.local_id)).size).toBe(r.items.length);
  });

  it("builds P3 per section: Q1 15 + three 10s from IT, Q5 15 + three 10s from GST", () => {
    const pool = [
      ...Array.from({ length: 12 }, (_, i) => item(i, [5, 5, 5, 4, 6, 5][i % 6]!, "IT")),
      ...Array.from({ length: 12 }, (_, i) => item(100 + i, [5, 5, 5, 4, 6, 5][i % 6]!, "GST")),
    ];
    const r = assemblePart2({ paper: "P3", pool, used: new Set(), rng: rng(2) });
    if (!r.ok) throw new Error(r.gap);
    const marks = (q: number) =>
      r.items
        .filter((x) => x.question_no === q)
        .reduce((s, x) => s + pool.find((p) => p.local_id === x.local_id)!.marks, 0);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(marks)).toEqual([15, 10, 10, 10, 15, 10, 10, 10]);
    for (const x of r.items) {
      const section = pool.find((p) => p.local_id === x.local_id)!.section;
      expect(section).toBe(x.question_no <= 4 ? "IT" : "GST");
    }
  });

  it("never uses an item already in another full-paper mock, and says what is short", () => {
    const pool = Array.from({ length: 12 }, (_, i) => item(i, 7));
    const used = new Set(pool.slice(0, 2).map((p) => p.local_id));
    const r = assemblePart2({ paper: "P1", pool, used, rng: rng(3) });
    expect(r).toEqual({
      ok: false,
      gap: "P1 Part II: Q6 (14 marks) cannot be made from the 0 unused items left",
    });
  });

  it("any pool it accepts gives exact marks and distinct unused items (property)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 4, max: 8 }), { minLength: 10, maxLength: 40 }),
        fc.integer(),
        (marks, seed) => {
          const pool = marks.map((m, i) => item(i, m));
          const used = new Set([pool[0]!.local_id]);
          const r = assemblePart2({ paper: "P2", pool, used, rng: rng(seed) });
          if (!r.ok) return;
          expect(r.items.some((x) => used.has(x.local_id))).toBe(false);
          expect(new Set(r.items.map((x) => x.local_id)).size).toBe(r.items.length);
          for (const q of PART2_PATTERN.P2!) {
            const sum = r.items
              .filter((x) => x.question_no === q.question_no)
              .reduce((s, x) => s + pool.find((p) => p.local_id === x.local_id)!.marks, 0);
            expect(sum).toBe(q.marks);
          }
        },
      ),
    );
  });
});

describe("attachPart2", () => {
  const pool = Array.from({ length: 30 }, (_, i) => item(i, 7));
  it("gives each named mock without a Part II its own items, in mock order, until the pool runs out", () => {
    const existing = [{ question_no: 1, label: "(a)", local_id: pool[0]!.local_id }];
    const r = attachPart2({
      paper: "P1",
      mocks: [{ number: 1, part2: existing }, { number: 2 }, { number: 3 }],
      pool,
      seed: 5,
    });
    // 29 items left: one Part II takes 12 (6 questions x 2 x 7 marks); mock 3 also gets one; 5 are left over.
    expect([...r.added.keys()]).toEqual([2, 3]);
    const ids = [...r.added.values()].flat().map((x) => x.local_id);
    expect(new Set(ids).size).toBe(24);
    expect(ids).not.toContain(pool[0]!.local_id);
    expect(r.gap).toBeNull();
  });
  it("stops at the first mock it cannot fill and says why", () => {
    const r = attachPart2({
      paper: "P1",
      mocks: [{ number: 1 }, { number: 2 }, { number: 3 }],
      pool,
      seed: 5,
    });
    expect([...r.added.keys()]).toEqual([1, 2]);
    expect(r.gap).toMatch(/^Mock 3: P1 Part II: Q\d \(14 marks\) cannot be made/);
  });
});

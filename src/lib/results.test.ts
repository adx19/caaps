import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { dateIST, topicAccuracy } from "./results.ts";

describe("dateIST", () => {
  it("shows the date in India, not in the server's time zone", () => {
    // 20:00 UTC on 13 Dec is 01:30 IST on 14 Dec.
    expect(dateIST("2026-12-13T20:00:00Z")).toBe("14/12/2026");
    expect(dateIST("2026-12-13T18:29:59Z")).toBe("13/12/2026");
    expect(dateIST("2026-12-13T18:30:00Z")).toBe("14/12/2026");
  });
});

describe("topicAccuracy", () => {
  const topics = [
    { code: "P2.C01", title: "Preliminary" },
    { code: "P2.C03", title: "Share capital" },
  ];

  it("counts correct out of answered per chapter, units rolled up, retired questions left out", () => {
    const questions = [
      { id: "q1", topic_code: "P2.C03.2", status: "unreviewed" },
      { id: "q2", topic_code: "P2.C03", status: "unreviewed" },
      { id: "q3", topic_code: "P2.C03.1", status: "unreviewed" },
      { id: "q4", topic_code: "P2.C01", status: "unreviewed" },
      { id: "q5", topic_code: "P2.C01", status: "retired" },
    ];
    const items = [
      { question_id: "q1", chosen: 0, correct: true },
      { question_id: "q2", chosen: 1, correct: false },
      { question_id: "q3", chosen: null, correct: false },
      { question_id: "q4", chosen: null, correct: false },
      { question_id: "q5", chosen: 2, correct: false },
    ];
    expect(topicAccuracy(items, questions, topics)).toEqual([
      { chapter: "P2.C01", title: "Preliminary", total: 1, answered: 0, correct: 0 },
      { chapter: "P2.C03", title: "Share capital", total: 3, answered: 2, correct: 1 },
    ]);
  });

  it("falls back to the chapter code when its title is missing", () => {
    expect(
      topicAccuracy(
        [{ question_id: "q", chosen: 0, correct: true }],
        [{ id: "q", topic_code: "P2.C09.1", status: "approved" }],
        topics,
      ),
    ).toEqual([{ chapter: "P2.C09", title: "P2.C09", total: 1, answered: 1, correct: 1 }]);
  });

  it("never counts more correct than answered, or more answered than asked", () => {
    const item = fc.record({
      chapter: fc.integer({ min: 1, max: 15 }),
      chosen: fc.option(fc.integer({ min: 0, max: 3 })),
      key: fc.integer({ min: 0, max: 3 }),
    });
    fc.assert(
      fc.property(fc.array(item, { maxLength: 23 }), (rows) => {
        const questions = rows.map((r, i) => ({
          id: `q${i}`,
          topic_code: `P2.C${String(r.chapter).padStart(2, "0")}`,
          status: "unreviewed",
        }));
        const items = rows.map((r, i) => ({
          question_id: `q${i}`,
          chosen: r.chosen,
          correct: r.chosen === r.key,
        }));
        const out = topicAccuracy(items, questions, topics);
        for (const t of out) {
          expect(t.correct).toBeLessThanOrEqual(t.answered);
          expect(t.answered).toBeLessThanOrEqual(t.total);
        }
        expect(out.reduce((s, t) => s + t.total, 0)).toBe(rows.length);
      }),
    );
  });
});

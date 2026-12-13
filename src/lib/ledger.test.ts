import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { addDays, calendar, perPaper, streaks, todayIST, totals, weakest } from "./ledger.ts";

const attempt = (paper: string, day: string, score: number, extra = {}) => ({
  attempt_id: `${paper}-${day}-${score}`,
  paper,
  mock_title: `${paper} Mock`,
  submitted_at: `${day}T10:00:00+00:00`,
  day_ist: day,
  score,
  max_score: 30,
  answered: 20,
  correct: 15,
  seconds: 1800,
  ...extra,
});

describe("totals", () => {
  it("adds mocks, answers and time, and gives accuracy as correct over answered", () => {
    expect(
      totals([
        attempt("P1", "2026-12-01", 20),
        attempt("P2", "2026-12-02", 10, { answered: 10, correct: 3 }),
      ]),
    ).toEqual({ mocks: 2, answered: 30, correct: 18, accuracy: 0.6, seconds: 3600 });
  });
  it("has no accuracy before anything is answered", () => {
    expect(totals([]).accuracy).toBeNull();
  });
});

describe("perPaper", () => {
  it("gives taken, best, latest and average per paper, in P1-P3 order", () => {
    const rows = perPaper([
      attempt("P2", "2026-12-01", 12),
      attempt("P2", "2026-12-03", 18),
      attempt("P2", "2026-12-02", 21),
    ]);
    expect(rows.map((r) => r.paper)).toEqual(["P1", "P2", "P3"]);
    expect(rows[0]).toEqual({
      paper: "P1",
      taken: 0,
      best: null,
      latest: null,
      average: null,
      scores: [],
    });
    expect(rows[1]).toMatchObject({ taken: 3, best: 21, latest: 18, average: 17 });
    expect(rows[1]!.scores.map((s) => s.score)).toEqual([12, 21, 18]);
  });
});

describe("streaks", () => {
  it("counts a run ending today or yesterday as current, and finds the longest", () => {
    const days = [
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-10",
      "2026-12-12",
      "2026-12-13",
    ];
    expect(streaks(days, "2026-12-13")).toEqual({ current: 2, longest: 3 });
    expect(streaks(days, "2026-12-14")).toEqual({ current: 2, longest: 3 });
    expect(streaks(days, "2026-12-15")).toEqual({ current: 0, longest: 3 });
  });
  it("ignores repeated days and order", () => {
    expect(streaks(["2026-12-02", "2026-12-01", "2026-12-02"], "2026-12-02")).toEqual({
      current: 2,
      longest: 2,
    });
  });
  it("crosses month ends", () => {
    expect(streaks(["2026-11-30", "2026-12-01"], "2026-12-01").current).toBe(2);
  });
  it("never has a current streak longer than the longest or than the number of days", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 60 })),
        fc.integer({ min: 0, max: 61 }),
        (offsets, t) => {
          const days = offsets.map((o) => addDays("2026-10-01", o));
          const s = streaks(days, addDays("2026-10-01", t));
          return s.current <= s.longest && s.longest <= new Set(days).size;
        },
      ),
    );
  });
});

describe("calendar", () => {
  it("lists the last weeks day by day, ending today, marking days with a mock", () => {
    const cal = calendar(["2026-12-13", "2026-12-01", "2026-01-01"], "2026-12-13", 2);
    expect(cal).toHaveLength(14);
    expect(cal.at(-1)).toEqual({ day: "2026-12-13", active: true });
    expect(cal[0]).toEqual({ day: "2026-11-30", active: false });
    expect(cal.filter((d) => d.active)).toHaveLength(2);
  });
});

describe("weakest", () => {
  it("gives the 3 lowest-accuracy chapters with at least 3 answered", () => {
    const ch = (chapter: string, answered: number, correct: number) => ({
      paper: "P2",
      chapter,
      title: chapter,
      answered,
      correct,
    });
    const rows = weakest([
      ch("A", 10, 9),
      ch("B", 2, 0),
      ch("C", 4, 1),
      ch("D", 5, 2),
      ch("E", 3, 2),
      ch("F", 6, 6),
    ]);
    expect(rows.map((r) => r.chapter)).toEqual(["C", "D", "E"]);
  });
});

describe("todayIST", () => {
  it("rolls over at midnight in India, not UTC", () => {
    expect(todayIST(new Date("2026-12-13T18:29:00Z"))).toBe("2026-12-13");
    expect(todayIST(new Date("2026-12-13T18:30:00Z"))).toBe("2026-12-14");
  });
});

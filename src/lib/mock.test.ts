import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { arrange, pickRandomMock, timerView } from "./mock.ts";

describe("timerView", () => {
  it("shows mm:ss and turns brass only in the last 5 minutes", () => {
    expect(timerView(54 * 60_000)).toEqual({ text: "54:00", brass: false, over: false });
    expect(timerView(5 * 60_000 + 1)).toMatchObject({ text: "05:01", brass: false });
    expect(timerView(5 * 60_000)).toMatchObject({ text: "05:00", brass: true });
    expect(timerView(-3000)).toEqual({ text: "00:00", brass: true, over: true });
  });
  it("never shows negative or malformed time", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e7, max: 54 * 60_000 }), (ms) => {
        expect(timerView(ms).text).toMatch(/^\d{2}:\d{2}$/);
      }),
    );
  });
});

describe("arrange", () => {
  const item = (position: number, question_id: string) => ({ position, question_id });
  const q = (id: string, case_id: string | null) => ({ id, case_id });
  it("keeps the attempt order and shows each case once, before its first question", () => {
    const out = arrange(
      [item(1, "s1"), item(2, "c1a"), item(3, "c1b"), item(4, "s2")],
      [q("s1", null), q("c1a", "C1"), q("c1b", "C1"), q("s2", null)],
    );
    expect(out.map((x) => [x.position, x.showCase])).toEqual([
      [1, null],
      [2, "C1"],
      [3, null],
      [4, null],
    ]);
    expect(out[2]!.caseId).toBe("C1");
  });
});

describe("pickRandomMock", () => {
  it("picks a mock the student has not taken, or null", () => {
    expect(pickRandomMock(["m1", "m2"], new Set(["m1"]), new Set(), () => 0.9)).toBe("m2");
    expect(pickRandomMock(["m1"], new Set(["m1"]), new Set(), () => 0)).toBeNull();
  });
  it("skips paused mocks", () => {
    expect(pickRandomMock(["m1", "m2"], new Set(), new Set(["m2"]), () => 0.9)).toBe("m1");
    expect(pickRandomMock(["m1"], new Set(), new Set(["m1"]), () => 0)).toBeNull();
  });
  it("never returns a taken or paused mock", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string(), { maxLength: 8 }),
        fc.double({ min: 0, max: 0.999 }),
        (ids, x) => {
          const taken = new Set(ids.slice(0, Math.floor(ids.length / 2)));
          const paused = new Set(ids.slice(-1));
          const pick = pickRandomMock(ids, taken, paused, () => x);
          if (pick !== null) expect(paused.has(pick)).toBe(false);
          if (pick !== null) expect(taken.has(pick)).toBe(false);
          else expect(ids.every((i) => taken.has(i) || paused.has(i))).toBe(true);
        },
      ),
    );
  });
});

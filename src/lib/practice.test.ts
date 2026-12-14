import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { PracticeCount, stopwatchText, tally } from "./practice.ts";

describe("stopwatchText", () => {
  it("shows minutes and seconds, and hours once past an hour", () => {
    expect(stopwatchText(0)).toBe("00:00");
    expect(stopwatchText(59_999)).toBe("00:59");
    expect(stopwatchText(10 * 60_000 + 5_000)).toBe("10:05");
    expect(stopwatchText(3_600_000 + 62_000)).toBe("1:01:02");
  });

  it("never shows a negative time (a clock behind the server's)", () => {
    expect(stopwatchText(-5_000)).toBe("00:00");
  });

  it("always counts up", () => {
    fc.assert(
      fc.property(fc.nat(10_000_000), fc.nat(10_000_000), (a, b) => {
        const secs = (t: string) => t.split(":").reduce((s, p) => s * 60 + Number(p), 0);
        expect(secs(stopwatchText(a)) <= secs(stopwatchText(a + b))).toBe(true);
      }),
    );
  });
});

describe("PracticeCount", () => {
  it("accepts only 10, 25 or 50 from the form", () => {
    expect(PracticeCount.parse("25")).toBe(25);
    expect(PracticeCount.safeParse("12").success).toBe(false);
    expect(PracticeCount.safeParse("").success).toBe(false);
    expect(PracticeCount.safeParse(null).success).toBe(false);
  });
});

describe("tally", () => {
  it("counts answered and correct from the revealed keys", () => {
    const revealed = new Map([
      [1, { chosen: 0, correct_index: 0 }],
      [2, { chosen: 1, correct_index: 3 }],
    ]);
    expect(tally(revealed)).toEqual({ answered: 2, correct: 1 });
    expect(tally(new Map())).toEqual({ answered: 0, correct: 0 });
  });
});

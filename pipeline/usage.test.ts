import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { QuotaStop } from "./gemini.ts";
import { callsToday, guardQuota, quotaDay } from "./usage.ts";

const logFile = () => path.join(mkdtempSync(path.join(tmpdir(), "caaps-usage-")), "calls.json");
// 23:59 and 00:01 Pacific time on either side of the daily reset (13:30 IST).
const before = new Date("2026-12-13T07:59:00Z");
const after = new Date("2026-12-13T08:01:00Z");

describe("daily call log", () => {
  it("dates calls by the Pacific day the free quota uses", () => {
    expect(quotaDay(before)).toBe("2026-12-12");
    expect(quotaDay(after)).toBe("2026-12-13");
  });

  it("counts each call per model and per day, and stops at the day's limit", () => {
    const f = logFile();
    const limits = { m: 2, other: null };
    guardQuota(f, "m", limits, before);
    guardQuota(f, "m", limits, before);
    expect(() => guardQuota(f, "m", limits, before)).toThrow(QuotaStop);
    expect(callsToday(f, before)).toEqual({ m: 2 });
    guardQuota(f, "m", limits, after);
    guardQuota(f, "other", limits, after);
    expect(callsToday(f, after)).toEqual({ m: 1, other: 1 });
  });
});

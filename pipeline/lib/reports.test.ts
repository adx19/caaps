import { describe, expect, it } from "vite-plus/test";
import { formatReports, OpenReports } from "./reports.ts";

describe("formatReports", () => {
  it("says so when nothing is open", () => {
    expect(formatReports([])).toBe("No open reports.");
  });

  it("lists each question with its reason counts, notes and paused mocks", () => {
    const rows = OpenReports.parse([
      {
        local_id: "P2-B001-Q003",
        paper: "P2",
        reports: 3,
        reasons: ["wrong_key", "typo", "wrong_key"],
        notes: ["Key should be b.", "Spelling of 'auditor'."],
        paused_mocks: ["P2 Mock 1", "P2 Mock 3"],
      },
      {
        local_id: "P3-B002-Q010",
        paper: "P3",
        reports: 1,
        reasons: ["outdated_law"],
        notes: [],
        paused_mocks: [],
      },
    ]);
    expect(formatReports(rows)).toBe(
      [
        "2 questions with open reports:",
        "",
        "P2-B001-Q003 (P2): 3 reports: Wrong key x2, Typo x1",
        "  Note: Key should be b.",
        "  Note: Spelling of 'auditor'.",
        "  Paused mocks: P2 Mock 1, P2 Mock 3",
        "",
        "P3-B002-Q010 (P3): 1 report: Outdated law x1",
        "  Paused mocks: none",
      ].join("\n"),
    );
  });

  it("names a failed re-check as the checker's report", () => {
    const rows = OpenReports.parse([
      {
        local_id: "P3-B001-Q004",
        paper: "P3",
        reports: 1,
        reasons: ["recheck_failed"],
        notes: ["gemini-3.6-flash: blind verifier answered B, key is A"],
        paused_mocks: ["P3 Mock 1"],
      },
    ]);
    expect(formatReports(rows)).toContain("P3-B001-Q004 (P3): 1 report: Re-check failed x1");
  });

  it("refuses rows that do not match the database's shape", () => {
    expect(() => OpenReports.parse([{ local_id: "x", reports: "1" }])).toThrow();
  });
});

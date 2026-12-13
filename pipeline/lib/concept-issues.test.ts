import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { logConceptIssue } from "./concept-issues.ts";

describe("logConceptIssue", () => {
  it("appends one line per issue under a header written once", () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), "ci-")), "concept-issues.md");
    const e = {
      paper: "P2",
      question: "P2-B004-Q012",
      concept: "P2.C08#5 The Board's report states compliance with the Maternity Benefit Act.",
      by: "G1 refused" as const,
      note: "no such requirement",
    };
    logConceptIssue(file, e);
    logConceptIssue(file, {
      ...e,
      question: "P2-B004-Q013",
      by: "V1 flagged" as const,
      note: "outdated_law",
    });
    const text = readFileSync(file, "utf8");
    expect(text.match(/^# Concept issues/gm)).toHaveLength(1);
    expect(text).toContain(
      "- P2 P2.C08#5 (P2-B004-Q012, G1 refused): The Board's report states compliance with the Maternity Benefit Act. Note: no such requirement",
    );
    expect(text).toContain("(P2-B004-Q013, V1 flagged)");
  });
});

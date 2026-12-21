import { describe, expect, it } from "vite-plus/test";
import { dueForRecheck, recheckVerdict } from "./recheck.ts";

const MAIN = "lite";
const EXTRA = ["six", "eight"];
const entry = (id: string, over: Partial<Parameters<typeof dueForRecheck>[0][number]> = {}) => ({
  id,
  status: "passed" as const,
  checkersPassed: [MAIN],
  recheckModels: [] as string[],
  ...over,
});
const v = (
  answer: "A" | "B" | "C" | "D",
  confidence: "high" | "medium" | "low" = "high",
  flags: string[] = [],
) =>
  ({ working: "w", answer, confidence, flags, flag_note: "" }) as Parameters<
    typeof recheckVerdict
  >[1][number]["v"];

describe("dueForRecheck", () => {
  it("takes only passed questions checked by the main checker alone", () => {
    const due = dueForRecheck(
      [
        entry("Q1"),
        entry("Q2", { status: "held" }),
        entry("Q3", { checkersPassed: [MAIN, "six"] }),
        entry("Q4", { checkersPassed: undefined }),
      ],
      new Set(),
      MAIN,
      EXTRA,
    );
    expect(due.map((d) => d.id)).toEqual(["Q1"]);
  });

  it("puts questions in named mocks first, then the rest in id order", () => {
    const due = dueForRecheck(
      [entry("Q3"), entry("Q1"), entry("Q2")],
      new Set(["Q3"]),
      MAIN,
      EXTRA,
    );
    expect(due.map((d) => d.id)).toEqual(["Q3", "Q1", "Q2"]);
  });

  it("asks only the extra checkers that have not re-checked it yet, and drops it when none are left", () => {
    const due = dueForRecheck(
      [entry("Q1", { recheckModels: ["six"] }), entry("Q2", { recheckModels: ["six", "eight"] })],
      new Set(),
      MAIN,
      EXTRA,
    );
    expect(due).toEqual([{ id: "Q1", models: ["eight"] }]);
  });
});

describe("recheckVerdict", () => {
  it("fails when a checker picks another answer, flags it, or has low confidence", () => {
    expect(recheckVerdict(0, [{ model: "six", v: v("B") }]).failed).toBe(true);
    expect(recheckVerdict(0, [{ model: "six", v: v("A", "high", ["outdated_law"]) }]).failed).toBe(
      true,
    );
    expect(recheckVerdict(0, [{ model: "six", v: v("A", "low") }]).failed).toBe(true);
  });

  it("keeps it when every checker agrees, at high or medium confidence, and names the failing one", () => {
    expect(
      recheckVerdict(0, [
        { model: "six", v: v("A") },
        { model: "eight", v: v("A", "medium") },
      ]),
    ).toEqual({
      failed: false,
      reason: null,
    });
    const r = recheckVerdict(2, [
      { model: "six", v: v("C") },
      { model: "eight", v: v("D") },
    ]);
    expect(r.failed).toBe(true);
    expect(r.reason).toMatch(/^eight: blind verifier answered D, key is C/);
  });

  it("keeps it when no checker gave a verdict", () => {
    expect(recheckVerdict(1, [])).toEqual({ failed: false, reason: null });
  });
});

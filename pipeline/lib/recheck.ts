import type { VerifierResult } from "../../src/lib/schema/index.ts";
import { decide } from "./rules.ts";

type Entry = {
  id: string;
  status: "passed" | "held" | "dropped";
  /** Blind checkers that passed it at check time; undefined for batches checked before 15 Dec 2026. */
  checkersPassed: string[] | undefined;
  /** Extra checkers that have already re-checked it. */
  recheckModels: string[];
};

/**
 * Passed questions that only the main checker saw, each with the extra checkers still to re-check it:
 * questions in named mocks first, then the rest, each group in id order.
 */
export function dueForRecheck(
  entries: readonly Entry[],
  inMock: ReadonlySet<string>,
  main: string,
  extra: readonly string[],
): { id: string; models: string[] }[] {
  return entries
    .filter(
      (e) =>
        e.status === "passed" && e.checkersPassed?.length === 1 && e.checkersPassed[0] === main,
    )
    .map((e) => ({ id: e.id, models: extra.filter((m) => !e.recheckModels.includes(m)) }))
    .filter((d) => d.models.length > 0)
    .sort(
      (a, b) => Number(inMock.has(b.id)) - Number(inMock.has(a.id)) || a.id.localeCompare(b.id),
    );
}

/**
 * A re-check fails when any checker picks another answer, flags the question or has low confidence (what would
 * have sent it back at check time); agreement at medium confidence keeps it.
 */
export function recheckVerdict(
  keyIndex: number,
  checks: readonly { model: string; v: VerifierResult }[],
): { failed: boolean; reason: string | null } {
  for (const c of checks) {
    const d = decide(keyIndex, c.v, []);
    if (d.status === "retry") return { failed: true, reason: `${c.model}: ${d.reason}` };
  }
  return { failed: false, reason: null };
}

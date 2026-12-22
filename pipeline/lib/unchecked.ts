type Rec = { status: string; explanation?: unknown };

/**
 * Whether a batch still needs `pnpm check`: a question with no record, or (MCQs) a kept question with no
 * explanation verdict yet (the explanation check returned nothing for it; check runs it again).
 */
export function needsCheck(
  ids: readonly string[],
  check: { items: Record<string, Rec> } | null,
  kind: "mcq" | "descriptive",
): boolean {
  return ids.some((id) => {
    const s = check?.items[id];
    if (!s) return true;
    return kind === "mcq" && s.status !== "dropped" && !s.explanation;
  });
}

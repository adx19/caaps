type Rec = { status: string; explanation?: unknown; awaiting_stronger?: boolean };

/**
 * Whether a batch still needs `pnpm check`: a question with no record, or (MCQs) a kept question with no
 * explanation verdict yet (the explanation check returned nothing for it; check runs it again), or one held for a
 * stronger checker (only flash-lite rejected it).
 */
export function needsCheck(
  ids: readonly string[],
  check: { items: Record<string, Rec> } | null,
  kind: "mcq" | "descriptive",
): boolean {
  return ids.some((id) => {
    const s = check?.items[id];
    if (!s || s.awaiting_stronger) return true;
    return kind === "mcq" && s.status !== "dropped" && !s.explanation;
  });
}

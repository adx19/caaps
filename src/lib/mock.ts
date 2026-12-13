/** Timer face from the milliseconds left (server deadline minus corrected client time). Brass in the last 5 minutes. */
export function timerView(msLeft: number) {
  const s = Math.max(0, Math.ceil(msLeft / 1000));
  const text = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return { text, brass: msLeft <= 5 * 60_000, over: msLeft <= 0 };
}

/** Attempt items in order; a case scenario is shown once, just before its first question. */
export function arrange<I extends { position: number; question_id: string }>(
  items: readonly I[],
  questions: readonly { id: string; case_id: string | null }[],
) {
  const caseOf = new Map(questions.map((q) => [q.id, q.case_id]));
  const seen = new Set<string>();
  return [...items]
    .sort((a, b) => a.position - b.position)
    .map((it) => {
      const caseId = caseOf.get(it.question_id) ?? null;
      const showCase = caseId && !seen.has(caseId) ? caseId : null;
      if (caseId) seen.add(caseId);
      return { ...it, caseId, showCase };
    });
}

/** "Random mock": a named mock this student has not taken and that is not paused, or null. */
export function pickRandomMock(
  ids: readonly string[],
  taken: ReadonlySet<string>,
  paused: ReadonlySet<string>,
  r: () => number,
) {
  const open = ids.filter((id) => !taken.has(id) && !paused.has(id));
  return open.length ? open[Math.floor(r() * open.length)]! : null;
}

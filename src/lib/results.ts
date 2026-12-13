const istDate = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** A date as students in India read it (dd/mm/yyyy), whatever time zone the server runs in. */
export function dateIST(iso: string) {
  return istDate.format(new Date(iso));
}

export type TopicRow = {
  chapter: string;
  title: string;
  total: number;
  answered: number;
  correct: number;
};

/**
 * Topic accuracy (scoring rule 7): correct out of answered, per chapter (units roll up to their
 * chapter). Retired questions are left out: they were flawed and everyone gets their marks.
 */
export function topicAccuracy(
  items: readonly { question_id: string; chosen: number | null; correct: boolean | null }[],
  questions: readonly { id: string; topic_code: string; status: string }[],
  topics: readonly { code: string; title: string }[],
): TopicRow[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const titles = new Map(topics.map((t) => [t.code, t.title]));
  const rows = new Map<string, TopicRow>();
  for (const it of items) {
    const q = byId.get(it.question_id);
    if (!q || q.status === "retired") continue;
    const chapter = q.topic_code.split(".").slice(0, 2).join(".");
    const row = rows.get(chapter) ?? {
      chapter,
      title: titles.get(chapter) ?? chapter,
      total: 0,
      answered: 0,
      correct: 0,
    };
    row.total += 1;
    if (it.chosen !== null) {
      row.answered += 1;
      if (it.correct) row.correct += 1;
    }
    rows.set(chapter, row);
  }
  return [...rows.values()].sort((a, b) => a.chapter.localeCompare(b.chapter));
}

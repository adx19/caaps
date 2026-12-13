import * as z from "zod";

/** Rows of the my_attempts view (one per submitted mock of the signed-in student). */
export const MyAttempt = z.object({
  attempt_id: z.guid().or(z.string()),
  paper: z.string(),
  mock_title: z.string(),
  submitted_at: z.string(),
  day_ist: z.string(),
  score: z.number().int(),
  max_score: z.number().int(),
  answered: z.number().int(),
  correct: z.number().int(),
  seconds: z.number().int(),
});
export type MyAttempt = z.infer<typeof MyAttempt>;

/** Rows of the my_chapter_accuracy view. */
export const ChapterAccuracy = z.object({
  paper: z.string(),
  chapter: z.string(),
  title: z.string(),
  answered: z.number().int(),
  correct: z.number().int(),
});
export type ChapterAccuracy = z.infer<typeof ChapterAccuracy>;

export const LEDGER_PAPERS = ["P1", "P2", "P3"] as const;

export function totals(attempts: MyAttempt[]) {
  const sum = (k: "answered" | "correct" | "seconds") => attempts.reduce((n, a) => n + a[k], 0);
  const answered = sum("answered");
  const correct = sum("correct");
  return {
    mocks: attempts.length,
    answered,
    correct,
    accuracy: answered ? correct / answered : null,
    seconds: sum("seconds"),
  };
}

/** Per Group I paper (and any other paper taken): mocks taken, best, latest and average score, and the scores oldest first. */
export function perPaper(attempts: MyAttempt[]) {
  const others = [...new Set(attempts.map((a) => a.paper))].filter(
    (p) => !(LEDGER_PAPERS as readonly string[]).includes(p),
  );
  return [...LEDGER_PAPERS, ...others.toSorted()].map((paper) => {
    const scores = attempts
      .filter((a) => a.paper === paper)
      .toSorted((a, b) => a.submitted_at.localeCompare(b.submitted_at))
      .map((a) => ({ day: a.day_ist, score: a.score, max: a.max_score }));
    const values = scores.map((s) => s.score);
    return {
      paper,
      taken: scores.length,
      best: values.length ? Math.max(...values) : null,
      latest: values.at(-1) ?? null,
      average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null,
      scores,
    };
  });
}

/** A yyyy-mm-dd day plus n days. */
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's date in India (yyyy-mm-dd). */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

/** Runs of consecutive days with a mock. The current run may end today or yesterday (today is not over). */
export function streaks(days: string[], today: string) {
  const set = new Set(days);
  let longest = 0;
  for (const d of set) {
    if (set.has(addDays(d, -1))) continue;
    let n = 1;
    while (set.has(addDays(d, n))) n++;
    longest = Math.max(longest, n);
  }
  let end = set.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (set.has(end)) {
    current++;
    end = addDays(end, -1);
  }
  return { current, longest };
}

/** The last `weeks` weeks, one entry per day ending today. */
export function calendar(days: string[], today: string, weeks = 12) {
  const set = new Set(days);
  return Array.from({ length: weeks * 7 }, (_, i) => {
    const day = addDays(today, i - weeks * 7 + 1);
    return { day, active: set.has(day) };
  });
}

/** The lowest-accuracy chapters with at least `min` answers. */
export function weakest(chapters: ChapterAccuracy[], n = 3, min = 3) {
  return chapters
    .filter((c) => c.answered >= min)
    .toSorted(
      (a, b) =>
        a.correct / a.answered - b.correct / b.answered || a.chapter.localeCompare(b.chapter),
    )
    .slice(0, n);
}

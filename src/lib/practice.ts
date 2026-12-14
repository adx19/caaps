import * as z from "zod";

/** Practice set sizes offered on the paper page; the form sends one as text. */
export const PracticeCount = z.enum(["10", "25", "50"]).transform(Number);

const two = (n: number) => String(n).padStart(2, "0");

/** Stopwatch face from milliseconds since the practice started: mm:ss, or h:mm:ss past an hour. */
export function stopwatchText(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mmss = `${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
  return h ? `${h}:${mmss}` : mmss;
}

/** Answered and correct so far, from the keys revealed after each answer. */
export function tally(revealed: ReadonlyMap<number, { chosen: number; correct_index: number }>) {
  const all = [...revealed.values()];
  return { answered: all.length, correct: all.filter((r) => r.chosen === r.correct_index).length };
}

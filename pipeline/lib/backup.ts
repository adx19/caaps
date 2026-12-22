/** The India (IST, UTC+5:30) date of a moment, as YYYY-MM-DD: one dump folder per India day. */
export const istDay = (now: Date) =>
  new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Dump folders (YYYY-MM-DD) beyond the newest `keep`, oldest first; other names are left alone. */
export function toPrune(names: string[], keep: number) {
  const days = names.filter((n) => DAY.test(n)).sort();
  return days.slice(0, Math.max(0, days.length - keep));
}

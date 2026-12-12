import { shuffle } from "./rng.ts";

export const LETTERS = ["A", "B", "C", "D"] as const;
export type Letter = (typeof LETTERS)[number];

/** n key letters whose counts differ by at most one, in random order. */
export function balancedKeys(n: number, r: () => number): Letter[] {
  const offset = Math.floor(r() * 4);
  const base = Array.from({ length: n }, (_, i) => LETTERS[(i + offset) % 4]!);
  return shuffle(base, r);
}

/** True when one key letter is used clearly more than a balanced batch allows. */
export function keyImbalance(correctIndexes: readonly number[]): boolean {
  const n = correctIndexes.length;
  if (n < 4) return false;
  const counts = [0, 1, 2, 3].map((i) => correctIndexes.filter((c) => c === i).length);
  return Math.max(...counts) > Math.ceil(n / 4) + 1;
}

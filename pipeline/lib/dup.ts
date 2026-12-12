const normalise = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

export function trigrams(s: string): Set<string> {
  const t = normalise(s);
  const grams = new Set<string>();
  if (t.length > 0 && t.length < 3) grams.add(t);
  for (let i = 0; i + 3 <= t.length; i++) grams.add(t.slice(i, i + 3));
  return grams;
}

/** Jaccard similarity of character trigrams, 0..1. */
export function similarity(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  if (A.size === 0 && B.size === 0) return 1;
  let both = 0;
  for (const g of A) if (B.has(g)) both++;
  return both / (A.size + B.size - both);
}

export function nearestDuplicate(text: string, pool: readonly { id: string; text: string }[]) {
  let best: { id: string; score: number } | null = null;
  for (const p of pool) {
    const score = similarity(text, p.text);
    if (!best || score > best.score) best = { id: p.id, score };
  }
  return best;
}

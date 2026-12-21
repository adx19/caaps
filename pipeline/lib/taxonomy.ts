import type { SectionName, Taxonomy } from "../../src/lib/schema/index.ts";

type Chapter = { number: number; name: string; units: { number: number; name: string }[] };

/**
 * Builds topic codes from chapters in printed order. A chapter keeps its printed number while numbers rise;
 * when a later part or section starts again at 1 (P2 "Other Laws", P3 GST), the count continues instead.
 */
export function topicsFromChapters(
  paper: string,
  parts: { section?: SectionName; chapters: Chapter[] }[],
) {
  type Entry = { code: string; name: string; section?: SectionName; units: Map<number, string> };
  const chapters: Entry[] = [];
  /** Chapters of earlier files, by section and printed number: a later file listing one again is the same. */
  const earlier = new Map<string, Entry>();
  let last = 0;
  for (const part of parts) {
    const seen: [string, Entry][] = [];
    for (const c of part.chapters) {
      const key = `${part.section ?? ""}|${c.number}`;
      let e = earlier.get(key);
      if (!e) {
        last = c.number > last ? c.number : last + 1;
        e = {
          code: `${paper}.C${String(last).padStart(2, "0")}`,
          name: c.name.trim(),
          ...(part.section ? { section: part.section } : {}),
          units: new Map(),
        };
        chapters.push(e);
      }
      for (const u of c.units) if (!e.units.has(u.number)) e.units.set(u.number, u.name.trim());
      seen.push([key, e]);
    }
    for (const [key, e] of seen) if (!earlier.has(key)) earlier.set(key, e);
  }
  const topics: Taxonomy["topics"] = [];
  for (const e of chapters) {
    const section = e.section ? { section: e.section } : {};
    topics.push({ code: e.code, name: e.name, level: "chapter", ...section });
    for (const [n, name] of e.units)
      topics.push({ code: `${e.code}.${n}`, name, level: "unit", ...section });
  }
  return topics;
}

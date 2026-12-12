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
  const topics: Taxonomy["topics"] = [];
  let last = 0;
  for (const part of parts) {
    for (const c of part.chapters) {
      last = c.number > last ? c.number : last + 1;
      const code = `${paper}.C${String(last).padStart(2, "0")}`;
      const section = part.section ? { section: part.section } : {};
      topics.push({ code, name: c.name.trim(), level: "chapter", ...section });
      for (const u of c.units)
        topics.push({
          code: `${code}.${u.number}`,
          name: u.name.trim(),
          level: "unit",
          ...section,
        });
    }
  }
  return topics;
}

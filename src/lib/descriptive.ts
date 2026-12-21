/**
 * Part II marks under ICAI's choice rule: in each section (the whole Part II when there are none) the first
 * question is compulsory and, when two or more follow it, the student answers all but one of them, so the lowest
 * of those is left out. Questions come in paper order. Unmarked questions count 0.
 */
export function part2Total(
  items: readonly {
    marks: number;
    self_marks: number | null;
    section: string | null;
    /** A full-paper mock's question this item is a sub-part of; null when the item stands alone. */
    question_no?: number | null;
  }[],
) {
  // Sub-parts of one question are added up first.
  const questions: { marks: number; self_marks: number | null; section: string | null }[] = [];
  const byNo = new Map<number, (typeof questions)[number]>();
  for (const it of items) {
    const q = it.question_no == null ? undefined : byNo.get(it.question_no);
    if (q) {
      q.marks += it.marks;
      q.self_marks = (q.self_marks ?? 0) + (it.self_marks ?? 0);
    } else {
      const fresh = { marks: it.marks, self_marks: it.self_marks ?? 0, section: it.section };
      questions.push(fresh);
      if (it.question_no != null) byNo.set(it.question_no, fresh);
    }
  }
  const qs = questions;
  const groups = new Map<string, typeof qs>();
  for (const q of qs) groups.set(q.section ?? "", [...(groups.get(q.section ?? "") ?? []), q]);
  let scored = 0;
  let max = 0;
  for (const [first, ...rest] of groups.values()) {
    if (!first) continue;
    scored += first.self_marks ?? 0;
    max += first.marks;
    const chosen = rest.length >= 2 ? rest.length - 1 : rest.length;
    const got = rest.map((q) => q.self_marks ?? 0).sort((a, b) => b - a);
    scored += got.slice(0, chosen).reduce((s, m) => s + m, 0);
    const marks = rest.map((q) => q.marks).sort((a, b) => b - a);
    max += marks.slice(0, chosen).reduce((s, m) => s + m, 0);
  }
  return { scored, max, unmarked: items.filter((q) => q.self_marks === null).length };
}

export type Block = { kind: "text"; text: string } | { kind: "table"; rows: string[][] };

/** A stem as paragraphs and tables: lines starting with | are table rows (a |---| divider row is dropped). */
export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    const t = line.trim();
    const last = out.at(-1);
    if (t.startsWith("|")) {
      const cells = t
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (last?.kind === "table") last.rows.push(cells);
      else out.push({ kind: "table", rows: [cells] });
    } else if (!t) {
      if (last?.kind === "text") out.push({ kind: "text", text: "" });
    } else if (last?.kind === "text" && last.text) last.text += `\n${t}`;
    else if (last?.kind === "text") last.text = t;
    else out.push({ kind: "text", text: t });
  }
  return out.filter((b) => b.kind === "table" || b.text);
}

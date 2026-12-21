import {
  Blueprint,
  PAPER_SECTIONS,
  type PaperCode,
  type TagFile,
  type TagRow,
} from "../../src/lib/schema/index.ts";

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

/** Rounds shares to 4 places and puts the rounding remainder on the largest share so they sum to 1. */
function normalise<K extends string>(counts: Record<K, number>): Record<K, number> {
  const keys = Object.keys(counts) as K[];
  const total = keys.reduce((s, k) => s + counts[k], 0);
  const out = {} as Record<K, number>;
  if (!total) return out;
  for (const k of keys) out[k] = r4(counts[k] / total);
  const largest = keys.reduce((a, b) => (counts[b] > counts[a] ? b : a));
  out[largest] = r4(out[largest] + 1 - keys.reduce((s, k) => s + out[k], 0));
  return out;
}

const chapterOf = (code: string) => code.slice(0, 6);

function caseShape(files: readonly TagFile[]) {
  const perFile: number[] = [];
  const sizes: number[] = [];
  for (const f of files) {
    const cases = new Map<string, number>();
    for (const r of f.rows) if (r.case_id) cases.set(r.case_id, (cases.get(r.case_id) ?? 0) + 1);
    perFile.push(cases.size);
    sizes.push(...cases.values());
  }
  const clamp = (n: number) => Math.min(6, Math.max(3, n));
  return {
    cases: perFile.length
      ? { min: Math.min(...perFile), max: Math.max(...perFile) }
      : { min: 1, max: 2 },
    case_size: sizes.length
      ? { min: clamp(Math.min(...sizes)), max: clamp(Math.max(...sizes)) }
      : { min: 3, max: 6 },
  };
}

/** Section split fitted to exactly 23 questions (16 x 1 + 7 x 2) from the observed share of questions and 2-mark questions. */
function sectionSplit(paper: PaperCode, rows: readonly TagRow[]) {
  const names = PAPER_SECTIONS[paper];
  if (!names) return undefined;
  const [first, second] = names as [(typeof names)[number], (typeof names)[number]];
  const q = (s: string) => rows.filter((r) => r.section === s).length;
  const t = (s: string) => rows.filter((r) => r.section === s && r.marks === 2).length;
  const qTotal = q(first) + q(second);
  const tTotal = t(first) + t(second);
  const fallbackShare = paper === "P6" ? 12 / 23 : 0.5;
  const qShare = qTotal ? q(first) / qTotal : fallbackShare;
  const tShare = tTotal ? t(first) / tTotal : qShare;
  const q1 = Math.min(23, Math.max(0, Math.round(23 * qShare)));
  const t1 = Math.min(7, q1, Math.max(0, q1 - 16, Math.round(7 * tShare)));
  return [
    { name: first, questions: q1, marks: q1 + t1 },
    { name: second, questions: 23 - q1, marks: 23 - q1 + (7 - t1) },
  ];
}

export function buildBlueprint(input: {
  paper: PaperCode;
  attempt: string;
  version: number;
  tags: readonly TagFile[];
  /** The attempt's pattern, used until its own MTP is tagged. */
  pattern?: {
    cases: { min: number; max: number };
    case_size: { min: number; max: number };
    sections?: Blueprint["sections"];
  };
}): Blueprint {
  const rows = input.tags.flatMap((f) => f.rows);
  const mapped = rows.filter((r) => r.topic_code !== "UNMAPPED");
  const topicCounts: Record<string, number> = {};
  for (const r of mapped)
    topicCounts[chapterOf(r.topic_code)] = (topicCounts[chapterOf(r.topic_code)] ?? 0) + 1;
  const weights = normalise(topicCounts);

  const diffCounts = { easy: 0, medium: 0, hard: 0 };
  for (const r of rows) diffCounts[r.difficulty]++;
  const difficulty_mix = rows.length
    ? normalise(diffCounts)
    : { easy: 0.3, medium: 0.5, hard: 0.2 };

  // Only the attempt's own MTP sets the shape; older-pattern papers count for topics and style only.
  const mtp = input.tags.filter((f) => f.is_mtp && f.attempt === input.attempt);
  const shape = mtp.length
    ? {
        ...caseShape(mtp),
        sections: sectionSplit(
          input.paper,
          mtp.flatMap((f) => f.rows),
        ),
      }
    : {
        ...caseShape([]),
        ...(input.pattern
          ? { cases: input.pattern.cases, case_size: input.pattern.case_size }
          : {}),
        sections: input.pattern?.sections ?? sectionSplit(input.paper, []),
      };
  const { sections } = shape;

  return Blueprint.parse({
    paper: input.paper,
    attempt: input.attempt,
    version: input.version,
    total_questions: 23,
    total_marks: 30,
    minutes: 23,
    marks_mix: { one: 16, two: 7 },
    cases: shape.cases,
    case_size: shape.case_size,
    ...(sections ? { sections } : {}),
    topic_weights: Object.keys(weights)
      .sort()
      .map((topic_code) => ({ topic_code, weight: weights[topic_code]! })),
    difficulty_mix: {
      easy: difficulty_mix.easy ?? 0,
      medium: difficulty_mix.medium ?? 0,
      hard: difficulty_mix.hard ?? 0,
    },
    calc_share: rows.length
      ? r4(rows.filter((r) => r.kind === "calculation").length / rows.length)
      : 0,
  });
}

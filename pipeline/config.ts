import type { PaperCode, SectionName } from "../src/lib/schema/index.ts";

/**
 * Pipeline settings. Model names and free-tier pacing live here only.
 * Check https://aistudio.google.com/docs/models and your AI Studio rate-limit page when changing them.
 */
export const config = {
  attempt: "JAN-2027",
  blueprintVersion: 1,
  /** One model per job; each model has its own free daily quota. */
  models: {
    /** Taxonomy (initial pages). */
    taxonomy: "gemini-3.5-flash-lite",
    /** R1 tagging of past papers and MTPs (extraction). */
    tag: "gemini-3.5-flash-lite",
    /** R2 concept lists. */
    concepts: "gemini-3.5-flash-lite",
    /** G1 generator. */
    generate: "gemini-3.8-flash",
    /** V2 explanation check (cheap; the key is given, only the explanation is judged). Rewrites use the generator. */
    explain: "gemini-3.5-flash-lite",
    /** V1 primary blind verifier: may be the generator model, but always a fresh call with no key or explanation. */
    verify: "gemini-3.8-flash",
    /** Second blind verifier: a question passes only if V1 and this one both agree with high confidence. */
    verify2: "gemini-3.5-flash-lite",
    /** Third blind check for 2-mark and calculation questions, only while its daily quota lasts. */
    verify3: "gemini-3.6-flash",
  },
  /** Requests per minute we allow ourselves per model (kept under the free-tier limit). */
  rpm: { default: 4 } as Record<string, number>,
  /**
   * Free-tier requests per day per model, from the AI Studio rate-limit page (null = not known yet: no stop
   * before Google's own). `pnpm quota` shows today's use. The day resets at midnight Pacific (13:30 IST).
   */
  rpd: {
    "gemini-3.5-flash-lite": null,
    "gemini-3.8-flash": 20,
    "gemini-3.6-flash": 7,
  } as Record<string, number | null>,
  /** Character-trigram similarity at or above this marks a near-duplicate. */
  dupThreshold: 0.6,
  /** G1: a call writes up to this many standalone questions, or up to casesPerCall case sets. */
  standalonePerCall: 10,
  casesPerCall: 2,
  /** V1: questions verified per call (each judged on its own). */
  verifyPerCall: 8,
  explainPerCall: 10,
  /**
   * Mock shape for the attempt (23 Qs = 16 x 1 + 7 x 2, 30 marks, 54 min are fixed in the schema). Used until
   * the attempt's own MTP is tagged; older-pattern papers (15 x 2) never set the shape.
   * P3: Section A (IT) and Section B (GST) carry 15 MCQ marks each.
   */
  pattern: {
    cases: { min: 1, max: 2 },
    case_size: { min: 3, max: 6 },
    sections: {
      P3: [
        { name: "IT", questions: 12, marks: 15 },
        { name: "GST", questions: 11, marks: 15 },
      ],
    } as Partial<Record<PaperCode, { name: SectionName; questions: number; marks: number }[]>>,
  },
  /**
   * Mock test paper files in reference\MTP (all Group I papers in one PDF). `attempt` is the exam the
   * papers were set for: only those for config.attempt set the mock shape; others count for topics and style.
   */
  mtps: [
    { file: "MTP.pdf", source: "model-test-papers-2025", attempt: "MAY-2025", papers: 8 },
    { file: "MTP1-Jan-2027-Group1.pdf", source: "mtp1-jan-2027", attempt: "JAN-2027", papers: 1 },
  ],
  papers: {
    P1: {
      name: "Advanced Accounting",
      dir: "P1-Accounting",
      edition: "July, 2024",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition (printed as relevant for May 2026; ICAI lists it for the January 2027 examination): Accounting Standards and other pronouncements as covered there.",
    },
    P2: {
      name: "Corporate and Other Laws",
      dir: "P2-Law",
      edition: "July, 2024",
      /** Amended limits: only the Jan 2027 RTP is current, so a limit from any other source is not used. */
      thresholdSources: ["rtp"],
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition (printed as relevant for May 2026; ICAI lists it for the January 2027 examination): Companies Act, 2013 and the other laws in the syllabus as covered there.",
    },
    P3: {
      name: "Taxation",
      dir: "P3-Taxation",
      edition: "July, 2025",
      applicable: { from: "JAN-2027", to: "JAN-2027" },
      applicability:
        "Income-tax: Income-tax Act, 1961 as amended by the Finance Act, 2025 (assessment year 2026-27), including significant notifications, circulars and legislative amendments up to 31.10.2025 (ICAI statutory update for the May 2026 examination, the latest available). ICAI study material Section A, July 2025 edition, and that statutory update." +
        " GST: CGST Act, 2017 and IGST Act, 2017 as amended by the Finance Act, 2025, including significant notifications and circulars issued and other legislative amendments made, effective up to 31.10.2025; all the amendments made by the Finance Act, 2025 apply (cut-off and Finance Act, 2025 status from the ICAI statutory update for the May 2026 examination, the latest available). ICAI study material Section B, July 2025 edition (amended up to 30.04.2025), with the Finance Act, 2025 amendments given at the end of its chapters, and that statutory update.",
      statutoryUpdates: [
        "P3-Statutory-Update-May-2026-P-1.pdf",
        "P3-Statutory-Update-May-2026-P-2.pdf",
      ],
      /** Initial-pages file per section, in chapter-numbering order. */
      sectionFiles: [
        { section: "IT", file: "Initial-Pages-Section-A.pdf" },
        { section: "GST", file: "Initial-Pages-Section-B.pdf" },
        { section: "GST", file: "Initial-Pages-Section-B-M2.pdf" },
      ] as { section: SectionName; file: string }[],
    },
  } as Record<
    "P1" | "P2" | "P3",
    {
      name: string;
      dir: string;
      /** Edition printed on the paper's Initial-Pages PDFs ("Edition :" line). */
      edition: string;
      applicable: { from: string; to: string | null };
      applicability: string;
      statutoryUpdates?: string[];
      thresholdSources?: string[];
      sectionFiles?: { section: SectionName; file: string }[];
    }
  >,
} as const;

export function paperConfig(paper: PaperCode) {
  const p = config.papers[paper as "P1" | "P2" | "P3"];
  if (!p) throw new Error(`${paper} is not set up yet (v1 covers P1, P2, P3)`);
  return p;
}

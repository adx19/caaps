import type { PaperCode, SectionName } from "../src/lib/schema/index.ts";
import { loadPrompt } from "./prompts.ts";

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
    /** Main blind checker, on every question: a fresh call with no key or explanation. Never the writer. */
    verify: "gemini-3.5-flash-lite",
    /** Extra blind checkers, on what the main one did not reject, while their daily quota lasts; never the writer. */
    verify2: "gemini-3.6-flash",
    verify3: "gemini-3.8-flash",
  },
  /** Requests per minute we allow ourselves per model (kept under the free-tier limit). */
  rpm: { default: 4 } as Record<string, number>,
  /**
   * Free-tier requests per day per model, from the AI Studio rate-limit page (null = not known yet: no stop
   * before Google's own). `pnpm quota` shows today's use. The day resets at midnight Pacific (13:30 IST).
   */
  rpd: {
    "gemini-3.5-flash-lite": null,
    "gemini-3.8-flash": 9,
    "gemini-3.6-flash": 7,
  } as Record<string, number | null>,
  /** Character-trigram similarity at or above this marks a near-duplicate. */
  dupThreshold: 0.6,
  /**
   * Daily pool growth (`pnpm grow`): a paper gets one new Gemini batch a day while the most active student has
   * fewer than `belowUnseen` live questions left unseen (46 = two mocks); likewise one descriptive batch of `dCount` while
   * fewer than `dBelowUnseen` descriptive questions are left unseen (30 = about two Part IIs).
   */
  grow: { belowUnseen: 46, standalone: 10, cases: 1, dBelowUnseen: 30, dCount: 6 },
  /** G1: a call writes up to this many standalone questions, or up to casesPerCall case sets. */
  standalonePerCall: 10,
  casesPerCall: 2,
  /** V1: questions verified per call (each judged on its own). */
  verifyPerCall: 8,
  explainPerCall: 10,
  /**
   * Mock shape for the attempt (23 Qs = 16 x 1 + 7 x 2, 30 marks, 23 min are fixed in the schema). Used until
   * the attempt's own MTP is tagged; older-pattern papers (15 x 2) never set the shape.
   * P3: Section A (IT) and Section B (GST) carry 15 MCQ marks each; P6: Section A (FM) and Section B (SM) likewise.
   */
  pattern: {
    cases: { min: 1, max: 2 },
    case_size: { min: 3, max: 6 },
    sections: {
      P3: [
        { name: "IT", questions: 12, marks: 15 },
        { name: "GST", questions: 11, marks: 15 },
      ],
      // Past P6 papers (old 30-mark pattern) give each section 15 MCQ marks; the 23-question split is
      // assumed like P3 until the January 2027 Group II MTP shows it.
      P6: [
        { name: "FM", questions: 12, marks: 15 },
        { name: "SM", questions: 11, marks: 15 },
      ],
    } as Partial<Record<PaperCode, { name: SectionName; questions: number; marks: number }[]>>,
  },
  /**
   * Mock test paper files in reference\MTP (all papers of one group in one PDF; tagged only for that group). `attempt` is the exam the
   * papers were set for: only those for config.attempt set the mock shape; others count for topics and style.
   */
  mtps: [
    { file: "MTP.pdf", source: "model-test-papers-2025", attempt: "MAY-2025", papers: 8, group: 1 },
    {
      file: "MTP1-Jan-2027-Group1.pdf",
      source: "mtp1-jan-2027",
      attempt: "JAN-2027",
      papers: 1,
      group: 1,
    },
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
        "Income-tax: Income-tax Act, 1961 as amended by the Finance Act, 2025 (assessment year 2026-27), including significant notifications and circulars issued up to 30.6.2026 (ICAI RTP for the January 2027 examination). ICAI study material Section A, July 2025 edition, and the ICAI statutory updates (the latest in hand is for the May 2026 examination, up to 31.10.2025)." +
        " GST: CGST Act, 2017 and IGST Act, 2017 as amended by the Finance Act, 2025, including significant notifications and circulars issued and other legislative amendments made, effective up to 30.6.2026 (ICAI RTP for the January 2027 examination); all the amendments made by the Finance Act, 2025 apply. ICAI study material Section B, July 2025 edition (amended up to 30.04.2025), with the Finance Act, 2025 amendments given at the end of its chapters, and the ICAI statutory updates (the latest in hand is for the May 2026 examination, up to 31.10.2025)." +
        "\n\n" +
        loadPrompt("p3-law-facts").text,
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
    P4: {
      name: "Cost and Management Accounting",
      dir: "P4-Costing",
      edition: "July, 2024",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition (printed as relevant for May 2026; ICAI lists it for the January 2027 examination): cost and management accounting as covered there, including the Cost Accounting Standards and cost records covered in it.",
    },
    P5: {
      name: "Auditing and Ethics",
      dir: "P5-Audit",
      edition: "July, 2024",
      rtpCorrigendum: "RTP-Jan-2027-corrigendum.pdf",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition (printed as relevant for May 2026; ICAI lists it for the January 2027 examination): Standards on Auditing, the Companies Act, 2013 audit provisions and the Code of Ethics as covered there, with the January 2027 RTP and its corrigendum for later changes.",
    },
    P6: {
      name: "Financial Management and Strategic Management",
      dir: "P6-FM-SM",
      edition: "July, 2024",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition (printed as relevant for May 2026; ICAI lists it for the January 2027 examination): Section A Financial Management and Section B Strategic Management as covered there.",
      sectionFiles: [
        { section: "FM", file: "Initial-Pages-FM-M1.pdf" },
        { section: "FM", file: "Initial-Pages-FM-M2.pdf" },
        { section: "SM", file: "Initial-Pages-SM.pdf" },
      ] as { section: SectionName; file: string }[],
    },
  } as Record<
    PaperCode,
    {
      name: string;
      dir: string;
      /** Edition printed on the paper's Initial-Pages PDFs ("Edition :" line). */
      edition: string;
      applicable: { from: string; to: string | null };
      applicability: string;
      statutoryUpdates?: string[];
      thresholdSources?: string[];
      /** A corrigendum to the RTP, attached with it to concepts; it overrides the RTP. */
      rtpCorrigendum?: string;
      sectionFiles?: { section: SectionName; file: string }[];
    }
  >,
} as const;

/** The paper's group: P1-P3 Group I, P4-P6 Group II. */
export const groupOf = (paper: PaperCode): 1 | 2 => (Number(paper.slice(1)) <= 3 ? 1 : 2);

export function paperConfig(paper: PaperCode) {
  return config.papers[paper];
}

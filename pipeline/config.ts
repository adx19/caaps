import type { PaperCode, SectionName } from "../src/lib/schema/index.ts";

/**
 * Pipeline settings. Model names and free-tier pacing live here only.
 * Check https://aistudio.google.com/docs/models and your AI Studio rate-limit page when changing them.
 */
export const config = {
  attempt: "JAN-2027",
  blueprintVersion: 1,
  models: {
    /** Taxonomy, tagging and concept lists (long PDF reading). */
    read: "gemini-3.8-flash",
    /** G1 generator. */
    generate: "gemini-3.8-flash",
    /** V1 blind verifier: a different model from the generator, for a more independent second opinion. */
    verify: "gemini-3.6-flash",
  },
  /** Requests per minute we allow ourselves per model (kept under the free-tier limit). */
  rpm: { default: 4 } as Record<string, number>,
  /** Character-trigram similarity at or above this marks a near-duplicate. */
  dupThreshold: 0.6,
  /** Standalone questions per G1 call. */
  standalonePerCall: 6,
  papers: {
    P1: {
      name: "Advanced Accounting",
      dir: "P1-Accounting",
      edition: "July, 2024",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition, and the ICAI applicability notice for the January 2027 examination (Accounting Standards and other pronouncements as listed there).",
    },
    P2: {
      name: "Corporate and Other Laws",
      dir: "P2-Law",
      edition: "July, 2024",
      applicable: { from: "JAN-2027", to: null },
      applicability:
        "ICAI study material, July 2024 edition. Companies Act, 2013 and the other laws in the syllabus as amended up to the cut-off date in the ICAI applicability notice for the January 2027 examination.",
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
      sectionFiles?: { section: SectionName; file: string }[];
    }
  >,
} as const;

export function paperConfig(paper: PaperCode) {
  const p = config.papers[paper as "P1" | "P2" | "P3"];
  if (!p) throw new Error(`${paper} is not set up yet (v1 covers P1, P2, P3)`);
  return p;
}

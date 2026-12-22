import * as z from "zod";
import { Attempt, PaperCode, SectionName, TopicCode } from "./question.ts";

/** Chapter tree of one paper, built from the study material's initial pages. */
export const Taxonomy = z.object({
  paper: PaperCode,
  edition: z.string(),
  topics: z.array(
    z.object({
      code: TopicCode,
      name: z.string().min(1),
      level: z.enum(["chapter", "unit"]),
      section: SectionName.optional(),
    }),
  ),
});
export type Taxonomy = z.infer<typeof Taxonomy>;

/** R1 output row: one past-paper MCQ, described in tags only (private). */
export const TagRow = z.object({
  q_no: z.number().int().positive(),
  marks: z.union([z.literal(1), z.literal(2)]),
  section: SectionName.nullable(),
  case_id: z.string().nullable(),
  case_size: z.number().int().nullable(),
  topic_code: z.union([TopicCode, z.literal("UNMAPPED")]),
  unmapped_note: z.string().nullish(),
  kind: z.enum(["concept", "calculation"]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  skill: z.string().min(1).max(200),
});
export type TagRow = z.infer<typeof TagRow>;

export const TagFile = z.object({
  paper: PaperCode,
  attempt: Attempt,
  source: z.string(),
  is_mtp: z.boolean(),
  prompt_version: z.string(),
  model: z.string(),
  rows: z.array(TagRow).min(1),
});
export type TagFile = z.infer<typeof TagFile>;

/** R2 output: concept list for one chapter (private). */
export const Concept = z.object({
  id: z.string().min(1),
  statement: z.string().min(10).max(600),
  type: z.enum(["provision", "standard", "formula", "definition", "procedure", "limit"]),
  figures: z.array(z.string()),
  source: z.enum(["statutory_update", "rtp", "outline", "memory"]),
  certainty: z.enum(["sure", "uncertain"]),
  /** True only when the study material expects students to know the rule, e-form or circular number itself. */
  examinable_detail: z.boolean().default(false),
});
export type Concept = z.infer<typeof Concept>;

export const ConceptList = z.object({
  paper: PaperCode,
  chapter: TopicCode,
  attempt: Attempt,
  prompt_version: z.string(),
  model: z.string(),
  topics: z.array(
    z.object({
      topic_code: TopicCode,
      concepts: z.array(Concept).min(1).max(25),
      common_mistakes: z.array(z.string()).min(1).max(8),
    }),
  ),
});
export type ConceptList = z.infer<typeof ConceptList>;

/** V1 blind verifier output. */
/** working comes first: Gemini writes the fields in this order, so it solves before it picks a letter. */
export const VerifierResult = z.object({
  working: z.string(),
  answer: z.enum(["A", "B", "C", "D"]).nullable(),
  confidence: z.enum(["high", "medium", "low"]),
  flags: z.array(
    z.enum([
      "multiple_correct",
      "no_correct",
      "ambiguous_wording",
      "missing_data",
      "outdated_law",
      "out_of_syllabus",
      "trick_question",
    ]),
  ),
  flag_note: z.string(),
});
export type VerifierResult = z.infer<typeof VerifierResult>;

/** Per-question check result, stored later in questions.gen_meta. */
export const CheckResult = z.object({
  batch_id: z.string(),
  prompt_version: z.string(),
  model: z.string(),
  blind_index: z.number().int().min(0).max(3).nullable(),
  blind_agrees: z.boolean(),
  calc_ok: z.boolean().nullable(),
  calc_value: z.number().nullable(),
  dup_of: z.string().nullable(),
  dup_score: z.number(),
  checks_passed: z.array(z.string()),
  checks_failed: z.array(z.string()),
  /** Blind checkers (models) that agreed with the key at high confidence with no flags; absent before 15 Dec 2026. */
  checkers_passed: z.array(z.string()).optional(),
  /** Blind checkers due but not run (third check out of daily quota). */
  checkers_skipped: z.array(z.string()).optional(),
});
export type CheckResult = z.infer<typeof CheckResult>;

export const QuestionStatus = z.enum(["passed", "held", "dropped"]);

/** What `check` decided for each question of a batch (resumable state + input to approve/mocks). */
export const CheckFile = z.object({
  batch_id: z.string(),
  items: z.record(
    z.string(),
    z.object({
      status: QuestionStatus,
      regenerated: z.boolean(),
      result: CheckResult,
      verifier: VerifierResult.nullable(),
      /** Verdicts of the second and third blind checkers, after V1 (`verifier`). */
      more_verifiers: z.array(z.object({ model: z.string(), v: VerifierResult })).optional(),
      reason: z.string().nullable(),
      /** Held because only the main checker (flash-lite) rejected it; 3.6-flash or 3.8-flash decide on a run with quota. */
      awaiting_stronger: z.boolean().optional(),
      /** V2 explanation check: ok, the flag note, and whether the explanation was rewritten. */
      explanation: z
        .object({ ok: z.boolean(), note: z.string().nullable(), rewritten: z.boolean() })
        .optional(),
      /** Later re-check by the extra checkers (`pnpm recheck`): their verdicts, and whether it failed and was reported. */
      recheck: z
        .object({
          checks: z.array(z.object({ model: z.string(), v: VerifierResult })),
          failed: z.boolean(),
          reason: z.string().nullable(),
          reported: z.boolean(),
        })
        .optional(),
      /** Replacement question JSON when regenerated (validated as Question on read). */
      replacement: z.unknown().optional(),
    }),
  ),
});
export type CheckFile = z.infer<typeof CheckFile>;

export const ReportCounts = z.object({
  total: z.number().int(),
  passed: z.number().int(),
  held: z.number().int(),
  dropped: z.number().int(),
  regenerated: z.number().int(),
});
export type ReportCounts = z.infer<typeof ReportCounts>;

/** Named mock: fixed list of question ids in order. */
export const Mock = z.object({
  paper: PaperCode,
  attempt: Attempt,
  blueprint_version: z.number().int(),
  number: z.number().int().positive(),
  title: z.string(),
  items: z
    .array(
      z.object({
        position: z.number().int().positive(),
        question_id: z.string(),
        case_id: z.string().nullable(),
      }),
    )
    .length(23),
  /** A full-paper mock's Part II: passed descriptive items as sub-parts of its questions, in order. */
  part2: z
    .array(
      z.object({
        question_no: z.number().int().min(1).max(8),
        label: z.string().regex(/^\([a-h]\)$/),
        local_id: z.string(),
      }),
    )
    .optional(),
});
export type Mock = z.infer<typeof Mock>;

import * as z from "zod";
import { SectionName } from "../src/lib/schema/index.ts";

/**
 * Reply shapes asked of Gemini: kept loose (plain types, string enums) so the API accepts them;
 * every reply is then validated with the strict schemas in src/lib/schema before it is stored.
 */
export const TaxonomyOut = z.object({
  edition: z.string(),
  chapters: z.array(
    z.object({
      number: z.number().int(),
      name: z.string(),
      units: z.array(z.object({ number: z.number().int(), name: z.string() })),
    }),
  ),
});

export const TagOut = z.object({
  rows: z.array(
    z.object({
      q_no: z.number().int(),
      marks: z.number().int(),
      section: SectionName.nullable(),
      case_id: z.string().nullable(),
      case_size: z.number().int().nullable(),
      topic_code: z.string(),
      unmapped_note: z.string().nullable(),
      kind: z.enum(["concept", "calculation"]),
      difficulty: z.enum(["easy", "medium", "hard"]),
      skill: z.string(),
    }),
  ),
});

export const ConceptOut = z.object({
  topics: z.array(
    z.object({
      topic_code: z.string(),
      concepts: z.array(
        z.object({
          id: z.string(),
          statement: z.string(),
          type: z.enum(["provision", "standard", "formula", "definition", "procedure", "limit"]),
          figures: z.array(z.string()),
          source: z.enum(["statutory_update", "rtp", "outline", "memory"]),
          certainty: z.enum(["sure", "uncertain"]),
          examinable_detail: z.boolean(),
        }),
      ),
      common_mistakes: z.array(z.string()),
    }),
  ),
});

export const QOut = z.object({
  slot_index: z.number().int(),
  stem: z.string(),
  options: z.array(z.string()),
  correct_index: z.number().int(),
  explanation: z.string(),
  calc: z
    .object({
      inputs: z.array(z.object({ name: z.string(), value: z.number() })),
      steps: z.array(z.object({ name: z.string(), expr: z.string() })),
      answer: z.string(),
      unit: z.enum(["INR", "percent", "ratio", "units", "days", "years", "none"]),
      tolerance: z.number(),
    })
    .nullable(),
});
export type QOut = z.infer<typeof QOut>;

export const GenOut = z.object({
  cases: z.array(z.object({ scenario: z.string(), questions: z.array(QOut) })),
  standalone: z.array(QOut),
  skipped: z.array(z.object({ slot_index: z.number().int(), reason: z.string() })),
});
export type GenOut = z.infer<typeof GenOut>;

/** dgen (descriptive writer) output: questions by slot, each split into parts and marking points. */
export const DQOut = z.object({
  slot_index: z.number().int(),
  stem: z.string(),
  parts: z.array(
    z.object({
      label: z.string().nullable(),
      marks: z.number(),
      stem: z.string(),
      answer: z.array(
        z.object({
          text: z.string(),
          marks: z.number(),
          key: z.string(),
          calc: QOut.shape.calc,
        }),
      ),
    }),
  ),
});
export type DQOut = z.infer<typeof DQOut>;

export const DGenOut = z.object({
  questions: z.array(DQOut),
  skipped: z.array(z.object({ slot_index: z.number().int(), reason: z.string() })),
});
export type DGenOut = z.infer<typeof DGenOut>;

import * as z from "zod";

export const Text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const PaperCode = z.enum(["P1", "P2", "P3", "P4", "P5", "P6"]);
export type PaperCode = z.infer<typeof PaperCode>;
export const Attempt = z.string().regex(/^(JAN|MAY|SEP)-\d{4}$/);
export const SectionName = z.enum(["IT", "GST", "FM", "SM"]);
export type SectionName = z.infer<typeof SectionName>;
export const TopicCode = z.string().regex(/^P[1-6]\.C\d{2}(\.\d+)?$/);

/** Papers whose questions must carry a section, and the sections allowed. */
export const PAPER_SECTIONS: Partial<Record<PaperCode, readonly SectionName[]>> = {
  P3: ["IT", "GST"],
  P6: ["FM", "SM"],
};

export const Calc = z.object({
  inputs: z.record(z.string().regex(/^[a-z_][a-z0-9_]*$/), z.number()),
  steps: z.array(z.object({ name: z.string(), expr: Text(1, 300) })).min(1),
  answer: z.string(),
  unit: z.enum(["INR", "percent", "ratio", "units", "days", "years", "none"]),
  tolerance: z.number().nonnegative().default(0.5),
});
export type Calc = z.infer<typeof Calc>;

export const normaliseOption = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export const Question = z
  .object({
    local_id: z.string(),
    topic_code: TopicCode,
    concept: Text(3, 200),
    stem: Text(15, 1200),
    options: z.array(Text(1, 400)).length(4),
    correct_index: z.number().int().min(0).max(3),
    explanation: Text(40, 1500),
    marks: z.union([z.literal(1), z.literal(2)]),
    difficulty: z.enum(["easy", "medium", "hard"]),
    kind: z.enum(["concept", "calculation"]),
    calc: Calc.optional(),
    section: SectionName.optional(),
  })
  .superRefine((q, ctx) => {
    if (new Set(q.options.map(normaliseOption)).size !== 4) {
      ctx.addIssue({ code: "custom", path: ["options"], message: "options must be distinct" });
    }
    if (q.kind === "calculation" && !q.calc) {
      ctx.addIssue({ code: "custom", path: ["calc"], message: "calc required for calculation" });
    }
    const paper = q.topic_code.slice(0, 2) as PaperCode;
    const allowed = PAPER_SECTIONS[paper];
    if (allowed && (!q.section || !allowed.includes(q.section))) {
      ctx.addIssue({
        code: "custom",
        path: ["section"],
        message: `section must be one of ${allowed.join("|")}`,
      });
    }
    if (!allowed && q.section) {
      ctx.addIssue({ code: "custom", path: ["section"], message: `${paper} has no sections` });
    }
  });
export type Question = z.infer<typeof Question>;

export const Case = z
  .object({
    local_id: z.string(),
    section: SectionName.optional(),
    scenario: Text(300, 4000),
    questions: z.array(Question).min(3).max(6),
  })
  .superRefine((c, ctx) => {
    if (c.questions.some((q) => q.section !== c.section)) {
      ctx.addIssue({
        code: "custom",
        path: ["questions"],
        message: "all case questions share the case section",
      });
    }
  });
export type Case = z.infer<typeof Case>;

export const Skipped = z.object({ slot_index: z.number().int().nonnegative(), reason: z.string() });

export const Batch = z.object({
  batch_id: z.string().regex(/^P[1-6]-B\d{3}$/),
  paper: PaperCode,
  attempt: Attempt,
  applicable_from: Attempt,
  applicable_to: Attempt.nullable(),
  blueprint_version: z.number().int(),
  prompt_version: z.string(),
  model: z.string(),
  created_at: z.iso.datetime(),
  cases: z.array(Case),
  standalone: z.array(Question),
  skipped: z.array(Skipped),
});
export type Batch = z.infer<typeof Batch>;

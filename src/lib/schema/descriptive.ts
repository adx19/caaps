import * as z from "zod";
import {
  Attempt,
  Calc,
  PAPER_SECTIONS,
  type PaperCode,
  SectionName,
  Text,
  TopicCode,
} from "./question.ts";

/** Key words and sentences of a model answer are marked ==like this== and shown underlined. */
export function underlined(text: string): { text: string; key: boolean }[] {
  return text
    .split("==")
    .map((t, i) => ({ text: t, key: i % 2 === 1 }))
    .filter((r) => r.text);
}
const keyMarks = (text: string) => text.split("==").length - 1;

const halfMarks = z
  .number()
  .positive()
  .refine((n) => Number.isInteger(n * 2), "marks go in steps of 0.5");

/** One marking point of a model answer: what earns the marks, the marks, and a short marking key. */
export const DPoint = z.object({
  text: Text(3, 3000),
  marks: halfMarks,
  key: Text(1, 200),
  /** Working of a numerical point: code-checked like an MCQ's calc; its value must appear in the text. */
  calc: Calc.optional(),
});
export type DPoint = z.infer<typeof DPoint>;

export const DPart = z.object({
  /** "(a)", "(b)" ... or null when the question has one part. */
  label: z.string().max(10).nullable(),
  marks: halfMarks,
  /** The part's own question text ("" when the question has one part and the stem says it all). */
  stem: z.string().max(4000),
  answer: z.array(DPoint).min(1),
});
export type DPart = z.infer<typeof DPart>;

const sum = (xs: readonly { marks: number }[]) => xs.reduce((s, x) => s + x.marks, 0);

/** A descriptive (Part II) question: stem (text, | pipe tables, may hold a case), parts, model answer by points. */
export const DQuestion = z
  .object({
    local_id: z.string(),
    topic_code: TopicCode,
    concept: Text(3, 200),
    marks: z.number().int().min(1).max(20),
    difficulty: z.enum(["easy", "medium", "hard"]),
    section: SectionName.optional(),
    stem: Text(20, 8000),
    parts: z.array(DPart).min(1).max(6),
  })
  .superRefine((q, ctx) => {
    if (sum(q.parts) !== q.marks)
      ctx.addIssue({
        code: "custom",
        path: ["parts"],
        message: `parts add up to ${sum(q.parts)}, not ${q.marks}`,
      });
    q.parts.forEach((p, i) => {
      if (sum(p.answer) !== p.marks)
        ctx.addIssue({
          code: "custom",
          path: ["parts", i, "answer"],
          message: `points add up to ${sum(p.answer)}, not ${p.marks}`,
        });
      const marks = p.answer.map((a) => keyMarks(a.text));
      if (marks.some((n) => n % 2 === 1) || marks.every((n) => n === 0))
        ctx.addIssue({
          code: "custom",
          path: ["parts", i, "answer"],
          message: "each part needs ==key words== underlined, with every == closed",
        });
    });
    const paper = q.topic_code.slice(0, 2) as PaperCode;
    const allowed = PAPER_SECTIONS[paper];
    if (allowed ? !q.section || !allowed.includes(q.section) : q.section)
      ctx.addIssue({
        code: "custom",
        path: ["section"],
        message: allowed
          ? `section must be one of ${allowed.join("|")}`
          : `${paper} has no sections`,
      });
  });
export type DQuestion = z.infer<typeof DQuestion>;

/** A batch of descriptive questions (written by Claude in this format, model "claude"). */
export const DBatch = z.object({
  batch_id: z.string().regex(/^P[1-6]-D\d{3}$/),
  paper: z.enum(["P1", "P2", "P3", "P4", "P5", "P6"]),
  attempt: Attempt,
  applicable_from: Attempt,
  applicable_to: Attempt.nullable(),
  prompt_version: z.string(),
  model: z.string(),
  created_at: z.iso.datetime(),
  questions: z.array(DQuestion).min(1),
});
export type DBatch = z.infer<typeof DBatch>;

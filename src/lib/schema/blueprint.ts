import * as z from "zod";
import { Attempt, PaperCode, SectionName } from "./question.ts";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export const Blueprint = z
  .object({
    paper: PaperCode,
    attempt: Attempt,
    version: z.number().int(),
    total_questions: z.literal(23),
    total_marks: z.literal(30),
    minutes: z.literal(54),
    marks_mix: z.object({ one: z.literal(16), two: z.literal(7) }),
    cases: z.object({ min: z.number().int().nonnegative(), max: z.number().int().nonnegative() }),
    case_size: z.object({ min: z.number().int().min(3), max: z.number().int().max(6) }),
    sections: z
      .array(
        z.object({
          name: SectionName,
          questions: z.number().int().nonnegative(),
          marks: z.number().int().nonnegative(),
        }),
      )
      .optional(),
    topic_weights: z.array(
      z.object({
        topic_code: z.string(),
        weight: z.number().min(0).max(1),
        min_q: z.number().int().optional(),
        max_q: z.number().int().optional(),
      }),
    ),
    difficulty_mix: z.object({ easy: z.number(), medium: z.number(), hard: z.number() }),
    calc_share: z.number().min(0).max(1),
  })
  .superRefine((b, ctx) => {
    const w = b.topic_weights.reduce((s, t) => s + t.weight, 0);
    if (b.topic_weights.length && !close(w, 1)) {
      ctx.addIssue({
        code: "custom",
        path: ["topic_weights"],
        message: `weights sum to ${w}, not 1`,
      });
    }
    const d = b.difficulty_mix;
    if (!close(d.easy + d.medium + d.hard, 1)) {
      ctx.addIssue({
        code: "custom",
        path: ["difficulty_mix"],
        message: "difficulty mix must sum to 1",
      });
    }
    if (b.cases.min > b.cases.max) {
      ctx.addIssue({ code: "custom", path: ["cases"], message: "cases.min > cases.max" });
    }
    if (b.case_size.min > b.case_size.max) {
      ctx.addIssue({
        code: "custom",
        path: ["case_size"],
        message: "case_size.min > case_size.max",
      });
    }
    if (b.sections) {
      const q = b.sections.reduce((s, x) => s + x.questions, 0);
      const m = b.sections.reduce((s, x) => s + x.marks, 0);
      if (q !== 23 || m !== 30) {
        ctx.addIssue({
          code: "custom",
          path: ["sections"],
          message: `sections total ${q} Qs / ${m} marks, need 23 / 30`,
        });
      }
    }
  });
export type Blueprint = z.infer<typeof Blueprint>;

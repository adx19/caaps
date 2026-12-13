import * as z from "zod";

/** Rows the app reads from Supabase, validated where they enter. */
export const PaperRow = z.object({ code: z.string(), name: z.string() });
export const MockRow = z.object({ id: z.guid(), number: z.number().int(), title: z.string() });
export const AttemptRow = z.object({
  id: z.guid(),
  mock_id: z.guid().nullable(),
  paper: z.string(),
  started_at: z.string(),
  deadline_at: z.string().nullable(),
  submitted_at: z.string().nullable(),
  submit_reason: z.enum(["user", "deadline"]).nullable(),
  score: z.number().nullable(),
  max_score: z.number(),
});
export type AttemptRow = z.infer<typeof AttemptRow>;
export const AttemptItemRow = z.object({
  position: z.number().int(),
  question_id: z.guid(),
  chosen: z.number().int().min(0).max(3).nullable(),
  marked_for_review: z.boolean(),
});
export type AttemptItemRow = z.infer<typeof AttemptItemRow>;
export const StudentQuestionRow = z.object({
  id: z.guid(),
  case_id: z.guid().nullable(),
  stem: z.string(),
  options: z.array(z.string()).length(4),
  marks: z.number().int(),
  status: z.string(),
});
export type StudentQuestionRow = z.infer<typeof StudentQuestionRow>;
export const StudentCaseRow = z.object({ id: z.guid(), scenario: z.string() });
export type StudentCaseRow = z.infer<typeof StudentCaseRow>;

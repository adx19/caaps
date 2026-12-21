import * as z from "zod";
import { Working } from "../working.ts";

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

/** Results page: the student's own submitted attempt. */
export const ReviewItemRow = AttemptItemRow.omit({ marked_for_review: true }).extend({
  correct: z.boolean().nullable(),
  marks: z.number().int().nullable(),
});
export const ReviewQuestionRow = StudentQuestionRow.extend({ topic_code: z.string() });
export const ReviewKeyRow = z.object({
  position: z.number().int(),
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string(),
  calc: Working,
});
/** Practice: the key and explanation of one answered question (answer_practice, practice_review). */
export const PracticeKeyRow = z.object({
  chosen: z.number().int().min(0).max(3),
  correct_index: z.number().int().min(0).max(3),
  explanation: z.string(),
  calc: Working,
});
export type PracticeKeyRow = z.infer<typeof PracticeKeyRow>;
export const TopicTitleRow = z.object({ code: z.string(), title: z.string() });

/** "Report this question" form, checked in the server action. */
export const REPORT_REASONS = {
  wrong_key: "Wrong key",
  unclear: "Unclear",
  outdated_law: "Outdated law",
  typo: "Typo",
  other: "Other",
} as const;
export const ReportForm = z.object({
  reason: z.enum(Object.keys(REPORT_REASONS) as [keyof typeof REPORT_REASONS]),
  note: z.string().trim().max(500).optional(),
});

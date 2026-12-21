import * as z from "zod";
import { Working } from "../working.ts";
import { DPart, DPoint } from "./descriptive.ts";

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
  mode: z.enum(["mock", "practice", "dpractice"]),
  /** A full-paper mock: Part II joins the MCQs. */
  part2: z.boolean(),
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

/** Descriptive (Part II) questions of an attempt. The model answer comes only from dquestion_review. */
export const DItemRow = z.object({
  position: z.number().int(),
  dquestion_id: z.guid(),
  typed: z.string(),
  revealed_at: z.string().nullable(),
  ticks: z.array(z.string()),
  self_marks: z.number().nullable(),
  /** In a full-paper mock: the Part II question and sub-part ("(a)") this item is. */
  question_no: z.number().int().nullable(),
  label: z.string().nullable(),
});
export type DItemRow = z.infer<typeof DItemRow>;
export const StudentDQuestionRow = z.object({
  id: z.guid(),
  section: z.string().nullable(),
  marks: z.number().int(),
  stem: z.string(),
  parts: z.array(z.object({ label: z.string().nullable(), marks: z.number(), stem: z.string() })),
});
export type StudentDQuestionRow = z.infer<typeof StudentDQuestionRow>;
export const ModelAnswer = z.array(DPart);
export type ModelAnswer = z.infer<typeof ModelAnswer>;
export const DReviewRow = z.object({ position: z.number().int(), parts: ModelAnswer });
export const DChapterRow = z.object({
  chapter: z.string(),
  title: z.string(),
  questions: z.number().int(),
});

/** One entry of My error log (view my_error_log). */
export const ErrorLogRow = z.object({
  id: z.guid(),
  kind: z.enum(["mcq", "descriptive", "ai_feedback"]),
  created_at: z.string(),
  revised_at: z.string().nullable(),
  paper: z.string(),
  mode: z.enum(["mock", "practice", "dpractice"]),
  topic_code: z.string().nullable(),
  stem: z.string().nullable(),
  options: z.array(z.string()).length(4).nullable(),
  chosen: z.number().int().min(0).max(3).nullable(),
  correct_index: z.number().int().min(0).max(3).nullable(),
  explanation: z.string().nullable(),
  calc: Working,
  part: DPart.omit({ answer: true }).nullable(),
  point: DPoint.nullable(),
  note: z.string().nullable(),
});
export type ErrorLogRow = z.infer<typeof ErrorLogRow>;

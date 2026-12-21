import type { Metadata } from "next";
import { Tinos } from "next/font/google";
import { notFound, redirect } from "next/navigation";
import * as z from "zod";
import { FeedbackResult } from "../../../lib/feedback.ts";
import { AttemptRow, DItemRow, DReviewRow, StudentDQuestionRow } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { Writer, type WriterItem } from "./writer.tsx";

/** Tinos (Apache License 2.0): the answer booklet's face, on descriptive pages only. */
const tinos = Tinos({ weight: ["400", "700"], subsets: ["latin"], variable: "--font-tinos" });

export const metadata: Metadata = { title: "Answer writing" };

export default async function Write({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: a } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!a) notFound();
  const attempt = AttemptRow.parse(a);
  if (attempt.mode === "practice") redirect(`/practice/${id}`);
  if (attempt.mode === "mock" && !attempt.part2) redirect(`/attempts/${id}`);
  const open =
    attempt.mode === "mock" &&
    !attempt.submitted_at &&
    attempt.deadline_at !== null &&
    Date.parse(attempt.deadline_at) > Date.now();
  // Past the deadline but not submitted yet: the results page submits it.
  if (attempt.mode === "mock" && !attempt.submitted_at && !open) redirect(`/results/${id}`);

  const [{ data: i }, { data: q }, { data: r }] = await Promise.all([
    supabase
      .from("attempt_ditems")
      .select("position, dquestion_id, typed, revealed_at, ticks, self_marks, question_no, label")
      .eq("attempt_id", id)
      .order("position"),
    supabase.from("student_dquestions").select("id, section, marks, stem, parts"),
    supabase.from("dquestion_review").select("position, parts").eq("attempt_id", id),
  ]);
  const feedback = attempt.mode === "dpractice" ? await feedbackState(supabase, id) : undefined;
  const questions = new Map(
    z
      .array(StudentDQuestionRow)
      .parse(q ?? [])
      .map((x) => [x.id, x]),
  );
  const answers = new Map(
    z
      .array(DReviewRow)
      .parse(r ?? [])
      .map((x) => [x.position, x.parts]),
  );
  const items: WriterItem[] = z
    .array(DItemRow)
    .parse(i ?? [])
    .flatMap((it) => {
      const question = questions.get(it.dquestion_id);
      return question ? [{ ...it, question, answer: answers.get(it.position) ?? null }] : [];
    });

  return (
    <div className={`${tinos.variable} doc-page`}>
      <Writer
        attemptId={id}
        paper={attempt.paper}
        mode={attempt.mode === "dpractice" ? "practice" : open ? "mock" : "marking"}
        deadline={attempt.deadline_at ? Date.parse(attempt.deadline_at) : null}
        serverNow={Date.now()}
        items={items}
        feedback={feedback}
      />
    </div>
  );
}

/** AI feedback in practice: whether the student agreed, uploads left today, the latest feedback per question. */
async function feedbackState(
  supabase: Awaited<ReturnType<typeof supabaseServer>>,
  attempt: string,
) {
  const [{ data: c }, { data: left }, { data: f }] = await Promise.all([
    supabase.from("ai_feedback_consents").select("user_id").maybeSingle(),
    supabase.rpc("feedback_left"),
    supabase
      .from("ai_feedback")
      .select("position, result")
      .eq("attempt_id", attempt)
      .eq("status", "done")
      .order("created_at"),
  ]);
  const results: Record<number, FeedbackResult> = {};
  for (const row of z
    .array(z.object({ position: z.number().int(), result: FeedbackResult }))
    .parse(f ?? []))
    results[row.position] = row.result;
  return { agreed: c !== null, left: z.number().int().catch(0).parse(left), results };
}

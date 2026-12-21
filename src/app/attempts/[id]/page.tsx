import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import * as z from "zod";
import {
  AttemptItemRow,
  AttemptRow,
  StudentCaseRow,
  StudentQuestionRow,
} from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { MockRunner } from "./mock-runner.tsx";

export const metadata: Metadata = { title: "Mock" };

export default async function Attempt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: a } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!a) notFound();
  const attempt = AttemptRow.parse(a);
  if (!attempt.mock_id) redirect(`/practice/${id}`);
  if (attempt.submitted_at || !attempt.deadline_at || Date.parse(attempt.deadline_at) <= Date.now())
    redirect(`/results/${id}`);

  const [{ data: i }, { data: q }, { data: c }] = await Promise.all([
    supabase
      .from("attempt_items")
      .select("position, question_id, chosen, marked_for_review")
      .eq("attempt_id", id)
      .order("position"),
    supabase.from("student_questions").select("id, case_id, stem, options, marks, status"),
    supabase.from("student_cases").select("id, scenario"),
  ]);
  const items = z.array(AttemptItemRow).parse(i ?? []);
  const wanted = new Set(items.map((x) => x.question_id));
  const questions = z
    .array(StudentQuestionRow)
    .parse(q ?? [])
    .filter((x) => wanted.has(x.id));
  const caseIds = new Set(questions.map((x) => x.case_id));
  const cases = z
    .array(StudentCaseRow)
    .parse(c ?? [])
    .filter((x) => caseIds.has(x.id));

  return (
    <MockRunner
      attemptId={id}
      deadline={Date.parse(attempt.deadline_at)}
      serverNow={Date.now()}
      items={items}
      questions={questions}
      cases={cases}
      part2={attempt.part2}
    />
  );
}

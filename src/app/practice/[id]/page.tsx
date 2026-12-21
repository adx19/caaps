import type { Metadata } from "next";
import { notFound } from "next/navigation";
import * as z from "zod";
import {
  AttemptRow,
  PracticeKeyRow,
  StudentCaseRow,
  StudentQuestionRow,
} from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { PracticeRunner } from "./practice-runner.tsx";

export const metadata: Metadata = { title: "Practice" };

const ItemRow = z.object({ position: z.number().int(), question_id: z.guid() });

export default async function Practice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data: a } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!a) notFound();
  const attempt = AttemptRow.parse(a);
  if (attempt.mock_id) notFound();

  // Keys and explanations come only from practice_review: the questions this student has answered.
  const [{ data: i }, { data: q }, { data: c }, { data: k }, { data: r }] = await Promise.all([
    supabase
      .from("attempt_items")
      .select("position, question_id")
      .eq("attempt_id", id)
      .order("position"),
    supabase.from("student_questions").select("id, case_id, stem, options, marks, status"),
    supabase.from("student_cases").select("id, scenario"),
    supabase
      .from("practice_review")
      .select("position, chosen, correct_index, explanation, calc")
      .eq("attempt_id", id),
    supabase.from("question_reports").select("question_id"),
  ]);
  const items = z.array(ItemRow).parse(i ?? []);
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
  const revealed = z
    .array(PracticeKeyRow.extend({ position: z.number().int() }))
    .parse(k ?? [])
    .map(({ position, ...key }) => [position, key] as [number, PracticeKeyRow]);
  const reported = z
    .array(z.object({ question_id: z.guid() }))
    .parse(r ?? [])
    .map((x) => x.question_id);

  return (
    <>
      <h1>{attempt.paper} practice</h1>
      <PracticeRunner
        attemptId={id}
        paper={attempt.paper}
        startedAt={Date.parse(attempt.started_at)}
        serverNow={Date.now()}
        items={items}
        questions={questions}
        cases={cases}
        revealed={revealed}
        reported={reported}
      />
    </>
  );
}

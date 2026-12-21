import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { part2Total } from "../../../lib/descriptive.ts";
import { arrange } from "../../../lib/mock.ts";
import { topicAccuracy } from "../../../lib/results.ts";
import {
  AttemptRow,
  DItemRow,
  REPORT_REASONS,
  ReviewItemRow,
  ReviewKeyRow,
  ReviewQuestionRow,
  StudentCaseRow,
  StudentDQuestionRow,
  TopicTitleRow,
} from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { reportQuestion } from "./actions.ts";
import { AnswerMarks, markClass } from "../../answer-marks.tsx";
import { WorkingTable } from "../../working-table.tsx";
import { Motif } from "../../motif.tsx";

const LETTERS = ["A", "B", "C", "D"] as const;

export const metadata: Metadata = { title: "CAAPS score" };

export default async function Result({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  let a = AttemptRow.parse(data);
  // Practice is never scored, so it has no result page.
  if (!a.mock_id) notFound();
  // Past the deadline but pg_cron has not run yet (it runs every minute): submit now.
  if (!a.submitted_at && a.deadline_at && Date.parse(a.deadline_at) <= Date.now()) {
    await supabase.rpc("submit_attempt", { p_attempt: id });
    const again = await supabase.from("attempts").select("*").eq("id", id).single();
    a = AttemptRow.parse(again.data);
  }
  if (!a.submitted_at || a.score === null)
    return (
      <>
        <Motif kind="t-account" />
        <h1>Not submitted yet</h1>
        <p>
          <Link href={`/attempts/${id}`}>Back to the mock</Link>
        </p>
      </>
    );

  const [{ data: i }, { data: q }, { data: c }, { data: k }, { data: t }, { data: r }] =
    await Promise.all([
      supabase
        .from("attempt_items")
        .select("position, question_id, chosen, correct, marks")
        .eq("attempt_id", id)
        .order("position"),
      supabase
        .from("student_questions")
        .select("id, case_id, topic_code, stem, options, marks, status"),
      supabase.from("student_cases").select("id, scenario"),
      supabase
        .from("student_review")
        .select("position, correct_index, explanation, calc")
        .eq("attempt_id", id),
      supabase.from("topics").select("code, title").eq("paper", a.paper),
      supabase.from("question_reports").select("question_id"),
    ]);
  const items = z.array(ReviewItemRow).parse(i ?? []);
  const questions = z.array(ReviewQuestionRow).parse(q ?? []);
  const qById = new Map(questions.map((x) => [x.id, x]));
  const caseById = new Map(
    z
      .array(StudentCaseRow)
      .parse(c ?? [])
      .map((x) => [x.id, x.scenario]),
  );
  const keys = new Map(
    z
      .array(ReviewKeyRow)
      .parse(k ?? [])
      .map((x) => [x.position, x]),
  );
  const topics = topicAccuracy(items, questions, z.array(TopicTitleRow).parse(t ?? []));
  const reported = new Set(
    z
      .array(z.object({ question_id: z.guid() }))
      .parse(r ?? [])
      .map((x) => x.question_id),
  );
  // A full-paper mock: Part II is self-marked; ICAI's choice rule decides which questions count.
  let part2: ReturnType<typeof part2Total> | null = null;
  if (a.part2) {
    const [{ data: di }, { data: dq }] = await Promise.all([
      supabase
        .from("attempt_ditems")
        .select("position, dquestion_id, typed, revealed_at, ticks, self_marks, question_no, label")
        .eq("attempt_id", id)
        .order("position"),
      supabase.from("student_dquestions").select("id, section, marks, stem, parts"),
    ]);
    const dById = new Map(
      z
        .array(StudentDQuestionRow)
        .parse(dq ?? [])
        .map((x) => [x.id, x]),
    );
    part2 = part2Total(
      z
        .array(DItemRow)
        .parse(di ?? [])
        .flatMap((x) => {
          const d = dById.get(x.dquestion_id);
          return d
            ? [
                {
                  marks: d.marks,
                  section: d.section,
                  self_marks: x.self_marks,
                  question_no: x.question_no,
                },
              ]
            : [];
        }),
    );
  }
  const minutes = Math.round((Date.parse(a.submitted_at) - Date.parse(a.started_at)) / 60_000);
  // 23 or 180 minutes (54 for attempts before 22 Dec 2026), the timer the student chose for this mock.
  const limit = a.deadline_at
    ? Math.round((Date.parse(a.deadline_at) - Date.parse(a.started_at)) / 60_000)
    : minutes;

  return (
    <>
      <Motif kind="t-account" />
      <h1>CAAPS score</h1>
      <p className="score figures">
        {a.score} / {a.max_score} ({Math.round((a.score / a.max_score) * 100)}%)
      </p>
      <p className="figures">
        Time used: {Math.min(minutes, limit)} of {limit} min
        {a.submit_reason === "deadline" ? " (submitted at the time limit)" : ""}
      </p>
      {part2 && (
        <section aria-labelledby="full-paper" className="full-paper">
          <h2 id="full-paper">Full paper</h2>
          <p className="figures">
            Part I: {a.score} / {a.max_score}
          </p>
          <p className="figures">
            Part II: {part2.scored} / {part2.max}
            {part2.unmarked
              ? ` (${part2.unmarked} ${part2.unmarked === 1 ? "question" : "questions"} not marked yet)`
              : ""}
          </p>
          <p className="figures">
            Total: {a.score + part2.scored} / {a.max_score + part2.max}
          </p>
          <p>
            Part II counts your compulsory questions and your best answers among the rest, as in the
            exam. <Link href={`/write/${id}`}>Mark Part II</Link>
          </p>
        </section>
      )}

      <h2>Topic accuracy</h2>
      <table className="ledger">
        <thead>
          <tr>
            <th scope="col">Chapter</th>
            <th scope="col">Correct</th>
            <th scope="col">Answered</th>
            <th scope="col">Accuracy</th>
          </tr>
        </thead>
        <tbody>
          {topics.map((row) => (
            <tr key={row.chapter}>
              <th scope="row">{row.title}</th>
              <td className="figures">{row.correct}</td>
              <td className="figures">{row.answered}</td>
              <td className="figures">
                {row.answered ? `${Math.round((row.correct / row.answered) * 100)}%` : "-"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Your answers</h2>
      <ol className="review-list">
        {arrange(items, questions).map((it) => {
          const question = qById.get(it.question_id);
          const key = keys.get(it.position);
          if (!question || !key) return null;
          const outcome =
            it.chosen === null
              ? "Not answered"
              : it.chosen === key.correct_index
                ? "Correct"
                : "Wrong";
          return (
            <li key={it.position}>
              <article className="review">
                {it.showCase && (
                  <section className="case" aria-label="Case scenario">
                    {caseById
                      .get(it.showCase)
                      ?.split("\n")
                      .map((line, n) => (
                        <p key={n}>{line}</p>
                      ))}
                  </section>
                )}
                <p className="q-meta figures">
                  Question {it.position} · {question.marks} mark{question.marks === 2 ? "s" : ""}
                  {question.status !== "approved" && <span className="badge">Unreviewed</span>}
                </p>
                <p>{question.stem}</p>
                <ul className="review-options">
                  {question.options.map((o, n) => (
                    <li key={n} className={markClass(n === key.correct_index, n === it.chosen)}>
                      <span className="figures">{LETTERS[n]}</span> {o}
                      <AnswerMarks isKey={n === key.correct_index} isChosen={n === it.chosen} />
                    </li>
                  ))}
                </ul>
                <p
                  className={`outcome outcome-${outcome === "Not answered" ? "none" : outcome.toLowerCase()}`}
                >
                  {outcome}
                  {question.status === "retired" && " (withdrawn: full marks to everyone)"}
                </p>
                <p>{key.explanation}</p>
                <WorkingTable calc={key.calc} />
                {reported.has(question.id) ? (
                  <p>You reported this question.</p>
                ) : (
                  <details>
                    <summary>Report this question</summary>
                    <form action={reportQuestion.bind(null, id, it.position)}>
                      <fieldset>
                        <legend>Reason</legend>
                        {Object.entries(REPORT_REASONS).map(([value, label]) => (
                          <label key={value} className="option">
                            <input type="radio" name="reason" value={value} required /> {label}
                          </label>
                        ))}
                      </fieldset>
                      <label className="field">
                        Note (optional)
                        <textarea name="note" maxLength={500} rows={3} />
                      </label>
                      <button type="submit" className="button">
                        Send report
                      </button>
                    </form>
                  </details>
                )}
              </article>
            </li>
          );
        })}
      </ol>

      <p>
        <Link href={`/papers/${a.paper}`}>Back to {a.paper} mocks</Link>
      </p>
    </>
  );
}

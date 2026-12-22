import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { DChapterRow, MockRow, PaperRow } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { startDPractice, startPractice, takeMock } from "./actions.ts";
import { Motif } from "../../motif.tsx";
import { SignInPrompt } from "../../sign-in-prompt.tsx";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ paper: string }>;
}): Promise<Metadata> {
  const { paper } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("papers")
    .select("code, name")
    .eq("code", paper)
    .maybeSingle();
  const p = PaperRow.safeParse(data);
  return { title: p.success ? `${p.data.code}: ${p.data.name}` : "Paper not found" };
}

/** Timers the student picks from for "Take mock": exam pace, relaxed or the full paper. */
const TIMERS = [
  { value: "23", label: "23 min (exam pace)" },
  { value: "180", label: "180 min (relaxed)" },
  { value: "full", label: "Full paper: 180 min" },
] as const;

export default async function Paper({
  params,
  searchParams,
}: {
  params: Promise<{ paper: string }>;
  searchParams: Promise<{ mock?: string; practice?: string; write?: string }>;
}) {
  const { paper } = await params;
  const { mock, practice, write } = await searchParams;
  const supabase = await supabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  const { data: p } = await supabase
    .from("papers")
    .select("code, name")
    .eq("code", paper)
    .maybeSingle();
  if (!p) notFound();
  const info = PaperRow.parse(p);
  if (!claims?.claims)
    return (
      <>
        <Motif kind="ledger" />
        <h1>
          {info.code}: {info.name}
        </h1>
        <SignInPrompt>Sign in with Google to take a mock.</SignInPrompt>
      </>
    );

  const [{ data: m }, { data: a }, { data: h }, { data: d }, { data: ch }, { data: l }] =
    await Promise.all([
      supabase.from("mocks").select("id, number, title, owner").eq("paper", paper).order("number"),
      supabase
        .from("attempts")
        .select("id, mock_id, mode, submitted_at, deadline_at")
        .eq("paper", paper),
      supabase.from("paused_mocks").select("mock_id"),
      supabase.from("mock_ditems").select("mock_id"),
      supabase
        .from("dquestion_chapters")
        .select("chapter, title, questions")
        .eq("paper", paper)
        .order("chapter"),
      supabase.from("my_mock_labels").select("mock_id, title").eq("paper", paper),
    ]);
  const full = new Set(
    z
      .array(z.object({ mock_id: z.guid() }))
      .parse(d ?? [])
      .map((x) => x.mock_id),
  );
  const chapters = z.array(DChapterRow).parse(ch ?? []);
  const mocks = z.array(MockRow.extend({ owner: z.guid().nullable() })).parse(m ?? []);
  const attempts = z
    .array(
      z.object({
        id: z.guid(),
        mock_id: z.guid().nullable(),
        mode: z.string(),
        submitted_at: z.string().nullable(),
        deadline_at: z.string().nullable(),
      }),
    )
    .parse(a ?? []);
  // Each student's mocks are numbered in the order they took them (my_mock_labels), never one number twice.
  const labels = z.array(z.object({ mock_id: z.guid(), title: z.string() })).parse(l ?? []);
  const titleOf = (id: string | null) => labels.find((x) => x.mock_id === id)?.title ?? "your mock";
  const now = Date.now();
  const open = attempts.find(
    (x) =>
      x.mode === "mock" &&
      !x.submitted_at &&
      x.deadline_at !== null &&
      Date.parse(x.deadline_at) > now,
  );
  const named = mocks.filter((x) => x.owner === null);
  const paused = new Set(
    z
      .array(z.object({ mock_id: z.guid() }))
      .parse(h ?? [])
      .map((x) => x.mock_id),
  );
  // What "Take mock" serves next: the first untaken, unpaused named mock, else a new one built for the student.
  const next = named.find((x) => !paused.has(x.id) && !attempts.some((y) => y.mock_id === x.id));
  const fullReady = full.size > 0 || chapters.length > 0;

  return (
    <>
      <Motif kind="ledger" />
      <h1>
        {info.code}: {info.name}
      </h1>
      <p>
        Each mock: 23 questions, 30 marks, no negative marking. Take it in 23 minutes (exam pace) or
        180 minutes (relaxed); the CAAPS score is worked out the same way.
      </p>
      {open ? (
        <div className="q-actions">
          <p role="status">In progress: {titleOf(open.mock_id)}</p>
          <Link href={`/attempts/${open.id}`} className="button">
            Resume
          </Link>
        </div>
      ) : named.length ? (
        <form action={takeMock.bind(null, paper)} className="take-mock">
          <fieldset>
            <legend>Timer</legend>
            {TIMERS.filter((t) => t.value !== "full" || fullReady).map((t) => (
              <label key={t.value} className="option option-inline">
                <input
                  type="radio"
                  name="timer"
                  value={t.value}
                  defaultChecked={t.value === "23"}
                />{" "}
                {t.label}
              </label>
            ))}
          </fieldset>
          <p>
            Next:{" "}
            {next
              ? `${paper} Mock ${labels.length + 1}`
              : "a new mock, from questions you have not taken first"}
          </p>
          <button type="submit" className="button">
            Take mock
          </button>
        </form>
      ) : (
        <p>Mocks for this paper are being prepared.</p>
      )}
      {mock === "none" && (
        <p role="status">
          There are not enough questions for a new mock yet. Try again in a few days.
        </p>
      )}
      {mock === "nofull" && (
        <p role="status">
          There are not enough descriptive questions for a new full paper yet. Try the 23 or 180
          minute mock.
        </p>
      )}{" "}
      <h2>Practice</h2>
      <p>
        Questions one at a time, with the key and explanation after each answer. No time limit. Not
        counted in your CAAPS score or Your ledger.
      </p>
      <form action={startPractice.bind(null, paper)}>
        <label className="option option-inline">
          <input type="checkbox" name="cases" /> Case scenarios only
        </label>
        <div className="q-actions">
          {[10, 25, 50].map((n) => (
            <button key={n} type="submit" name="count" value={n} className="button button-quiet">
              Practise {n} questions
            </button>
          ))}
        </div>
      </form>
      {practice === "none" && (
        <p role="status">Practice questions for this paper are being prepared.</p>
      )}
      {practice === "nocases" && (
        <p role="status">Case scenarios for this paper are being prepared.</p>
      )}
      <h2>Answer writing practice</h2>
      <p>
        Descriptive questions like Part II of the exam, by chapter. Write in your own answer booklet
        (typing is optional), then show the model answer and tick the points you earned.
      </p>
      {chapters.length ? (
        <ul className="mock-list">
          {chapters.map((c) => (
            <li key={c.chapter}>
              <span>{c.title}</span>
              <form action={startDPractice.bind(null, paper, c.chapter)}>
                <button
                  type="submit"
                  className="button button-quiet"
                  aria-label={`Write answers: ${c.title}`}
                >
                  Write answers
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p>Descriptive questions for this paper are being prepared.</p>
      )}
      {write === "none" && (
        <p role="status">Descriptive questions for this chapter are being prepared.</p>
      )}
      <p>
        <Link href="/papers">All papers</Link>
      </p>
    </>
  );
}

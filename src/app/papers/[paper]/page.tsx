import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as z from "zod";
import { DChapterRow, MockRow, PaperRow } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import {
  startDPractice,
  startFullMock,
  startMock,
  startPractice,
  startRandomMock,
} from "./actions.ts";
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

/** Mock timers the student picks from: exam pace or relaxed. */
const TIMERS = [23, 180] as const;

export default async function Paper({
  params,
  searchParams,
}: {
  params: Promise<{ paper: string }>;
  searchParams: Promise<{ random?: string; practice?: string; write?: string }>;
}) {
  const { paper } = await params;
  const { random, practice, write } = await searchParams;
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

  const [{ data: m }, { data: a }, { data: h }, { data: d }, { data: ch }] = await Promise.all([
    supabase.from("mocks").select("id, number, title").eq("paper", paper).order("number"),
    supabase.from("attempts").select("id, mock_id, submitted_at").eq("paper", paper),
    supabase.from("paused_mocks").select("mock_id"),
    supabase.from("mock_ditems").select("mock_id"),
    supabase
      .from("dquestion_chapters")
      .select("chapter, title, questions")
      .eq("paper", paper)
      .order("chapter"),
  ]);
  const full = new Set(
    z
      .array(z.object({ mock_id: z.guid() }))
      .parse(d ?? [])
      .map((x) => x.mock_id),
  );
  const chapters = z.array(DChapterRow).parse(ch ?? []);
  const mocks = z.array(MockRow).parse(m ?? []);
  const attempts = z
    .array(
      z.object({ id: z.guid(), mock_id: z.guid().nullable(), submitted_at: z.string().nullable() }),
    )
    .parse(a ?? []);
  const status = (id: string) =>
    attempts.some((x) => x.mock_id === id && !x.submitted_at)
      ? "In progress"
      : attempts.some((x) => x.mock_id === id)
        ? "Taken"
        : null;
  const paused = new Set(
    z
      .array(z.object({ mock_id: z.guid() }))
      .parse(h ?? [])
      .map((x) => x.mock_id),
  );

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
      {mocks.length ? (
        <>
          <form action={startRandomMock.bind(null, paper)} className="q-actions">
            {TIMERS.map((t) => (
              <button key={t} type="submit" name="minutes" value={t} className="button">
                Random mock: {t} min
              </button>
            ))}
          </form>
          {random === "none" && <p role="status">You have taken every mock for this paper.</p>}
          {random === "paused" && (
            <p role="status">
              The mocks you have not taken are paused while reported questions are checked.
            </p>
          )}
          <ul className="mock-list">
            {mocks.map((mock) => (
              <li key={mock.id}>
                <span>{mock.title}</span>
                {status(mock.id) && <span className="mock-status">{status(mock.id)}</span>}
                {paused.has(mock.id) && status(mock.id) !== "In progress" ? (
                  <span className="mock-status">Paused: a reported question is being checked.</span>
                ) : (
                  <div className="q-actions">
                    <form action={startMock.bind(null, mock.id)} className="q-actions">
                      {status(mock.id) === "In progress" ? (
                        <button type="submit" className="button button-quiet">
                          Resume
                        </button>
                      ) : (
                        TIMERS.map((t) => (
                          <button
                            key={t}
                            type="submit"
                            name="minutes"
                            value={t}
                            className="button button-quiet"
                            aria-label={`Start: ${t} min, ${mock.title}`}
                          >
                            Start: {t} min
                          </button>
                        ))
                      )}
                    </form>
                    {full.has(mock.id) && status(mock.id) !== "In progress" && (
                      <form action={startFullMock.bind(null, mock.id)}>
                        <button
                          type="submit"
                          className="button button-quiet"
                          aria-label={`Full paper: 180 min, ${mock.title}`}
                        >
                          Full paper: 180 min
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>Mocks for this paper are being prepared.</p>
      )}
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

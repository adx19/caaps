import Link from "next/link";
import * as z from "zod";
import { supabaseServer } from "../lib/supabase/server.ts";
import { Motif } from "./motif.tsx";

const PAPERS = [
  { code: "P1", name: "Advanced Accounting" },
  { code: "P2", name: "Corporate and Other Laws" },
  { code: "P3", name: "Taxation" },
] as const;

const Counts = z.array(z.object({ paper: z.string(), ready: z.number().int() }));

const Tick = () => (
  <svg className="tick" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <path d="M3 11 l5 5 l9 -12" />
  </svg>
);

/** Live mocks per paper (absent for a paper not loaded yet). Counts are public; a failed read shows "Being prepared". */
async function mockCounts() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("paper_mock_counts").select("paper, ready");
  if (error) {
    console.error(`paper_mock_counts: ${error.message}`);
    return new Map<string, number>();
  }
  return new Map(Counts.parse(data ?? []).map((c) => [c.paper, c.ready]));
}

export default async function Home() {
  const counts = await mockCounts();
  return (
    <div className="home">
      <Motif kind="balance-sheet" float />

      <section className="hero" aria-labelledby="home-title">
        <div>
          <h1 id="home-title">Free mock tests for CA Intermediate Group I</h1>
          <p>
            Timed MCQ mocks for Advanced Accounting, Corporate and Other Laws, and Taxation. Each
            mock: 23 questions, 30 marks, 54 minutes. No negative marking.
          </p>
          <p>
            <Link href="/papers" className="button">
              Choose a paper
            </Link>
          </p>
        </div>

        <aside className="sample" aria-label="Sample question">
          <p className="sample-head">
            <span className="tag">Sample</span>
            <span className="figures">Question 7 · 2 marks</span>
          </p>
          <p className="sample-case">
            Case: Meera Traders buys goods for <span className="figures">₹2,40,000</span> and sells
            three-quarters of them for <span className="figures">₹2,10,000</span>.
          </p>
          <p className="sample-stem">What is the gross profit on the goods sold?</p>
          <ul className="sample-options">
            <li className="sample-key">
              <span className="figures">A</span> <span className="figures">₹30,000</span>
              <span className="tag tag-key">Key</span>
              <Tick />
            </li>
            <li>
              <span className="figures">B</span> <span className="figures">₹60,000</span>
            </li>
            <li>
              <span className="figures">C</span> <span className="figures">₹1,80,000</span>
            </li>
            <li>
              <span className="figures">D</span> Nil
            </li>
          </ul>
          <p className="sample-total">
            <span>CAAPS score</span>
            <span className="figures">21 / 30</span>
          </p>
        </aside>
      </section>

      <section aria-labelledby="papers-title">
        <h2 id="papers-title">Papers</h2>
        <ul className="paper-cards" aria-label="Papers">
          {PAPERS.map((p) => {
            const ready = counts.get(p.code);
            const body = (
              <>
                <span className="figures">{p.code}</span>
                <span className="paper-name">{p.name}</span>
                <span className="paper-ready">
                  {ready ? (
                    <>
                      <span className="figures">{ready}</span> mock{ready === 1 ? "" : "s"} ready
                    </>
                  ) : (
                    "Being prepared"
                  )}
                </span>
              </>
            );
            return (
              <li key={p.code}>
                {ready === undefined ? (
                  <div className="paper-card">{body}</div>
                ) : (
                  <Link href={`/papers/${p.code}`} className="paper-card">
                    {body}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="made-title">
        <h2 id="made-title">How the questions are made</h2>
        <ul className="audit-trail" aria-label="Audit trail">
          <li>
            <Tick />
            <div>
              <h3>Written by AI</h3>
              <p>
                Every question is written by AI ahead of time, based on ICAI&apos;s syllabus
                outlines, revision test papers and statutory updates, and the style of past ICAI
                papers.
              </p>
            </div>
          </li>
          <li>
            <Tick />
            <div>
              <h3>Checked blind by a second AI</h3>
              <p>A second AI pass answers it without seeing the key.</p>
            </div>
          </li>
          <li>
            <Tick />
            <div>
              <h3>Calculations checked by code</h3>
              <p>Code checks the calculations and the options.</p>
            </div>
          </li>
          <li>
            <Tick />
            <div>
              <h3>Published</h3>
              <p>Only questions that pass both are published. No AI runs while you take a mock.</p>
            </div>
          </li>
          <li className="audit-open">
            <span className="open-mark" aria-hidden="true" />
            <div>
              <h3>
                <span className="badge">Unreviewed</span> until a person checks it
              </h3>
              <p>
                Questions a person has not checked yet carry an Unreviewed badge. If an answer looks
                wrong, use Report this question in your results. Reported questions are checked,
                then kept or withdrawn; a withdrawn question gives everyone its marks.
              </p>
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="get-title">
        <h2 id="get-title">What you get</h2>
        <ul className="features">
          <li>
            <h3>Timed mocks</h3>
            <p>23 questions against a 54-minute clock. Answers save as you go.</p>
          </li>
          <li>
            <h3>Instant topic accuracy</h3>
            <p>Your CAAPS score and accuracy by chapter the moment you submit.</p>
          </li>
          <li>
            <h3>Review with explanations</h3>
            <p>Every question with your answer, the key and why.</p>
          </li>
          <li>
            <h3>Report a question</h3>
            <p>Flag a wrong key, an unclear question or outdated law from your results.</p>
          </li>
        </ul>
      </section>

      <section aria-labelledby="who-title">
        <h2 id="who-title">Who runs CAAPS</h2>
        <p>CAAPS is free and independent. It is not affiliated with ICAI.</p>
      </section>
    </div>
  );
}

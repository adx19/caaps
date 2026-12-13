import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import {
  calendar,
  ChapterAccuracy,
  MyAttempt,
  perPaper,
  streaks,
  todayIST,
  totals,
  weakest,
} from "../../lib/ledger.ts";
import { dateIST } from "../../lib/results.ts";
import { supabaseServer } from "../../lib/supabase/server.ts";
import { signInWithGoogle } from "../auth/actions.ts";
import { Motif } from "../motif.tsx";

export const metadata: Metadata = { title: "Your ledger" };

const Meta = z
  .object({
    full_name: z.string().optional(),
    name: z.string().optional(),
    avatar_url: z.url().optional(),
    picture: z.url().optional(),
  })
  .partial();

const pct = (x: number | null) => (x === null ? "-" : `${Math.round(x * 100)}%`);
const time = (seconds: number) => {
  const m = Math.round(seconds / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
};
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** Scores oldest to newest on ruled lines at 0, 10, 20 and 30 marks. The table beside it carries the same data. */
function Trend({ scores }: { scores: { score: number; max: number }[] }) {
  const w = 300;
  const h = 120;
  const x = (i: number) =>
    scores.length === 1 ? w / 2 : 12 + (i * (w - 24)) / (scores.length - 1);
  const y = (s: { score: number; max: number }) => h - 10 - (s.score / s.max) * (h - 20);
  return (
    <svg className="trend" viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      {[0, 1, 2, 3].map((k) => (
        <line
          key={k}
          x1="0"
          x2={w}
          y1={h - 10 - (k * (h - 20)) / 3}
          y2={h - 10 - (k * (h - 20)) / 3}
        />
      ))}
      <polyline points={scores.map((s, i) => `${x(i)},${y(s)}`).join(" ")} />
      {scores.map((s, i) => (
        <circle key={i} cx={x(i)} cy={y(s)} r="4" />
      ))}
    </svg>
  );
}

export default async function Ledger() {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getClaims();
  const claims = auth?.claims;
  if (!claims)
    return (
      <>
        <Motif kind="ledger" />
        <h1>Your ledger</h1>
        <p>Sign in with Google to see your mocks, scores and streaks.</p>
        <form action={signInWithGoogle}>
          <button type="submit" className="button">
            Sign in with Google
          </button>
        </form>
      </>
    );

  const [{ data: profile }, { data: a }, { data: c }] = await Promise.all([
    supabase.from("profiles").select("created_at").maybeSingle(),
    supabase.from("my_attempts").select("*").order("submitted_at"),
    supabase.from("my_chapter_accuracy").select("*"),
  ]);
  const meta = Meta.safeParse(claims.user_metadata ?? {});
  const name =
    (meta.success && (meta.data.full_name ?? meta.data.name)) ||
    (typeof claims.email === "string" ? claims.email : "Student");
  const avatar = meta.success ? (meta.data.avatar_url ?? meta.data.picture) : undefined;
  const since = z.object({ created_at: z.string() }).safeParse(profile);
  const attempts = z.array(MyAttempt).parse(a ?? []);
  const chapters = z.array(ChapterAccuracy).parse(c ?? []);

  const sum = totals(attempts);
  const papers = perPaper(attempts);
  const today = todayIST();
  const active = attempts.map((x) => x.day_ist);
  const streak = streaks(active, today);
  const cal = calendar(active, today);
  const weak = weakest(chapters);
  const recent = attempts.toReversed().slice(0, 5);

  return (
    <div className="ledger-page">
      <Motif kind="ledger" />
      <header className="ledger-head">
        {avatar && (
          // A Google profile picture; next/image would need Google's image host in the config.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" width={56} height={56} referrerPolicy="no-referrer" />
        )}
        <div>
          <h1>Your ledger</h1>
          <p>
            {name}
            {since.success && (
              <>
                {" "}
                · Member since <span className="figures">{dateIST(since.data.created_at)}</span>
              </>
            )}
          </p>
        </div>
      </header>

      {!attempts.length ? (
        <section className="ledger-section">
          <p>No mocks taken yet.</p>
          <p>
            <Link href="/papers" className="button">
              Choose a paper
            </Link>
          </p>
        </section>
      ) : (
        <>
          <section className="ledger-section" aria-labelledby="totals-title">
            <h2 id="totals-title">Totals</h2>
            <table className="ledger" aria-labelledby="totals-title">
              <tbody>
                <tr>
                  <th scope="row">Mocks taken</th>
                  <td>{sum.mocks}</td>
                </tr>
                <tr>
                  <th scope="row">Questions answered</th>
                  <td>{sum.answered}</td>
                </tr>
                <tr>
                  <th scope="row">Overall accuracy</th>
                  <td>{pct(sum.accuracy)}</td>
                </tr>
                <tr>
                  <th scope="row">Time practised</th>
                  <td>{time(sum.seconds)}</td>
                </tr>
              </tbody>
            </table>
          </section>

          <section className="ledger-section" aria-labelledby="paper-title">
            <h2 id="paper-title">By paper</h2>
            <table className="ledger" aria-labelledby="paper-title">
              <thead>
                <tr>
                  <th scope="col">Paper</th>
                  <th scope="col">Mocks taken</th>
                  <th scope="col">Best</th>
                  <th scope="col">Latest</th>
                  <th scope="col">Average</th>
                </tr>
              </thead>
              <tbody>
                {papers.map((p) => (
                  <tr key={p.paper}>
                    <th scope="row">{p.paper}</th>
                    <td>{p.taken}</td>
                    <td>{p.best ?? "-"}</td>
                    <td>{p.latest ?? "-"}</td>
                    <td>{p.average === null ? "-" : p.average.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Score trend</h3>
            <div className="trends">
              {papers
                .filter((p) => p.taken)
                .map((p) => (
                  <figure key={p.paper} className="trend-card">
                    <figcaption>
                      <span className="figures">{p.paper}</span>
                    </figcaption>
                    <Trend scores={p.scores} />
                    <table className="ledger trend-table" aria-label={`${p.paper} scores`}>
                      <thead>
                        <tr>
                          <th scope="col">Date</th>
                          <th scope="col">Score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.scores.map((s, i) => (
                          <tr key={i}>
                            <th scope="row" className="figures">
                              {s.day.split("-").toReversed().join("/")}
                            </th>
                            <td>
                              {s.score} / {s.max}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </figure>
                ))}
            </div>
          </section>

          <section className="ledger-section" aria-labelledby="activity-title">
            <h2 id="activity-title">Activity</h2>
            <p>
              Current streak: <span className="figures">{days(streak.current)}</span>. Longest:{" "}
              <span className="figures">{days(streak.longest)}</span>.
            </p>
            <ol
              className="activity"
              aria-label={`Days with a submitted mock in the last 12 weeks: ${cal.filter((d) => d.active).length}`}
            >
              {cal.map((d) => (
                <li
                  key={d.day}
                  className={d.active ? "active" : undefined}
                  title={d.day.split("-").toReversed().join("/")}
                />
              ))}
            </ol>
          </section>

          <section className="ledger-section" aria-labelledby="weak-title">
            <h2 id="weak-title">Weakest chapters</h2>
            {weak.length ? (
              <ul className="mock-list">
                {weak.map((w) => (
                  <li key={w.chapter}>
                    <span>
                      <Link href={`/papers/${w.paper}`}>{w.title}</Link>{" "}
                      <span className="figures">({w.paper})</span>
                    </span>
                    <span className="figures">
                      {w.correct} / {w.answered} · {pct(w.correct / w.answered)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Answer at least 3 questions in a chapter to see it here.</p>
            )}
          </section>

          <section className="ledger-section" aria-labelledby="recent-title">
            <h2 id="recent-title">Recent attempts</h2>
            <ul className="mock-list">
              {recent.map((r) => (
                <li key={r.attempt_id}>
                  <span>
                    <Link href={`/results/${r.attempt_id}`}>{r.mock_title}</Link>,{" "}
                    <span className="figures">{dateIST(r.submitted_at)}</span>
                  </span>
                  <span className="figures">
                    {r.score} / {r.max_score}
                  </span>
                </li>
              ))}
            </ul>
            <p>
              <Link href="/results">All results</Link>
            </p>
          </section>
        </>
      )}
    </div>
  );
}

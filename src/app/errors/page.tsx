import type { Metadata } from "next";
import * as z from "zod";
import { ErrorLogRow, TopicTitleRow } from "../../lib/schema/app.ts";
import { supabaseServer } from "../../lib/supabase/server.ts";
import { KeyWords, StemText, marksText } from "../doc-text.tsx";
import { SignInPrompt } from "../sign-in-prompt.tsx";
import { WorkingTable } from "../working-table.tsx";
import { setRevised } from "./actions.ts";

export const metadata: Metadata = { title: "My error log" };

const LETTERS = ["A", "B", "C", "D"] as const;
const FROM = {
  mock: "From a mock",
  practice: "From practice",
  dpractice: "From answer writing",
} as const;
const chapterOf = (topic: string | null) => topic?.split(".").slice(0, 2).join(".") ?? "";

export default async function Errors({
  searchParams,
}: {
  searchParams: Promise<{ paper?: string; chapter?: string }>;
}) {
  const { paper = "", chapter = "" } = await searchParams;
  const supabase = await supabaseServer();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims)
    return (
      <>
        <h1>My error log</h1>
        <SignInPrompt>Sign in with Google to see the questions you got wrong.</SignInPrompt>
      </>
    );

  const [{ data: e }, { data: t }] = await Promise.all([
    supabase
      .from("my_error_log")
      .select("*")
      // Entries from one save share a time: then paper order (question, then point).
      .order("created_at", { ascending: false })
      .order("position")
      .order("point_id")
      .limit(500),
    supabase.from("topics").select("code, title"),
  ]);
  const all = z.array(ErrorLogRow).parse(e ?? []);
  const titles = new Map(
    z
      .array(TopicTitleRow)
      .parse(t ?? [])
      .map((x) => [x.code, x.title]),
  );
  const papers = [...new Set(all.map((x) => x.paper))].sort();
  const chapters = [
    ...new Set(all.filter((x) => !paper || x.paper === paper).map((x) => chapterOf(x.topic_code))),
  ]
    .filter(Boolean)
    .sort();
  const shown = all.filter(
    (x) => (!paper || x.paper === paper) && (!chapter || chapterOf(x.topic_code) === chapter),
  );

  return (
    <>
      <h1>My error log</h1>
      <p>
        Every MCQ you got wrong and every model answer point you did not tick, from your mocks and
        practice. Mark an entry revised once you have gone over it.
      </p>
      <form method="get" className="filters">
        <label>
          Paper
          <select name="paper" defaultValue={paper}>
            <option value="">All papers</option>
            {papers.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chapter
          <select name="chapter" defaultValue={chapter}>
            <option value="">All chapters</option>
            {chapters.map((c) => (
              <option key={c} value={c}>
                {titles.get(c) ?? c}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button button-quiet">
          Show
        </button>
      </form>
      {shown.length === 0 && <p>Nothing here yet.</p>}
      <ol className="review-list">
        {shown.map((x) => (
          <li key={x.id}>
            <article className={x.revised_at ? "error-entry revised" : "error-entry"}>
              <p className="error-meta">
                {x.paper} · {titles.get(chapterOf(x.topic_code)) ?? chapterOf(x.topic_code)} ·{" "}
                {FROM[x.mode]}
                {x.revised_at && <span className="badge">Revised</span>}
              </p>
              {x.kind === "mcq" && x.options && x.correct_index !== null && (
                <>
                  <p>{x.stem}</p>
                  <ol className="error-options">
                    {x.options.map((o, i) => (
                      <li key={i}>
                        {LETTERS[i]} {o}
                      </li>
                    ))}
                  </ol>
                  <p className="figures">
                    Your answer: {x.chosen !== null ? LETTERS[x.chosen] : "none"} · Correct:{" "}
                    {LETTERS[x.correct_index]}
                  </p>
                  <p>{x.explanation}</p>
                  <WorkingTable calc={x.calc} />
                </>
              )}
              {(x.kind === "descriptive" || x.kind === "ai_feedback") && x.point && (
                <div className="doc-snippet">
                  {x.stem && <StemText text={x.stem} />}
                  {x.part && (x.part.label || x.part.stem) && (
                    <p>
                      {x.part.label && <strong>{x.part.label} </strong>}
                      {x.part.stem}
                    </p>
                  )}
                  <p>
                    Missed: <KeyWords text={x.point.text} /> ({marksText(x.point.marks)})
                  </p>
                  <p className="marking-key">Marking key: {x.point.key}</p>
                  {x.kind === "ai_feedback" && <p>AI feedback (beta): {x.note}</p>}
                  <WorkingTable calc={x.point.calc} />
                </div>
              )}
              {x.kind === "ai_feedback" && !x.point && <p>{x.note}</p>}
              <form action={setRevised.bind(null, x.id, !x.revised_at)}>
                <button type="submit" className="button button-quiet">
                  {x.revised_at ? "Mark not revised" : "Mark revised"}
                </button>
              </form>
            </article>
          </li>
        ))}
      </ol>
    </>
  );
}

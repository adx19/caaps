"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as z from "zod";
import { arrange } from "../../../lib/mock.ts";
import { stopwatchText, tally } from "../../../lib/practice.ts";
import {
  PracticeKeyRow,
  REPORT_REASONS,
  type StudentCaseRow,
  type StudentQuestionRow,
} from "../../../lib/schema/app.ts";
import { supabaseBrowser } from "../../../lib/supabase/browser.ts";
import { reportQuestion } from "../../results/[id]/actions.ts";

const LETTERS = ["A", "B", "C", "D"] as const;
const Answered = z.array(PracticeKeyRow).length(1);

type Props = {
  attemptId: string;
  paper: string;
  startedAt: number;
  serverNow: number;
  items: { position: number; question_id: string }[];
  questions: StudentQuestionRow[];
  cases: StudentCaseRow[];
  revealed: [number, PracticeKeyRow][];
  reported: string[];
};

export function PracticeRunner(props: Props) {
  const { attemptId, paper, startedAt, serverNow, items, questions, cases } = props;
  const supabase = useMemo(() => supabaseBrowser(), []);
  const order = useMemo(() => arrange(items, questions), [items, questions]);
  const qById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const caseById = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);
  const [revealed, setRevealed] = useState(() => new Map(props.revealed));
  const [reported, setReported] = useState(() => new Set(props.reported));
  const [pending, setPending] = useState<{ position: number; option: number } | null>(null);
  const [failed, setFailed] = useState<number | null>(null);
  const [current, setCurrent] = useState(() =>
    Math.max(
      0,
      order.findIndex((it) => !revealed.has(it.position)),
    ),
  );
  const [doneAfter, setDoneAfter] = useState<number | null>(null);
  // False in the server HTML, true once React runs: a choice made before that would never save.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const offset = useRef(serverNow - Date.now());
  const [now, setNow] = useState(serverNow);
  const stemRef = useRef<HTMLLegendElement>(null);

  useEffect(() => {
    if (doneAfter !== null) return;
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, [doneAfter]);

  const go = (i: number) => {
    setCurrent(i);
    requestAnimationFrame(() => stemRef.current?.focus());
  };

  // The key and explanation arrive only in the reply to a saved answer.
  const answer = async (position: number, option: number) => {
    setPending({ position, option });
    setFailed(null);
    const { data, error } = await supabase.rpc("answer_practice", {
      p_attempt: attemptId,
      p_position: position,
      p_chosen: option,
    });
    const row = Answered.safeParse(data);
    setPending(null);
    if (error || !row.success) {
      setFailed(position);
      return;
    }
    setRevealed((m) => new Map(m).set(position, row.data[0]!));
  };

  const elapsed = (doneAfter ?? now) - startedAt;
  const score = tally(revealed);

  if (doneAfter !== null)
    return (
      <section aria-labelledby="done-title">
        <h2 id="done-title">Practice set done</h2>
        <p className="figures">
          Answered {score.answered} of {order.length}. Correct {score.correct}. Time used{" "}
          {stopwatchText(elapsed)}.
        </p>
        <p>Not counted in your CAAPS score or Your ledger.</p>
        <p>
          <Link href={`/papers/${paper}`} className="button">
            Back to {paper}
          </Link>
        </p>
      </section>
    );

  const item = order[current]!;
  const q = qById.get(item.question_id)!;
  const scenario = item.caseId ? caseById.get(item.caseId)?.scenario : null;
  const rev = revealed.get(item.position);
  const picked =
    rev?.chosen ?? (pending?.position === item.position ? pending.option : null) ?? null;
  const finish = () => setDoneAfter(Date.now() + offset.current);

  return (
    <div className="practice">
      <div className="runner-bar">
        <span className="timer" role="timer" aria-live="off" aria-label="Time used">
          {stopwatchText(elapsed)}
        </span>
        <span className="figures">
          {score.answered}/{order.length} answered
        </span>
        <span className="figures">{score.correct} correct</span>
        <button type="button" className="button button-quiet" onClick={finish}>
          Finish practice
        </button>
      </div>

      <article key={item.position} className="question" aria-labelledby="q-stem">
        {scenario && (
          <section className="case" aria-label="Case scenario">
            <h2>Case scenario</h2>
            {scenario.split("\n").map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </section>
        )}
        <p className="q-meta figures">
          Question {item.position} of {order.length} · {q.marks} mark{q.marks === 2 ? "s" : ""}
          {q.status !== "approved" && <span className="badge">Unreviewed</span>}
        </p>
        <fieldset disabled={!hydrated || !!rev || pending?.position === item.position}>
          <legend id="q-stem" ref={stemRef} tabIndex={-1}>
            {q.stem}
          </legend>
          {q.options.map((o, i) => (
            <label
              key={i}
              className={[
                "option",
                rev && i === rev.correct_index ? "option-key" : "",
                rev && i === rev.chosen && i !== rev.correct_index ? "option-wrong" : "",
              ].join(" ")}
            >
              <input
                type="radio"
                name={`q-${item.position}`}
                checked={picked === i}
                onChange={() => void answer(item.position, i)}
              />
              <span className="figures">{LETTERS[i]}</span> {o}
              {rev && i === rev.chosen && <strong className="tag">Your answer</strong>}
              {rev && i === rev.correct_index && <strong className="tag tag-key">Key</strong>}
            </label>
          ))}
        </fieldset>
        {failed === item.position && (
          <p role="alert">Not saved: check your connection and choose again.</p>
        )}
        <p
          role="status"
          className={
            rev
              ? `outcome outcome-${rev.chosen === rev.correct_index ? "correct" : "wrong"}`
              : undefined
          }
        >
          {rev ? (rev.chosen === rev.correct_index ? "Correct" : "Wrong") : ""}
        </p>
        {rev && (
          <>
            <p>{rev.explanation}</p>
            {reported.has(q.id) ? (
              <p>You reported this question.</p>
            ) : (
              <details>
                <summary>Report this question</summary>
                <form
                  action={async (form) => {
                    await reportQuestion(attemptId, item.position, form);
                    setReported((s) => new Set(s).add(q.id));
                  }}
                >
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
          </>
        )}
        <div className="q-actions">
          <button
            type="button"
            className="button button-quiet"
            disabled={current === 0}
            onClick={() => go(current - 1)}
          >
            Previous
          </button>
          {current < order.length - 1 ? (
            <button type="button" className="button" onClick={() => go(current + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className="button" onClick={finish}>
              See summary
            </button>
          )}
        </div>
      </article>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { arrange, timerView } from "../../../lib/mock.ts";
import type {
  AttemptItemRow,
  StudentCaseRow,
  StudentQuestionRow,
} from "../../../lib/schema/app.ts";
import { supabaseBrowser } from "../../../lib/supabase/browser.ts";

const LETTERS = ["A", "B", "C", "D"] as const;

type Props = {
  attemptId: string;
  deadline: number;
  serverNow: number;
  items: AttemptItemRow[];
  questions: StudentQuestionRow[];
  cases: StudentCaseRow[];
  /** A full-paper mock: Part II is on its own page, on the same timer. */
  part2?: boolean;
};

export function MockRunner({
  attemptId,
  deadline,
  serverNow,
  items,
  questions,
  cases,
  part2 = false,
}: Props) {
  const router = useRouter();
  const supabase = useMemo(() => supabaseBrowser(), []);
  const order = useMemo(() => arrange(items, questions), [items, questions]);
  const qById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);
  const caseById = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);
  const [chosen, setChosen] = useState(() => new Map(items.map((i) => [i.position, i.chosen])));
  const [marked, setMarked] = useState(
    () => new Map(items.map((i) => [i.position, i.marked_for_review])),
  );
  const [unsaved, setUnsaved] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [current, setCurrent] = useState(0);
  const [navOpen, setNavOpen] = useState(false);
  // False in the server HTML, true once React runs: a choice made before that would look picked but never save.
  const hydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  // Server clock: the deadline is the server's, so correct for any difference in the student's clock.
  const offset = useRef(serverNow - Date.now());
  const [now, setNow] = useState(serverNow);
  const submitted = useRef(false);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const stemRef = useRef<HTMLLegendElement>(null);

  // Moving to another question puts focus on its text, so keyboard and screen reader users keep their place.
  const go = (i: number) => {
    setCurrent(i);
    requestAnimationFrame(() => stemRef.current?.focus());
  };

  // Leaving while an answer is still being saved asks first.
  useEffect(() => {
    if (!saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [saving]);

  const finish = async () => {
    if (submitted.current) return;
    submitted.current = true;
    setSubmitting(true);
    await supabase.rpc("submit_attempt", { p_attempt: attemptId });
    router.replace(`/results/${attemptId}`);
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, []);
  const timer = timerView(deadline - now);
  useEffect(() => {
    if (timer.over) void finish();
  });

  const closedOrRetry = async (position: number, error: { message: string } | null) => {
    if (!error) {
      setUnsaved((s) => new Set([...s].filter((p) => p !== position)));
      return true;
    }
    if (error.message.includes("attempt is closed")) {
      submitted.current = true;
      router.replace(`/results/${attemptId}`);
      return true;
    }
    setUnsaved((s) => new Set(s).add(position));
    return false;
  };

  // Each choice gets a number; retries stop once a newer choice for the same question exists.
  const seq = useRef(0);
  const latest = useRef(new Map<number, number>());
  const choose = async (position: number, option: number) => {
    const mine = ++seq.current;
    latest.current.set(position, mine);
    setChosen((m) => new Map(m).set(position, option));
    setSaving((n) => n + 1);
    try {
      for (let tries = 0; tries < 3; tries++) {
        if (latest.current.get(position) !== mine) return;
        const { error } = await supabase.rpc("save_answer", {
          p_attempt: attemptId,
          p_position: position,
          p_chosen: option,
        });
        if (await closedOrRetry(position, error)) return;
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally {
      setSaving((n) => n - 1);
    }
  };

  const toggleMark = async (position: number) => {
    const next = !marked.get(position);
    setMarked((m) => new Map(m).set(position, next));
    const { error } = await supabase.rpc("mark_for_review", {
      p_attempt: attemptId,
      p_position: position,
      p_marked: next,
    });
    await closedOrRetry(position, error);
  };

  const item = order[current]!;
  const q = qById.get(item.question_id)!;
  const scenario = item.caseId ? caseById.get(item.caseId)?.scenario : null;
  const answered = [...chosen.values()].filter((v) => v !== null).length;
  const markedCount = [...marked.values()].filter(Boolean).length;

  return (
    <div className="runner">
      <div className="runner-bar" data-testid="runner-bar">
        <span className={timer.brass ? "timer timer-brass" : "timer"} role="timer" aria-live="off">
          {timer.text}
        </span>
        <span className="figures">
          {answered}/{order.length} answered
        </span>
        {saving > 0 && <span className="saving">Saving…</span>}
        {part2 && <Link href={`/write/${attemptId}`}>Part II: write answers</Link>}
        {/* Said once, politely, when the timer turns brass; the timer itself never flashes. */}
        <span className="visually-hidden" aria-live="polite">
          {timer.brass && !timer.over ? "5 minutes left." : ""}
        </span>
        <button
          type="button"
          className="button button-quiet nav-toggle"
          aria-expanded={navOpen}
          aria-controls="question-navigator"
          onClick={() => setNavOpen((o) => !o)}
        >
          Questions
        </button>
      </div>

      <article className="question" aria-labelledby="q-stem">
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
        <fieldset disabled={!hydrated}>
          <legend id="q-stem" ref={stemRef} tabIndex={-1}>
            {q.stem}
          </legend>
          {q.options.map((o, i) => (
            <label key={i} className="option">
              <input
                type="radio"
                name={`q-${item.position}`}
                checked={chosen.get(item.position) === i}
                onChange={() => void choose(item.position, i)}
              />
              <span className="figures">{LETTERS[i]}</span> {o}
            </label>
          ))}
        </fieldset>
        {unsaved.has(item.position) && (
          <p role="alert">
            Not saved yet: check your connection. Your answer will be saved when you choose again.
          </p>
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
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void toggleMark(item.position)}
          >
            {marked.get(item.position) ? "Unmark review" : "Mark for review"}
          </button>
          {current < order.length - 1 ? (
            <button type="button" className="button" onClick={() => go(current + 1)}>
              Next
            </button>
          ) : (
            <button
              type="button"
              className="button"
              onClick={() => confirmRef.current?.showModal()}
            >
              Submit
            </button>
          )}
        </div>
      </article>

      <nav
        id="question-navigator"
        className={navOpen ? "navigator open" : "navigator"}
        aria-label="Question navigator"
      >
        <ol>
          {order.map((it, i) => (
            <li key={it.position}>
              <button
                type="button"
                aria-current={i === current ? "step" : undefined}
                aria-label={[
                  `Question ${it.position}`,
                  chosen.get(it.position) !== null ? "answered" : "not answered",
                  ...(marked.get(it.position) ? ["marked for review"] : []),
                ].join(", ")}
                className={[
                  chosen.get(it.position) !== null ? "answered" : "",
                  marked.get(it.position) ? "marked" : "",
                ].join(" ")}
                onClick={() => {
                  setNavOpen(false);
                  go(i);
                }}
              >
                {it.position}
              </button>
            </li>
          ))}
        </ol>
        <ul className="nav-legend" aria-hidden="true">
          <li>
            <span className="swatch answered" /> Answered
          </li>
          <li>
            <span className="swatch" /> Not answered
          </li>
          <li>
            <span className="swatch marked" /> Marked for review
          </li>
          <li>
            <span className="swatch current" /> Current
          </li>
        </ul>
        <button type="button" className="button" onClick={() => confirmRef.current?.showModal()}>
          Submit mock
        </button>
      </nav>

      <dialog ref={confirmRef} aria-labelledby="confirm-title">
        <h2 id="confirm-title">Submit this mock?</h2>
        <p className="figures">
          Answered {answered} of {order.length}. Unanswered {order.length - answered}. Marked for
          review {markedCount}.
        </p>
        <form method="dialog" className="q-actions">
          <button type="submit" className="button button-quiet">
            Keep working
          </button>
          <button
            type="button"
            className="button"
            disabled={submitting}
            onClick={() => void finish()}
          >
            {submitting ? "Submitting…" : "Submit"}
          </button>
        </form>
      </dialog>
    </div>
  );
}

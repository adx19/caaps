"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { timerView } from "../../../lib/mock.ts";
import type { DItemRow, ModelAnswer, StudentDQuestionRow } from "../../../lib/schema/app.ts";
import { KeyWords, StemText, marksText } from "../../doc-text.tsx";
import { WorkingTable } from "../../working-table.tsx";
import type { FeedbackResult } from "../../../lib/feedback.ts";
import { revealAnswer, saveTicks, saveTyped } from "./actions.ts";
import { FeedbackPanel } from "./feedback.tsx";

export type WriterItem = DItemRow & { question: StudentDQuestionRow; answer: ModelAnswer | null };

type Props = {
  attemptId: string;
  paper: string;
  /** practice: Show model answer any time; mock: Part II while the timer runs; marking: after the mock. */
  mode: "practice" | "mock" | "marking";
  deadline: number | null;
  serverNow: number;
  items: WriterItem[];
  /** AI feedback (beta), in practice only: consent, uploads left today, the latest feedback per position. */
  feedback?: { agreed: boolean; left: number; results: Record<number, FeedbackResult> };
};

const ZOOMS = [0.875, 1, 1.125, 1.25, 1.5, 1.75] as const;

export function Writer({
  attemptId,
  paper,
  mode,
  deadline,
  serverNow,
  items: initial,
  feedback,
}: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [ticks, setTicks] = useState(
    () => new Map(initial.map((it) => [it.position, new Set(it.ticks)])),
  );
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(feedback?.agreed ?? false);
  const [left, setLeft] = useState(feedback?.left ?? 0);
  const [results, setResults] = useState(feedback?.results ?? {});
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(serverNow);
  const offset = useRef(0);
  const typedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A typed answer not saved yet; saved at once on leaving the box or the page. */
  const pending = useRef<{ position: number; text: string } | null>(null);
  const flush = useRef(() => {});
  flush.current = () => {
    clearTimeout(typedTimer.current);
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    saveTyped(attemptId, p.position, p.text).catch(() =>
      setError("Your typed answer was not saved. Try again."),
    );
  };
  useEffect(() => () => flush.current(), []);
  const top = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (mode !== "mock") return;
    offset.current = serverNow - Date.now();
    const t = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(t);
  }, [mode, serverNow]);
  const timer = deadline !== null ? timerView(deadline - now) : null;
  useEffect(() => {
    if (mode === "mock" && timer?.over) router.push(`/results/${attemptId}`);
  }, [mode, timer?.over, router, attemptId]);

  const item = items[index];
  if (!item) return <p>There are no questions in this set.</p>;
  const update = (patch: Partial<WriterItem>) =>
    setItems((all) => all.map((x) => (x.position === item.position ? { ...x, ...patch } : x)));

  const onType = (text: string) => {
    update({ typed: text });
    if (pending.current && pending.current.position !== item.position) flush.current();
    pending.current = { position: item.position, text };
    clearTimeout(typedTimer.current);
    typedTimer.current = setTimeout(() => flush.current(), 800);
  };

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await job();
    } catch {
      setError("That did not work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  const show = () =>
    run(async () =>
      update({ answer: await revealAnswer(attemptId, item.position), revealed_at: "now" }),
    );
  const mine = ticks.get(item.position) ?? new Set<string>();
  const toggle = (id: string, on: boolean) => {
    const next = new Set(mine);
    if (on) next.add(id);
    else next.delete(id);
    setTicks(new Map(ticks).set(item.position, next));
  };
  const save = () =>
    run(async () => update({ self_marks: await saveTicks(attemptId, item.position, [...mine]) }));
  const go = (to: number) => {
    flush.current();
    setIndex(to);
    setError(null);
    top.current?.focus();
  };

  return (
    <div className="writer">
      <div className="doc-bar">
        {timer && mode === "mock" && (
          <span
            className={timer.brass ? "timer timer-brass" : "timer"}
            role="timer"
            aria-live="off"
          >
            {timer.text}
          </span>
        )}
        <span className="figures">
          Question {index + 1} of {items.length}
        </span>
        <span className="zoom">
          <button
            type="button"
            className="button button-quiet"
            aria-label="Zoom out"
            disabled={zoom === ZOOMS[0]}
            onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom as never) - 1)]!)}
          >
            A−
          </button>
          <button
            type="button"
            className="button button-quiet"
            aria-label="Zoom in"
            disabled={zoom === ZOOMS.at(-1)}
            onClick={() =>
              setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom as never) + 1)]!)
            }
          >
            A+
          </button>
        </span>
        {mode === "mock" && <Link href={`/attempts/${attemptId}`}>Part I: MCQs</Link>}
        {mode === "marking" && <Link href={`/results/${attemptId}`}>Back to results</Link>}
        {mode === "practice" && <Link href={`/papers/${paper}`}>Back to {paper}</Link>}
      </div>

      <article className="doc" style={{ "--doc-zoom": zoom } as React.CSSProperties}>
        <h1 ref={top} tabIndex={-1} className="doc-heading">
          Question {item.question_no ?? index + 1}
          {item.label ? ` ${item.label}` : ""}{" "}
          <span className="doc-marks">({marksText(item.question.marks)})</span>
        </h1>
        <StemText text={item.question.stem} />
        {item.question.parts.map((p, i) => (
          <div key={i} className="doc-part">
            {(p.label || p.stem) && (
              <p className="doc-para">
                {p.label && <strong>{p.label} </strong>}
                {p.stem} <span className="doc-marks">({marksText(p.marks)})</span>
              </p>
            )}
          </div>
        ))}

        <label className="doc-typing">
          <span>Your answer (optional)</span>
          <span className="doc-hint">
            Write in your own answer booklet; typing here is optional.
          </span>
          <textarea
            value={item.typed}
            readOnly={mode === "marking"}
            rows={8}
            onChange={(e) => onType(e.target.value)}
            onBlur={() => flush.current()}
          />
        </label>

        {mode === "practice" && feedback && (
          <FeedbackPanel
            key={item.position}
            attemptId={attemptId}
            position={item.position}
            agreed={agreed}
            onAgreed={() => setAgreed(true)}
            left={left}
            onLeft={setLeft}
            result={results[item.position] ?? null}
            onResult={(r) => setResults((all) => ({ ...all, [item.position]: r }))}
          />
        )}

        {mode === "practice" && !item.answer && (
          <div className="q-actions">
            <button type="button" className="button" disabled={busy} onClick={show}>
              Show model answer
            </button>
          </div>
        )}

        {item.answer && (
          <section aria-label="Model answer" className="model-answer">
            <h2>Model answer</h2>
            <p className="doc-hint">
              Tick each point your answer earned; key words are underlined.
            </p>
            {item.answer.map((p, pi) => (
              <div key={pi} className="doc-part">
                {p.label && (
                  <h3>
                    {p.label} <span className="doc-marks">({marksText(p.marks)})</span>
                  </h3>
                )}
                <ul className="points">
                  {p.answer.map((pt, k) => {
                    const id = `${pi}.${k}`;
                    return (
                      <li key={id}>
                        <label className="point">
                          <input
                            type="checkbox"
                            checked={mine.has(id)}
                            onChange={(e) => toggle(id, e.target.checked)}
                          />
                          <span>
                            <KeyWords text={pt.text} />{" "}
                            <span className="doc-marks">({marksText(pt.marks)})</span>
                            <span className="marking-key">Marking key: {pt.key}</span>
                          </span>
                        </label>
                        <WorkingTable calc={pt.calc} />
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <div className="q-actions">
              <button type="button" className="button" disabled={busy} onClick={save}>
                Save my marks
              </button>
            </div>
            <p role="status" className="figures">
              {item.self_marks !== null
                ? `You gave yourself ${item.self_marks} of ${item.question.marks} marks.`
                : ""}
            </p>
          </section>
        )}
        {error && <p role="alert">{error}</p>}
      </article>

      <div className="q-actions doc-nav">
        {index > 0 && (
          <button type="button" className="button button-quiet" onClick={() => go(index - 1)}>
            Previous question
          </button>
        )}
        {index < items.length - 1 && (
          <button type="button" className="button" onClick={() => go(index + 1)}>
            Next question
          </button>
        )}
      </div>
    </div>
  );
}

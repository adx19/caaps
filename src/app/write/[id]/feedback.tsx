"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { FeedbackResult } from "../../../lib/feedback.ts";
import { agreeFeedback, getFeedback } from "./actions.ts";

type Props = {
  attemptId: string;
  position: number;
  agreed: boolean;
  onAgreed: () => void;
  left: number;
  onLeft: (left: number) => void;
  result: FeedbackResult | null;
  onResult: (r: FeedbackResult) => void;
};

/** Shrinks a photo to at most 2000 px on its long side as JPEG; returns the original if the browser cannot read it. */
async function shrink(file: File): Promise<File> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    return blob ? new File([blob], "answer.jpg", { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}

/** AI feedback (beta): a photo of the handwritten answer, checked against this question's marking points. */
export function FeedbackPanel(props: Props) {
  const { attemptId, position, agreed, left, result } = props;
  const id = useId();
  const [tick, setTick] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    if (!photo) return;
    setBusy(true);
    setError(null);
    try {
      if (!agreed) {
        await agreeFeedback();
        props.onAgreed();
      }
      const form = new FormData();
      form.set("attempt", attemptId);
      form.set("position", String(position));
      form.set("photo", await shrink(photo));
      const out = await getFeedback(form);
      if (out.ok) {
        props.onResult(out.result);
        props.onLeft(out.left);
      } else setError(out.error);
    } catch {
      setError("AI feedback did not work this time. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby={`${id}-h`} className="ai-feedback">
      <h2 id={`${id}-h`}>AI feedback (beta)</h2>
      <p className="doc-hint">
        Photograph your handwritten answer. AI compares it with this question&apos;s marking points
        and lists what you covered and missed. It can be wrong: it is feedback, not marks. Your
        photo is not stored.
      </p>
      {!agreed && (
        <label className="point">
          <input type="checkbox" checked={tick} onChange={(e) => setTick(e.target.checked)} />
          <span>
            I understand that AI feedback uses Gemini&apos;s free tier, so Google may use my uploads
            to improve its products (<Link href="/privacy">privacy policy</Link>).
          </span>
        </label>
      )}
      <label className="doc-typing">
        <span>Photo of your answer</span>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
          onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
        />
      </label>
      <div className="q-actions">
        <button
          type="button"
          className="button"
          disabled={busy || !photo || (!agreed && !tick) || left === 0}
          onClick={send}
        >
          {busy ? "Checking your answer…" : "Get AI feedback"}
        </button>
      </div>
      <p role="status" className="figures">
        {left === 0 ? "No uploads left today." : `Uploads left today: ${left} of 5.`}
      </p>
      {error && <p role="alert">{error}</p>}
      {result && !result.readable && (
        <p role="alert">
          The photo could not be read as an answer to this question. Try a clearer photo in good
          light.
        </p>
      )}
      {result?.readable && (
        <div className="feedback-result">
          <h3>Covered</h3>
          {result.covered.length ? (
            <ul className="feedback-list feedback-covered">
              {result.covered.map((p) => (
                <li key={p.id}>
                  <strong>{p.key}:</strong> {p.comment}
                </li>
              ))}
            </ul>
          ) : (
            <p>None of the marking points.</p>
          )}
          <h3>Missed (added to your error log)</h3>
          {result.missed.length ? (
            <ul className="feedback-list feedback-missed">
              {result.missed.map((p) => (
                <li key={p.id}>
                  <strong>{p.key}:</strong> {p.comment}
                </li>
              ))}
            </ul>
          ) : (
            <p>None: every marking point is covered.</p>
          )}
          {result.suggestions.length > 0 && (
            <>
              <h3>Suggestions</h3>
              <ul className="feedback-list">
                {result.suggestions.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}

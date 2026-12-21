"use server";

import { GoogleGenAI } from "@google/genai";
import * as z from "zod";
import {
  FEEDBACK_MODEL,
  FeedbackReply,
  type FeedbackResult,
  checkPhoto,
  feedbackError,
  feedbackPrompt,
  markingPoints,
  toResult,
} from "../../../lib/feedback.ts";
import { ModelAnswer } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

const Id = z.guid();
const Position = z.number().int().min(1).max(50);

/** Saves the optional typed answer (in a mock only while it is open). */
export async function saveTyped(attempt: string, position: number, text: string) {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("save_typed", {
    p_attempt: Id.parse(attempt),
    p_position: Position.parse(position),
    p_text: z.string().max(20000).parse(text),
  });
  if (error) throw new Error("Could not save your typed answer.");
}

/** "Show model answer" in answer writing practice. */
export async function revealAnswer(attempt: string, position: number) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("reveal_dquestion", {
    p_attempt: Id.parse(attempt),
    p_position: Position.parse(position),
  });
  if (error) throw new Error("Could not show the model answer.");
  return ModelAnswer.parse(data);
}

/** Saves the marking points the student ticked; returns the marks they gave themselves. */
export async function saveTicks(attempt: string, position: number, ticks: string[]) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("save_ticks", {
    p_attempt: Id.parse(attempt),
    p_position: Position.parse(position),
    p_ticks: z
      .array(z.string().regex(/^\d+\.\d+$/))
      .max(200)
      .parse(ticks),
  });
  if (error) throw new Error("Could not save your marks.");
  return z.number().parse(data);
}

/** The student agrees to the AI feedback terms (before the first upload). */
export async function agreeFeedback() {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("agree_ai_feedback");
  if (error) throw new Error("Could not save your agreement.");
}

export type FeedbackOutcome =
  | { ok: true; result: FeedbackResult; left: number }
  | { ok: false; error: string };

/**
 * AI feedback (beta) on a photographed answer. The photo is held in memory for this call only and never stored;
 * only the text feedback is saved. Caps and consent are checked by the database before Gemini is called.
 */
export async function getFeedback(form: FormData): Promise<FeedbackOutcome> {
  const attempt = Id.parse(form.get("attempt"));
  const position = Position.parse(Number(form.get("position")));
  const photo = form.get("photo");
  if (!(photo instanceof File)) return { ok: false, error: checkPhoto({ type: "", size: 0 })! };
  const bad = checkPhoto(photo);
  if (bad) return { ok: false, error: bad };
  const key = process.env.GEMINI_FEEDBACK_API_KEY;
  if (!key) return { ok: false, error: "AI feedback is not available yet." };

  const supabase = await supabaseServer();
  const slot = await supabase.rpc("start_ai_feedback", {
    p_attempt: attempt,
    p_position: position,
  });
  if (slot.error) return { ok: false, error: feedbackError(slot.error.message) };
  const row = z
    .array(z.object({ feedback_id: z.guid(), stem: z.string(), parts: ModelAnswer }))
    .length(1)
    .parse(slot.data)[0]!;

  let result: FeedbackResult;
  try {
    const reply = await askGemini(key, photo, feedbackPrompt(row.stem, row.parts));
    result = toResult(reply, markingPoints(row.parts));
  } catch (err) {
    await supabase.rpc("fail_ai_feedback", { p_id: row.feedback_id });
    const daily = /quota|per ?day|daily/i.test(JSON.stringify({ m: (err as Error)?.message }));
    return { ok: false, error: feedbackError(daily ? "busy" : String(err)) };
  }
  const done = await supabase.rpc("finish_ai_feedback", {
    p_id: row.feedback_id,
    p_result: result,
  });
  if (done.error) return { ok: false, error: feedbackError(done.error.message) };
  const left = await supabase.rpc("feedback_left");
  return { ok: true, result, left: z.number().int().catch(0).parse(left.data) };
}

/** One Gemini call: the photo and the prompt, a JSON reply checked with Zod. Nothing is stored at Google's end. */
async function askGemini(key: string, photo: File, prompt: string) {
  const ai = new GoogleGenAI({ apiKey: key });
  const res = await ai.interactions.create({
    model: FEEDBACK_MODEL,
    input: [
      {
        type: "image" as const,
        data: Buffer.from(await photo.arrayBuffer()).toString("base64"),
        mime_type: photo.type,
      },
      { type: "text" as const, text: prompt },
    ],
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: z.toJSONSchema(FeedbackReply, { io: "input" }) as Record<string, unknown>,
    },
    store: false,
  });
  if (!res.output_text) throw new Error("no reply");
  return FeedbackReply.parse(JSON.parse(res.output_text));
}

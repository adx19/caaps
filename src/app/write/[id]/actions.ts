"use server";

import * as z from "zod";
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

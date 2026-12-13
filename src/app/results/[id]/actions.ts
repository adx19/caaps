"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { ReportForm } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

export async function reportQuestion(attemptId: string, position: number, form: FormData) {
  const id = z.guid().parse(attemptId);
  const input = ReportForm.parse({
    reason: form.get("reason"),
    note: form.get("note") || undefined,
  });
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("report_question", {
    p_attempt: id,
    p_position: z.number().int().min(1).max(23).parse(position),
    p_reason: input.reason,
    p_note: input.note ?? null,
  });
  if (error) throw new Error("Could not send the report. Please try again.");
  revalidatePath(`/results/${id}`);
}

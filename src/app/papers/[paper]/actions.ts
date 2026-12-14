"use server";

import { redirect } from "next/navigation";
import * as z from "zod";
import { pickRandomMock } from "../../../lib/mock.ts";
import { PracticeCount } from "../../../lib/practice.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

const Id = z.guid();

export async function startMock(mockId: string) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("start_attempt", { p_mock: Id.parse(mockId) });
  if (error) throw new Error("Could not start the mock. Please try again.");
  redirect(`/attempts/${Id.parse(data)}`);
}

/** Draws a practice set; a paper with no questions yet comes back with a notice. */
export async function startPractice(paper: string, form: FormData) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("start_practice", {
    p_paper: paper,
    p_count: PracticeCount.parse(form.get("count")),
  });
  if (error?.message.includes("no questions to practise"))
    redirect(`/papers/${paper}?practice=none`);
  if (error) throw new Error("Could not start practice. Please try again.");
  redirect(`/practice/${Id.parse(data)}`);
}

export async function startRandomMock(paper: string) {
  const supabase = await supabaseServer();
  const [{ data: mocks }, { data: done }, { data: held }] = await Promise.all([
    supabase.from("mocks").select("id").eq("paper", paper),
    supabase.from("attempts").select("mock_id").eq("paper", paper).not("submitted_at", "is", null),
    supabase.from("paused_mocks").select("mock_id"),
  ]);
  const ids = z
    .array(z.object({ id: Id }))
    .parse(mocks ?? [])
    .map((m) => m.id);
  const taken = new Set(
    z
      .array(z.object({ mock_id: Id.nullable() }))
      .parse(done ?? [])
      .map((a) => a.mock_id ?? ""),
  );
  const paused = new Set(
    z
      .array(z.object({ mock_id: Id }))
      .parse(held ?? [])
      .map((p) => p.mock_id),
  );
  const pick = pickRandomMock(ids, taken, paused, Math.random);
  if (!pick) {
    const someLeft = ids.some((m) => !taken.has(m));
    redirect(`/papers/${paper}?random=${someLeft ? "paused" : "none"}`);
  }
  await startMock(pick);
}

"use server";

import { redirect } from "next/navigation";
import * as z from "zod";
import { pickRandomMock } from "../../../lib/mock.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

const Id = z.guid();

export async function startMock(mockId: string) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("start_attempt", { p_mock: Id.parse(mockId) });
  if (error) throw new Error("Could not start the mock. Please try again.");
  redirect(`/attempts/${Id.parse(data)}`);
}

export async function startRandomMock(paper: string) {
  const supabase = await supabaseServer();
  const [{ data: mocks }, { data: done }] = await Promise.all([
    supabase.from("mocks").select("id").eq("paper", paper),
    supabase.from("attempts").select("mock_id").eq("paper", paper).not("submitted_at", "is", null),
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
  const pick = pickRandomMock(ids, taken, Math.random);
  if (!pick) redirect(`/papers/${paper}?random=none`);
  await startMock(pick);
}

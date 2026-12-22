"use server";

import { redirect } from "next/navigation";
import * as z from "zod";
import { buildOwnMock, DPoolRow, PoolRow } from "../../../lib/own-mock.ts";
import { PracticeCount } from "../../../lib/practice.ts";
import { Blueprint } from "../../../lib/schema/index.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

const Id = z.guid();

/** The timer the student picks: 23 minutes (exam pace, 1 a question), 180 (relaxed) or the full paper (180). */
const Timer = z.enum(["23", "180", "full"]);

/**
 * "Take mock": resumes an open mock of the paper, else starts the next untaken named mock (take_mock); once
 * every named mock is taken, builds a fresh one on the server from the pool (no AI), preferring questions this
 * student has not seen, and has start_own_mock check and save it.
 */
export async function takeMock(paper: string, form: FormData) {
  const timer = Timer.parse(form.get("timer") ?? "23");
  const full = timer === "full";
  const minutes = timer === "23" ? 23 : 180;
  const supabase = await supabaseServer();
  const { data: started, error } = await supabase.rpc("take_mock", {
    p_paper: paper,
    p_minutes: minutes,
    p_full: full,
  });
  if (error) throw new Error("Could not start the mock. Please try again.");
  if (started) redirect(`/attempts/${Id.parse(started)}`);

  const [{ data: bp }, { data: pool }, { data: dpool }] = await Promise.all([
    supabase
      .from("blueprints")
      .select("spec")
      .eq("paper", paper)
      .order("version", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("mock_pool")
      .select("id, case_id, topic_code, marks, difficulty, section, seen")
      .eq("paper", paper),
    full
      ? supabase
          .from("dmock_pool")
          .select("id, topic_code, marks, section, seen")
          .eq("paper", paper)
      : Promise.resolve({ data: [] }),
  ]);
  const blueprint = Blueprint.safeParse(bp?.spec);
  const built = blueprint.success
    ? buildOwnMock({
        paper,
        blueprint: blueprint.data,
        pool: z.array(PoolRow).parse(pool ?? []),
        dpool: z.array(DPoolRow).parse(dpool ?? []),
        full,
        rng: Math.random,
      })
    : null;
  if (!built?.ok) redirect(`/papers/${paper}?mock=${full ? "nofull" : "none"}`);
  const { data, error: saveError } = await supabase.rpc("start_own_mock", {
    p_paper: paper,
    p_minutes: minutes,
    p_full: full,
    p_questions: built.questions,
    p_dquestions: built.dquestions,
  });
  if (saveError) throw new Error("Could not start the mock. Please try again.");
  redirect(`/attempts/${Id.parse(data)}`);
}
/** Answer writing practice: up to 5 descriptive questions of one chapter. */
export async function startDPractice(paper: string, chapter: string) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("start_dpractice", {
    p_paper: paper,
    p_chapter: z
      .string()
      .regex(/^[A-Z]\d\.C\d{2}$/)
      .parse(chapter),
  });
  if (error?.message.includes("no questions to practise")) redirect(`/papers/${paper}?write=none`);
  if (error) throw new Error("Could not start answer writing practice. Please try again.");
  redirect(`/write/${Id.parse(data)}`);
}

/** Draws a practice set; a paper with no questions yet comes back with a notice. */
export async function startPractice(paper: string, form: FormData) {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("start_practice", {
    p_paper: paper,
    p_count: PracticeCount.parse(form.get("count")),
    p_cases_only: form.get("cases") === "on",
  });
  if (error?.message.includes("no questions to practise"))
    redirect(`/papers/${paper}?practice=none`);
  if (error?.message.includes("no case scenarios to practise"))
    redirect(`/papers/${paper}?practice=nocases`);
  if (error) throw new Error("Could not start practice. Please try again.");
  redirect(`/practice/${Id.parse(data)}`);
}

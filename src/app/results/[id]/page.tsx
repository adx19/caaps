import Link from "next/link";
import { notFound } from "next/navigation";
import { AttemptRow } from "../../../lib/schema/app.ts";
import { supabaseServer } from "../../../lib/supabase/server.ts";

export default async function Result({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("attempts").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  let a = AttemptRow.parse(data);
  // Past the deadline but pg_cron has not run yet (it runs every minute): submit now.
  if (!a.submitted_at && a.deadline_at && Date.parse(a.deadline_at) <= Date.now()) {
    await supabase.rpc("submit_attempt", { p_attempt: id });
    const again = await supabase.from("attempts").select("*").eq("id", id).single();
    a = AttemptRow.parse(again.data);
  }
  if (!a.submitted_at || a.score === null)
    return (
      <>
        <h1>Not submitted yet</h1>
        <p>
          <Link href={`/attempts/${id}`}>Back to the mock</Link>
        </p>
      </>
    );
  const minutes = Math.round((Date.parse(a.submitted_at) - Date.parse(a.started_at)) / 60_000);
  return (
    <>
      <h1>CAAPS score</h1>
      <p className="score figures">
        {a.score} / {a.max_score} ({Math.round((a.score / a.max_score) * 100)}%)
      </p>
      <p className="figures">
        Time used: {Math.min(minutes, 54)} min
        {a.submit_reason === "deadline" ? " (submitted at the time limit)" : ""}
      </p>
      <p>
        <Link href={`/papers/${a.paper}`}>Back to {a.paper} mocks</Link>
      </p>
    </>
  );
}

import Link from "next/link";
import * as z from "zod";
import { AttemptRow } from "../../lib/schema/app.ts";
import { supabaseServer } from "../../lib/supabase/server.ts";

export default async function Results() {
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("attempts")
    .select("*")
    .not("submitted_at", "is", null)
    .order("submitted_at", { ascending: false });
  const attempts = z.array(AttemptRow).parse(data ?? []);
  return (
    <>
      <h1>Results</h1>
      {attempts.length ? (
        <ul>
          {attempts.map((a) => (
            <li key={a.id}>
              <Link href={`/results/${a.id}`}>
                {a.paper} mock, {new Date(a.submitted_at!).toLocaleDateString("en-IN")}:{" "}
                <span className="figures">
                  {a.score} / {a.max_score}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>No submitted mocks yet.</p>
      )}
    </>
  );
}

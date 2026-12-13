import type { Metadata } from "next";
import Link from "next/link";
import * as z from "zod";
import { dateIST } from "../../lib/results.ts";
import { AttemptRow } from "../../lib/schema/app.ts";
import { supabaseServer } from "../../lib/supabase/server.ts";
import { Motif } from "../motif.tsx";
import { SignInPrompt } from "../sign-in-prompt.tsx";

export const metadata: Metadata = { title: "Results" };

export default async function Results() {
  const supabase = await supabaseServer();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims)
    return (
      <>
        <Motif kind="t-account" />
        <h1>Results</h1>
        <SignInPrompt>Sign in with Google to see your results.</SignInPrompt>
      </>
    );
  const { data } = await supabase
    .from("attempts")
    .select("*")
    .not("submitted_at", "is", null)
    .order("submitted_at", { ascending: false });
  const attempts = z.array(AttemptRow).parse(data ?? []);
  return (
    <>
      <Motif kind="t-account" />
      <h1>Results</h1>
      {attempts.length ? (
        <ul className="mock-list">
          {attempts.map((a) => (
            <li key={a.id}>
              <Link href={`/results/${a.id}`}>
                {a.paper} mock, {dateIST(a.submitted_at!)}:{" "}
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

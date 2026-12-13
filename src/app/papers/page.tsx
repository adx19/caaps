import Link from "next/link";
import * as z from "zod";
import { PaperRow } from "../../lib/schema/app.ts";
import { supabaseServer } from "../../lib/supabase/server.ts";

export default async function Papers() {
  const supabase = await supabaseServer();
  const { data } = await supabase.from("papers").select("code, name").order("code");
  const papers = z.array(PaperRow).parse(data ?? []);
  return (
    <>
      <h1>Group I papers</h1>
      {papers.length ? (
        <ul>
          {papers.map((p) => (
            <li key={p.code}>
              <Link href={`/papers/${p.code}`}>
                {p.code}: {p.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>No papers are ready yet.</p>
      )}
    </>
  );
}

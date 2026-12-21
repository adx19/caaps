import Link from "next/link";
import * as z from "zod";
import { supabaseServer } from "../lib/supabase/server.ts";

const PAPERS = {
  1: [
    { code: "P1", name: "Advanced Accounting" },
    { code: "P2", name: "Corporate and Other Laws" },
    { code: "P3", name: "Taxation" },
  ],
  2: [
    { code: "P4", name: "Cost and Management Accounting" },
    { code: "P5", name: "Auditing and Ethics" },
    { code: "P6", name: "Financial Management and Strategic Management" },
  ],
} as const;

const Counts = z.array(z.object({ paper: z.string(), ready: z.number().int() }));

/** Live mocks per paper (absent for a paper not in the database). Counts are public; a failed read shows "Being prepared". */
async function mockCounts() {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("paper_mock_counts").select("paper, ready");
  if (error) {
    console.error(`paper_mock_counts: ${error.message}`);
    return new Map<string, number>();
  }
  return new Map(Counts.parse(data ?? []).map((c) => [c.paper, c.ready]));
}

/** A group's three papers as ledger cards: Group I on the home and papers pages, Group II on the papers page. */
export async function PaperCards({
  group = 1,
  label = "Papers",
}: {
  group?: 1 | 2;
  label?: string;
}) {
  const counts = await mockCounts();
  return (
    <ul className="paper-cards" aria-label={label}>
      {PAPERS[group].map((p) => {
        const ready = counts.get(p.code);
        const body = (
          <>
            <span className="figures">{p.code}</span>
            <span className="paper-name">{p.name}</span>
            <span className="paper-ready">
              {ready ? (
                <>
                  <span className="figures">{ready}</span> mock{ready === 1 ? "" : "s"} ready
                </>
              ) : (
                "Being prepared"
              )}
            </span>
          </>
        );
        return (
          <li key={p.code}>
            {ready === undefined ? (
              <div className="paper-card">{body}</div>
            ) : (
              <Link href={`/papers/${p.code}`} className="paper-card">
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

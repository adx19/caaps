import * as z from "zod";
import { REPORT_REASONS } from "../../src/lib/schema/app.ts";

/** Student reasons plus the re-check pass's own (`pnpm recheck`), which students cannot pick. */
const REASONS = { ...REPORT_REASONS, recheck_failed: "Re-check failed" } as const;

/** Rows from the open_reports() database function. */
export const OpenReports = z.array(
  z.object({
    local_id: z.string(),
    paper: z.string(),
    reports: z.number().int(),
    reasons: z.array(z.enum(Object.keys(REASONS) as [keyof typeof REASONS])),
    notes: z.array(z.string()),
    paused_mocks: z.array(z.string()),
  }),
);
export type OpenReports = z.infer<typeof OpenReports>;

/** Plain-text list for `pnpm reports`. */
export function formatReports(rows: OpenReports): string {
  if (!rows.length) return "No open reports.";
  const blocks = rows.map((r) => {
    const counts = new Map<string, number>();
    for (const reason of r.reasons) counts.set(reason, (counts.get(reason) ?? 0) + 1);
    const reasons = [...counts]
      .map(([k, n]) => `${REASONS[k as keyof typeof REASONS]} x${n}`)
      .join(", ");
    return [
      `${r.local_id} (${r.paper}): ${r.reports} report${r.reports === 1 ? "" : "s"}: ${reasons}`,
      ...r.notes.map((n) => `  Note: ${n}`),
      `  Paused mocks: ${r.paused_mocks.join(", ") || "none"}`,
    ].join("\n");
  });
  return [
    `${rows.length} question${rows.length === 1 ? "" : "s"} with open reports:`,
    "",
    blocks.join("\n\n"),
  ].join("\n");
}

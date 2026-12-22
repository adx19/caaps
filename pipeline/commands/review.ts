import { createClient } from "@supabase/supabase-js";
import * as z from "zod";
import { formatReports, OpenReports } from "../lib/reports.ts";
import type { Ctx } from "./context.ts";

/** A client with the secret key for the project in .env (owner commands only, never the app). */
export function owner(ctx: Ctx) {
  const { supabaseUrl, supabaseSecretKey } = ctx.env;
  if (!supabaseUrl || !supabaseSecretKey)
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set (see .env.example)",
    );
  return createClient(supabaseUrl, supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** `pnpm reports`: unreviewed questions with reports, their reasons, notes and paused mocks. */
export async function reports(ctx: Ctx) {
  const { data, error } = await owner(ctx).rpc("open_reports");
  if (error) throw new Error(`reports: ${error.message}`);
  console.log(formatReports(OpenReports.parse(data)));
}

/** `pnpm review --id <question> --approve|--retire`. */
export async function review(ctx: Ctx, localId: string, status: "approved" | "retired") {
  const { data, error } = await owner(ctx).rpc("review_question", {
    p_local_id: localId,
    p_status: status,
  });
  if (error) throw new Error(`review ${localId}: ${error.message}`);
  const rescored = z.number().int().parse(data);
  console.log(
    status === "approved"
      ? `${localId} approved: shown again in new attempts.`
      : `${localId} retired: full marks for everyone; ${rescored} submitted attempt${rescored === 1 ? "" : "s"} re-scored.`,
  );
}

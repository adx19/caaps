"use server";

import { revalidatePath } from "next/cache";
import * as z from "zod";
import { supabaseServer } from "../../lib/supabase/server.ts";

/** Marks an error log entry revised, or not revised again. */
export async function setRevised(id: string, revised: boolean) {
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("set_revised", {
    p_id: z.guid().parse(id),
    p_revised: revised,
  });
  if (error) throw new Error("Could not update the entry. Please try again.");
  revalidatePath("/errors");
}

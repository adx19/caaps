import { type NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "../../../lib/supabase/server.ts";
import { safeNext } from "../../../lib/safe-next.ts";

/** Google sends the user back here; the code becomes a session cookie. The profile row is made by a database trigger. */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (code) {
    const supabase = await supabaseServer();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  return NextResponse.redirect(new URL("/?signin=failed", url.origin));
}

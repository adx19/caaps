import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "../env.ts";

/** Supabase client in the browser (the signed-in student's session; RLS and the database functions apply). */
export function supabaseBrowser() {
  const env = publicEnv();
  return createBrowserClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

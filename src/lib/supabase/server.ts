import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "../env.ts";

/** Supabase client for server components, server actions and route handlers (the user's session, RLS applies). */
export async function supabaseServer() {
  const env = publicEnv();
  const store = await cookies();
  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (list) => {
          try {
            for (const { name, value, options } of list) store.set(name, value, options);
          } catch {
            // Server components cannot set cookies; src/proxy.ts refreshes the session instead.
          }
        },
      },
    },
  );
}

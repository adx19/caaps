import { randomUUID } from "node:crypto";
import { test as base, expect, type BrowserContext } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { localStack } from "./local-stack.ts";

const stack = localStack();

type Fixtures = {
  /** Service-role client for checking and changing rows behind the browser's back. */
  db: SupabaseClient;
  /** Signs a fresh student into a browser context (its cookies carry the session); deleted after the test. */
  signInStudent: (context: BrowserContext) => Promise<{ id: string }>;
  /** A fresh signed-in student in the test's own context. */
  student: { id: string };
};

export const test = base.extend<Fixtures>({
  // Playwright needs an object pattern here even when no fixture is used.
  // oxlint-disable-next-line no-empty-pattern
  db: async ({}, use) => {
    await use(createClient(stack.url, stack.secretKey, { auth: { persistSession: false } }));
  },
  signInStudent: async ({ db, baseURL }, use) => {
    const made: string[] = [];
    await use(async (context) => {
      const email = `e2e-${randomUUID()}@caaps.test`;
      const password = randomUUID();
      const { data, error } = await db.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (error) throw new Error(error.message);
      made.push(data.user.id);

      // Sign in the way the app's server client does, and hand its cookies to the browser.
      const jar: { name: string; value: string }[] = [];
      const auth = createServerClient(stack.url, stack.publishableKey, {
        cookies: { getAll: () => jar, setAll: (list) => void jar.push(...list) },
      });
      const signIn = await auth.auth.signInWithPassword({ email, password });
      if (signIn.error) throw new Error(signIn.error.message);
      await context.addCookies(jar.map((c) => ({ name: c.name, value: c.value, url: baseURL! })));
      return { id: data.user.id };
    });
    // Deleting a user also deletes their attempts and reports.
    for (const id of made) await db.auth.admin.deleteUser(id);
  },
  student: async ({ signInStudent, context }, use) => {
    await use(await signInStudent(context));
  },
});

export { expect };

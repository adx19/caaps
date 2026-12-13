import { signInWithGoogle } from "./auth/actions.ts";

/** The signed-out state of a page that needs an account: one line of why, and the sign-in button. */
export function SignInPrompt({ children }: { children: string }) {
  return (
    <div className="sign-in-prompt">
      <p>{children}</p>
      <form action={signInWithGoogle}>
        <button type="submit" className="button">
          Sign in with Google
        </button>
      </form>
    </div>
  );
}

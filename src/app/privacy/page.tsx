import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy policy" };

const EMAIL = "pabhijit047@gmail.com";

export default function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p>Last updated: 21 December 2026.</p>

      <h2>Signing in</h2>
      <p>
        You sign in with Google. CAAPS never sees your Google password. Google shares your name,
        email address and profile picture link with CAAPS, and nothing else.
      </p>

      <h2>What CAAPS stores</h2>
      <ul>
        <li>Your name and email address, to sign you in.</li>
        <li>
          Your mock attempts: when you started and submitted, your answers, the questions you marked
          for review, and your scores.
        </li>
        <li>Reports you send about questions, with any note you add.</li>
        <li>
          Your answer writing practice: any answer you type, the marks you give yourself, your error
          log and the text of any AI feedback.
        </li>
      </ul>
      <h2>AI feedback (beta)</h2>
      <p>
        If you ask for AI feedback in answer writing practice, the photo of your answer is sent to
        Google&apos;s Gemini service, which compares it with the question&apos;s marking points.
        CAAPS does not store the photo: it keeps only the text feedback, and the points you missed
        go to your error log.
      </p>
      <p>
        AI feedback runs on Gemini&apos;s free tier, so Google may use uploads to improve its
        products. You agree to this before your first upload. Photograph only your answer.
      </p>

      <h2>Where it is kept</h2>
      <p>
        Your data is stored in a Supabase database in Mumbai, India. The website is served by
        Vercel. CAAPS uses only the cookies needed to keep you signed in.
      </p>

      <h2>What CAAPS does not do</h2>
      <p>No ads, no tracking, and your data is never sold or shared for marketing.</p>

      <h2>Deleting your data</h2>
      <p>
        Email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> from the address you sign in with, and your
        account, attempts, answers and reports will be deleted.
      </p>
    </>
  );
}

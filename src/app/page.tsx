import Link from "next/link";
import { Motif } from "./motif.tsx";

export default function Home() {
  return (
    <>
      <Motif kind="balance-sheet" />
      <h1>Free mock tests for CA Intermediate Group I</h1>
      <p>
        Timed MCQ mocks for Advanced Accounting, Corporate and Other Laws, and Taxation. Each mock:
        23 questions, 30 marks, 54 minutes. No negative marking.
      </p>
      <p>
        <Link href="/papers" className="button">
          Choose a paper
        </Link>
      </p>

      <h2>How the questions are made</h2>
      <p>
        Every question is written by AI ahead of time, based on ICAI's syllabus outlines, revision
        test papers and statutory updates, and the style of past ICAI papers. A second AI pass
        answers it without seeing the key, and code checks the calculations and the options. Only
        questions that pass both are published. No AI runs while you take a mock.
      </p>
      <p>
        Questions a person has not checked yet carry an <span className="badge">Unreviewed</span>{" "}
        badge. If an answer looks wrong, use Report this question in your results. Reported
        questions are checked, then kept or withdrawn; a withdrawn question gives everyone its
        marks.
      </p>

      <h2>Who runs CAAPS</h2>
      <p>CAAPS is free and independent. It is not affiliated with ICAI.</p>
    </>
  );
}

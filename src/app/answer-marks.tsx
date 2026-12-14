/** Class for an option row once its answer is known: the key, or a wrong choice. */
export const markClass = (isKey: boolean, isChosen: boolean) =>
  isKey ? "mark-key" : isChosen ? "mark-wrong" : "";

/** Icon and words for a marked option, so colour is never the only signal. */
export function AnswerMarks({ isKey, isChosen }: { isKey: boolean; isChosen: boolean }) {
  if (!isKey && !isChosen) return null;
  return (
    <span className="marks">
      <svg className="mark-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d={isKey ? "M3 11 l5 5 l9 -12" : "M5 5 l10 10 M15 5 l-10 10"} />
      </svg>
      {isKey && <strong className="tag tag-key">Correct</strong>}
      {isKey && isChosen && <strong className="tag">Your answer</strong>}
      {!isKey && <strong className="tag tag-wrong">Your answer: wrong</strong>}
    </span>
  );
}

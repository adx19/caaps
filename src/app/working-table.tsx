import type { Calc } from "../lib/schema/question.ts";
import { workingRows } from "../lib/working.ts";

/** Step-by-step working of a calculation question, shown under its explanation once the key is known. */
export function WorkingTable({ calc }: { calc: Calc | null | undefined }) {
  const rows = calc ? workingRows(calc) : null;
  if (!rows) return null;
  return (
    <table className="ledger working">
      <caption>Working</caption>
      <thead>
        <tr>
          <th scope="col">Step</th>
          <th scope="col">Working</th>
          <th scope="col">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className={r.answer ? "answer" : undefined}>
            <th scope="row">{r.label}</th>
            <td className="formula">{r.working ?? "Given"}</td>
            <td>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

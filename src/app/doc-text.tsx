import { blocks } from "../lib/descriptive.ts";
import { underlined } from "../lib/schema/descriptive.ts";

/** A descriptive stem: paragraphs and the tables written with | in it. */
export function StemText({ text }: { text: string }) {
  return (
    <>
      {blocks(text).map((b, i) =>
        b.kind === "text" ? (
          <p key={i} className="doc-para">
            {b.text}
          </p>
        ) : (
          <div key={i} className="table-scroll">
            <table className="doc-table">
              <tbody>
                {b.rows.map((r, j) => (
                  <tr key={j}>
                    {r.map((c, k) =>
                      j === 0 ? (
                        <th key={k} scope="col">
                          {c}
                        </th>
                      ) : (
                        <td key={k}>{c}</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ),
      )}
    </>
  );
}

/** A model answer point with its key words underlined. */
export function KeyWords({ text }: { text: string }) {
  return (
    <>
      {underlined(text).map((r, i) =>
        r.key ? <u key={i}>{r.text}</u> : <span key={i}>{r.text}</span>,
      )}
    </>
  );
}

/** "2 marks", "1 mark", "1.5 marks". */
export const marksText = (m: number) => `${m} ${m === 1 ? "mark" : "marks"}`;

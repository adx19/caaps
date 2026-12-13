/** One faint, still CA object behind a page (DESIGN.md section 7). Never used on mock pages. */
export type MotifKind = "ledger" | "t-account" | "balance-sheet";

const INK = "var(--color-ink)";
const PENCIL = "var(--color-pencil)";

const rows = (from: number, to: number, step: number) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

const Tick = ({ x, y }: { x: number; y: number }) => (
  <path d={`M${x} ${y} l5 6 l10 -14`} stroke={PENCIL} strokeWidth="2" fill="none" />
);

/** Double rule under a total. */
const Total = ({ x1, x2, y }: { x1: number; x2: number; y: number }) => (
  <>
    <line x1={x1} x2={x2} y1={y} y2={y} />
    <line x1={x1} x2={x2} y1={y + 4} y2={y + 4} />
  </>
);

function Ledger() {
  const amounts = ["1,25,000", "48,500", "2,10,750", "36,200", "92,400", "5,12,850"];
  return (
    <>
      {rows(60, 500, 28).map((y) => (
        <line key={y} x1="0" x2="400" y1={y} y2={y} />
      ))}
      <line x1="40" x2="40" y1="0" y2="520" stroke={PENCIL} />
      <line x1="110" x2="110" y1="20" y2="500" />
      <line x1="290" x2="290" y1="20" y2="500" />
      <text x="48" y="50">
        Date
      </text>
      <text x="118" y="50">
        Particulars
      </text>
      <text x="300" y="50">
        Amount
      </text>
      {amounts.map((a, i) => (
        <g key={a}>
          <text x="48" y={82 + i * 56}>
            {String(i * 4 + 1).padStart(2, "0")}/04
          </text>
          <text x="118" y={82 + i * 56}>
            {["To Cash", "By Bank", "To Sales", "By Rent", "To Capital", "Balance c/d"][i]}
          </text>
          <text x="392" y={82 + i * 56} textAnchor="end">
            {a}
          </text>
          {i < 5 && <Tick x={270} y={82 + i * 56} />}
        </g>
      ))}
      <Total x1={290} x2={400} y={400} />
    </>
  );
}

function TAccount() {
  const side = (x: number, items: [string, string][], label: string) => (
    <>
      <text x={x + 8} y="54">
        {label}
      </text>
      {items.map(([p, a], i) => (
        <g key={p}>
          <text x={x + 8} y={110 + i * 40}>
            {p}
          </text>
          <text x={x + 170} y={110 + i * 40} textAnchor="end">
            {a}
          </text>
        </g>
      ))}
    </>
  );
  return (
    <>
      <text x="200" y="30" textAnchor="middle">
        Suspense Account
      </text>
      <line x1="0" x2="400" y1="70" y2="70" strokeWidth="2" />
      <line x1="200" x2="200" y1="70" y2="460" strokeWidth="2" />
      {side(
        0,
        [
          ["To Sales", "12,400"],
          ["To Purchases", "3,600"],
          ["To Balance b/d", "2,000"],
        ],
        "Dr.",
      )}
      {side(
        200,
        [
          ["By Debtors", "9,000"],
          ["By Rent", "6,000"],
          ["By Balance c/d", "3,000"],
        ],
        "Cr.",
      )}
      <text x="170" y="400" textAnchor="end">
        18,000
      </text>
      <text x="370" y="400" textAnchor="end">
        18,000
      </text>
      <Total x1={110} x2={174} y={410} />
      <Total x1={310} x2={374} y={410} />
      <Tick x={176} y={150} />
      <Tick x={376} y={190} />
    </>
  );
}

/** On the home page the sheet, its ticks and the stamp drift apart slowly (26, 30 and 34 s loops). */
function BalanceSheet({ float }: { float: boolean }) {
  const drift = (time: string) => (float ? `float ${time}` : undefined);
  const lines: [string, string, string, string][] = [
    ["Share Capital", "10,00,000", "Fixed Assets", "8,40,000"],
    ["Reserves", "2,50,000", "Investments", "1,60,000"],
    ["Loans", "3,00,000", "Inventories", "2,75,000"],
    ["Creditors", "1,20,000", "Debtors", "3,15,000"],
    ["", "", "Cash at Bank", "80,000"],
  ];
  return (
    <>
      <g className={drift("float-30")}>
        <text x="200" y="30" textAnchor="middle">
          Balance Sheet as at 31 March
        </text>
        <rect x="0" y="48" width="400" height="400" fill="none" />
        <line x1="200" x2="200" y1="48" y2="448" />
        <line x1="0" x2="400" y1="84" y2="84" />
        <text x="8" y="72">
          Liabilities
        </text>
        <text x="208" y="72">
          Assets
        </text>
        {lines.map(([l, la, a, aa], i) => (
          <g key={a}>
            <text x="8" y={116 + i * 44}>
              {l}
            </text>
            <text x="192" y={136 + i * 44} textAnchor="end">
              {la}
            </text>
            <text x="208" y={116 + i * 44}>
              {a}
            </text>
            <text x="392" y={136 + i * 44} textAnchor="end">
              {aa}
            </text>
          </g>
        ))}
        <text x="192" y="420" textAnchor="end">
          16,70,000
        </text>
        <text x="392" y="420" textAnchor="end">
          16,70,000
        </text>
        <Total x1={110} x2={196} y={428} />
        <Total x1={310} x2={396} y={428} />
      </g>
      <g className={drift("float-34")}>
        <Tick x={96} y={136} />
        <Tick x={96} y={180} />
        <Tick x={296} y={136} />
        <Tick x={296} y={224} />
        <Tick x={296} y={268} />
        <Tick x={96} y={420} />
        <Tick x={296} y={420} />
      </g>
      <g className={drift("float-26")} stroke={PENCIL} fill={PENCIL}>
        <rect x="236" y="470" width="132" height="36" fill="none" strokeWidth="2" />
        <text x="302" y="494" textAnchor="middle" stroke="none">
          VERIFIED
        </text>
      </g>
    </>
  );
}

export function Motif({ kind, float = false }: { kind: MotifKind; float?: boolean }) {
  return (
    <svg
      className="motif"
      data-motif={kind}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 400 520"
      stroke={INK}
      fill={INK}
      strokeWidth="1"
    >
      {kind === "ledger" ? (
        <Ledger />
      ) : kind === "t-account" ? (
        <TAccount />
      ) : (
        <BalanceSheet float={float} />
      )}
    </svg>
  );
}

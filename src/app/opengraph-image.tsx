import { ImageResponse } from "next/og";

export const alt = "CAAPS: free mock tests for CA Intermediate Group I";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Ledger paper: ruled lines, a pencil margin line, ink title, green line, double rule under the facts.
export default function OpengraphImage() {
  const rules = Array.from({ length: 12 }, (_, i) => 60 + i * 50);
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        padding: "0 120px 0 180px",
        background: "#f6f8f5",
        color: "#1c2b45",
        position: "relative",
      }}
    >
      {rules.map((y) => (
        <div
          key={y}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            top: y,
            height: 2,
            background: "#d6e3dc",
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: 140,
          width: 3,
          background: "#b5534a",
          opacity: 0.6,
        }}
      />
      <div style={{ display: "flex", fontSize: 150, lineHeight: 1 }}>CAAPS</div>
      <div style={{ display: "flex", fontSize: 50, color: "#2e6b52", marginTop: 30 }}>
        Free mock tests for CA Intermediate Group I
      </div>
      <div style={{ display: "flex", flexDirection: "column", alignSelf: "flex-start" }}>
        <div style={{ display: "flex", fontSize: 36, marginTop: 30, paddingBottom: 16 }}>
          23 questions, 30 marks, 23 or 180 minutes
        </div>
        <div style={{ display: "flex", height: 3, background: "#1c2b45" }} />
        <div style={{ display: "flex", height: 3, marginTop: 5, background: "#1c2b45" }} />
      </div>
    </div>,
    size,
  );
}

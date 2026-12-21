import type { Metadata } from "next";
import { Motif } from "../motif.tsx";
import { PaperCards } from "../paper-cards.tsx";

export const metadata: Metadata = { title: "Papers" };

export default function Papers() {
  return (
    <>
      <Motif kind="ledger" />
      <h1>Group I papers</h1>
      <PaperCards />
      <h2>Group II papers</h2>
      <PaperCards group={2} label="Group II papers" />
    </>
  );
}

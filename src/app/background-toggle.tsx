"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

const KEY = "caaps-background";
const EVENT = "caaps-background";
type State = "playing" | "paused";
// This visit's choice, so the toggle still works when storage is blocked.
let chosen: State | null = null;

/** Stored choice, else paused under reduced motion. Storage can be blocked, so every access is guarded. */
function read(): State {
  if (chosen) return chosen;
  try {
    const v = localStorage.getItem(KEY);
    if (v === "playing" || v === "paused") return v;
  } catch {
    // Private mode or blocked storage: fall back to the system setting.
  }
  return matchMedia("(prefers-reduced-motion: reduce)").matches ? "paused" : "playing";
}

const subscribe = (fn: () => void) => {
  addEventListener(EVENT, fn);
  return () => removeEventListener(EVENT, fn);
};

/** "Pause background" / "Play background" in the footer of the home page (the only page whose motif moves). */
export function BackgroundToggle() {
  const home = usePathname() === "/";
  const state = useSyncExternalStore<State | null>(subscribe, read, () => null);

  useEffect(() => {
    if (state) document.documentElement.dataset.background = state;
  }, [state]);

  if (!home || !state) return null;
  const next: State = state === "playing" ? "paused" : "playing";
  return (
    <p>
      <button
        type="button"
        className="button button-quiet"
        onClick={() => {
          chosen = next;
          try {
            localStorage.setItem(KEY, next);
          } catch {
            // Not remembered after this visit, but still applied now.
          }
          dispatchEvent(new Event(EVENT));
        }}
      >
        {state === "playing" ? "Pause background" : "Play background"}
      </button>
    </p>
  );
}

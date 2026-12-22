"use client";

import { useSyncExternalStore } from "react";

const KEY = "caaps-theme";
const EVENT = "caaps-theme";
type Theme = "light" | "dark";
const dark = () => matchMedia("(prefers-color-scheme: dark)");

/**
 * Runs in <head> before the page paints: the student's stored choice, else the system setting, as
 * <html data-theme>. Kept as a string so layout.tsx can inline it (no flash of the other theme).
 */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${KEY}")}catch(e){}if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;

const stored = (): Theme | null => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "dark" || v === "light" ? v : null;
  } catch {
    return null; // Blocked storage: the system setting applies.
  }
};
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** Follows the system setting while the student has not chosen; re-renders on a choice. */
const subscribe = (fn: () => void) => {
  const mq = dark();
  const onSystem = () => {
    if (stored()) return;
    document.documentElement.dataset.theme = mq.matches ? "dark" : "light";
    fn();
  };
  mq.addEventListener("change", onSystem);
  addEventListener(EVENT, fn);
  return () => {
    mq.removeEventListener("change", onSystem);
    removeEventListener(EVENT, fn);
  };
};

/** "Dark theme" / "Light theme" in the footer of every page; the choice is remembered in this browser. */
export function ThemeToggle() {
  const theme = useSyncExternalStore<Theme | null>(subscribe, read, () => null);
  if (!theme) return null;
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <p>
      <button
        type="button"
        className="button button-quiet"
        onClick={() => {
          document.documentElement.dataset.theme = next;
          try {
            localStorage.setItem(KEY, next);
          } catch {
            // Not remembered after this visit, but still applied now.
          }
          dispatchEvent(new Event(EVENT));
        }}
      >
        {next === "dark" ? "Dark theme" : "Light theme"}
      </button>
    </p>
  );
}

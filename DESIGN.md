# CAAPS design system: "Audit report ledger"

Source: the locked design direction in the project scope (5 Dec 2026) and the tokens in `src/app/globals.css`. Values marked `Inferred:` are not in the locked direction and not yet built; every other value was confirmed in the block 6 design pass (13 Dec 2026).

## 1. Visual Theme & Atmosphere

- A CA's working papers: ruled ledger paper, navy ink, green for what is right and done, brass for what needs attention.
- Calm and exam-like. Nothing flashes, nothing is red, nothing moves during a mock.
- Recognisable by: serif headings, typewriter figures, thin ruled lines, double rules under totals, and one faint CA object behind each page (ledger table, T-account, balance sheet).
- Density: reading density, not dashboard density. One column of text at a readable measure.
- Light theme (Ledger paper) and dark theme (Night ledger), on every page including mocks and answer writing. The system setting decides until the student presses "Dark theme" or "Light theme" in the footer; that choice is remembered in this browser.

## 2. Color Palette & Roles

| Token                           | Hex       | Role                                                                                      |
| ------------------------------- | --------- | ----------------------------------------------------------------------------------------- |
| `--color-paper` (Ledger paper)  | `#F6F8F5` | Page background, text on green buttons                                                    |
| `--color-rule` (Ruled line)     | `#D6E3DC` | Dividers, ruled lines, double rules, quiet borders                                        |
| `--color-ink` (Ink navy)        | `#1C2B45` | All body text, headings, current-question border                                          |
| `--color-green` (Ledger green)  | `#2E6B52` | Actions (buttons, links), selected option, answered question, correct answer, CAAPS score |
| `--color-brass` (Brass)         | `#B7862F` | Timer in the last 5 minutes, marked for review, "Unreviewed" badge border, highlights     |
| `--color-pencil` (Audit pencil) | `#B5534A` | Margin line and audit ticks in motifs only. Never for UI state                            |
| `--color-coral` (Soft coral)    | `#C96F5B` | Outcome line beside "Wrong". Never an alarm red                                           |
| `--color-wrong` (Deep coral)    | `#984A38` | Wrong choice: 2px border, cross and "Your answer: wrong". Coral darkened for sunlight     |
| `--color-wrong-fill`            | `#F8E6E1` | Light coral fill of a wrong choice                                                        |
| `--color-key-fill`              | `#E3EFE8` | Light green fill of the key                                                               |
| `--color-night` (Night ledger)  | `#141C2B` | Dark theme page background                                                                |
| `--color-surface` (Surface)     | `#FFFFFF` | Cards, case box, navigator cells, fields (raised from paper)                              |

Contrast on `--color-paper` (WCAG 2.2):

- Ink: about 13:1. Any size.
- Green: about 5.9:1. Any size; paper on green also about 5.9:1.
- Pencil: about 4.6:1. Just passes for text, but it is reserved for motifs.
- Brass: about 3.0:1. Large text (24px and up) and non-text marks only. Never small brass text.
- Coral: about 3.3:1. Borders, ticks and icons only; the text next to it stays ink.
- Answer marks (checked by `src/lib/marks.test.ts`): green on paper 5.9:1 and on its fill 5.3:1; deep coral on paper 5.8:1 and on its fill 5.2:1; ink on either fill over 11:1. All pass AA for text and 3:1 for borders and icons, with room for bright sunlight.
- Rule: about 1.2:1. Decoration only. Never the only border that shows where a control is.

### Night ledger (dark theme)

Set as `<html data-theme="dark">` by a small script in `<head>` before the page paints. Only these tokens change; every rule uses the tokens, so no page needs its own dark styles. Checked in both themes by `src/lib/theme.test.ts` (tokens) and `e2e/theme.e2e.ts` (the contrast each page actually renders, laptop and phone).

| Token                | Hex       | Contrast                                    |
| -------------------- | --------- | ------------------------------------------- |
| `--color-paper`      | `#141C2B` | Page background; words on green buttons 8:1 |
| `--color-surface`    | `#1C2638` | Cards and fields                            |
| `--color-rule`       | `#3A4963` | Decoration only                             |
| `--color-ink`        | `#E4E9E5` | 13.9:1 on paper, 12.4:1 on surface          |
| `--color-green`      | `#72C29C` | 8:1 on paper, 7.2:1 on surface              |
| `--color-brass`      | `#D9A94C` | 7.9:1 on paper                              |
| `--color-pencil`     | `#D98478` | Motifs only                                 |
| `--color-coral`      | `#E0907C` | Outcome line only                           |
| `--color-key-fill`   | `#1E3A2E` | Green on it 5.8:1, ink 10:1                 |
| `--color-wrong`      | `#EF9A86` | 7.8:1 on paper, 6.4:1 on its fill           |
| `--color-wrong-fill` | `#3D2622` | Ink on it 11.4:1                            |

Motifs drop from 7% to 5% opacity on the dark ground, where light lines read stronger.

Colour is never the only signal: correct/wrong also carry a word or tick, answered/marked also carry a shape or label.

## 3. Typography Rules

### Font Family

- Headings and the CAAPS score: **Young Serif** (400 only), fallback Georgia, serif. Token `--font-heading`.
- Body, questions, options, buttons: **Literata**, fallback Georgia, serif. Token `--font-body`.
- Figures only (timer, marks, question numbers, amounts, ledger columns): **Courier Prime**, fallback "Courier New", monospace. Token `--font-figures`. Never for words or labels.
- All three are Google Fonts under the SIL Open Font License, self-hosted through `next/font`.
- Answer writing pages only: **Tinos** (Google Fonts, Apache License 2.0), fallback "Times New Roman", serif. Token `--font-doc`.

### Hierarchy

| Role                       | Font          | Size                   | Weight | Line Height | Letter Spacing | Notes                                |
| -------------------------- | ------------- | ---------------------- | ------ | ----------- | -------------- | ------------------------------------ |
| Page title (h1)            | Young Serif   | `2rem`                 | 400    | 1.2         | 0              | One per page                         |
| Section title (h2)         | Young Serif   | `1.5rem`               | 400    | 1.2         | 0              |                                      |
| CAAPS score                | Young Serif   | `2.5rem`               | 400    | 1.2         | 0              | Green; double rule under it          |
| Brand "CAAPS"              | Young Serif   | `1.25rem`              | 400    | 1.2         | 0              | Ink, no underline                    |
| Question stem              | Literata      | `1.0625rem`            | 400    | 1.6         | 0              | Max `70ch`                           |
| Body, options, buttons     | Literata      | `1rem`                 | 400    | 1.6         | 0              | Buttons 400 too                      |
| Small print, footer, badge | Literata      | `0.8rem` to `0.875rem` | 400    | 1.5         | 0              |                                      |
| Timer                      | Courier Prime | `1.5rem`               | 400    | 1           | 0              | `font-variant-numeric: tabular-nums` |
| Marks, numbers, amounts    | Courier Prime | inherit                | 400    | inherit     | 0              | Indian digit grouping (12,34,567)    |

No italic accent words in headings. No all-caps labels except the "VERIFIED" stamp motif.

## 4. Component Stylings

### Buttons

- Primary (`.button`): green background, paper text, `1px solid` green border, radius `4px`, padding `0.5rem 1rem`, Literata 1rem.
- Quiet (`.button-quiet`): transparent background, green text, green border.
- Hover: primary darkens to `color-mix(in oklab, var(--color-green), black 15%)`; quiet gets a `color-mix(in oklab, var(--color-green), transparent 92%)` fill.
- Active: `translateY(1px)`, no shadow.
- Focus: `2px solid` green outline, offset `2px` (global `:focus-visible`).
- Disabled: 50% opacity, `cursor: not-allowed`, still readable.
- Min touch target 44px (`--tap: 2.75rem`) tall on phones; links styled as buttons (`a.button`) too.
- Never pill-shaped. Radius stays `4px`.

### Cards & Containers

- No cards for lists. Lists are ledger rows: full-width rows split by `1px solid` rule lines (`.mock-list`).
- One exception, the home page paper cards (`.paper-card`): white surface, `1px solid` rule border, radius `4px`, no shadow, no lift. Code in Courier Prime, name in Young Serif 1.25rem (green and underlined when it links), status ("3 mocks ready" or "Being prepared") under a `3px double` rule. Hover: border turns ink. A paper not loaded yet is not a link.
- Sample question (`.sample`, home hero only): white sheet ruled every `2rem` with the rule colour at 60%, `3px double` rule left margin, padding `1.5rem` (`1rem` on phones). "Sample" tag, Q-number and marks in Courier Prime, case text with a `3px` rule left border, four static option rows (the key: green border, green 8% fill, "Key" tag and a green tick), then "CAAPS score 21 / 30" with the figures in green Courier Prime 1.5rem over a `3px double` ink rule. Not interactive.
- Audit trail (`.audit-trail`): ledger rows with a green tick (20px, stroke 2.5) beside a Young Serif 1.125rem label and the text; the open last row has a `2px` brass square instead of a tick. No numbers.
- Ledger rows (`.mock-list`) and tables (`.ledger`) sit on a white sheet with a `1px solid` rule border; table headings in Young Serif, number columns right-aligned with their headings; tighter padding and 0.875rem below 600px.
- Working table (`working-table.tsx`, results review and practice, under the explanation of a calculation question, right or wrong): a `.ledger` table captioned "Working" in Young Serif; columns Step, Working (left-aligned, the formula in words with × and ÷, "Given" for given figures, wraps on a phone), Amount (right-aligned, Indian grouping); the answer row is bold under a double rule and carries its unit (₹, %, days).
- One "Take mock" form per paper: a "Timer" fieldset of `.option-inline` radio rows ("23 min (exam pace)" checked, "180 min (relaxed)", "Full paper: 180 min" when Part II exists), a "Next:" line naming the mock it serves, and one primary "Take mock" button. While a mock is open the form gives way to "In progress: <title>" and a primary "Resume" link. A single checkbox beside buttons ("Case scenarios only") is an `.option` row as wide as its words (`.option-inline`).
- Signed-out pages that need an account show one line of why and the "Sign in with Google" button (`SignInPrompt`).
- Your ledger (`/ledger`, header link when signed in): avatar (56px, radius 4px) and name, Totals and By paper tables, a score trend per paper (ink line on ruled lines at 0/10/20/30, green dots, with a table of the same data), an activity grid (12 weeks, 14px cells, green for a day with a submitted mock), weakest chapters and recent attempts as ledger rows. Ledger motif. Personal only.
- Feature row (`.features`): 4 columns on laptops, 2 from 600px, 1 on phones; each item under a `3px double` rule.
- Case box (`.case`): white surface, `3px solid` rule left border (margin line), padding `1rem`. Shown above each question of the case.
- Dialog (`<dialog>`): paper or white surface, `1px solid` rule border, radius `4px`, backdrop `rgb(28 43 69 / 0.4)`, `overscroll-behavior: contain`.

### Inputs & Forms

- Answer option (`.option`): a whole-row label around a native radio, padding `0.5rem 1rem`, radius `4px`, gap `0.5rem` below.
  - Default: border must reach 3:1 against paper (`--color-option-border`: `color-mix(in oklab, var(--color-ink), transparent 60%)`); the rule colour alone is too faint.
  - Hover: white fill.
  - Checked: green border, plus a faint green fill (`--color-green-tint`: green at 8%).
  - Focus: the radio's focus ring shows on the row (`:has(:focus-visible)`).
  - Closed attempt: options disabled, no hover.
- Option letters A to D in Courier Prime.

### Navigation

- Site header: brand left, links right (Papers, Results, sign in/out), `1px solid` rule under it.
- Footer: `3px double` rule above it (the ledger "total" line), 0.875rem text.
- Question navigator (`.navigator`): grid of 2.5rem square cells, 6 per row, Courier Prime numbers.
  - Unanswered: white cell, rule border.
  - Answered: green fill, paper number.
  - Marked for review: `2px` brass inset outline (also on answered cells).
  - Current: `2px solid` ink border, `aria-current="step"`.
  - A legend under the grid names each state in words (Answered, Not answered, Marked for review, Current); each cell's accessible name says it too ("Question 3, answered, marked for review").

### Badges / Tags

- "Unreviewed" (`.badge`): Literata 0.8rem, ink text, `1px solid` brass border, radius `4px`, padding `0 0.5rem`. No fill.
- Status words on the paper page ("In progress", "Taken"): plain ink text, no pill.

### Links / Interactive States

- Links: green, underlined. Hover: thicker underline (`text-decoration-thickness: 2px`).
- Timer:
  - Normal: ink, Courier Prime 1.5rem.
  - Last 5 minutes: brass. Never flashes, never animates.
  - At 0: shows `00:00` and the mock submits itself.
- Save state: "Not saved yet: check your connection..." in ink with `role="alert"`, shown only after 3 failed tries.
- Answer marks (results review and practice, one component `answer-marks.tsx`): the key row gets a `2px solid` green border, `--color-key-fill`, a green tick and a "Correct" tag (plus a "Your answer" tag if chosen); a wrong choice gets a `2px solid` `--color-wrong` border, `--color-wrong-fill`, a cross and a "Your answer: wrong" tag. Tags are white with a coloured border and text, 0.875rem, at the row's right end (they wrap under the option on a phone). Other options stay `1px` rows with no mark. Under the options the outcome line says "Correct", "Wrong" or "Not answered".

### Answer writing (descriptive pages only)

- `/write/[id]` (answer writing practice, Part II of a full-paper mock, self-marking after it): a white document panel (`.doc`, 70ch, 1px rule border) set in **Tinos** (Apache 2.0, `--font-doc`), the only place Tinos is used.
- Sticky bar above it: timer (mock only), "Question n of N", zoom buttons A− / A+ (aria-labels Zoom out / Zoom in, steps 0.875-1.75 of 1.0625rem through `--doc-zoom`), and one link back (Part I: MCQs, Back to results, or Back to the paper).
- One question per screen, vertical scroll; Previous / Next question at the bottom. Stem tables (`|` lines) are bordered `.doc-table`, scrolling sideways inside their own box on a phone.
- Optional typing box under the question; it is saved 0.8 s after typing stops, on leaving the box and on leaving the page.
- Model answer (`region` "Model answer"): a 2px green rule above, one checkbox row per marking point (44px tall), key words underlined in green (2px), "Marking key: ..." in green below the point, the working table under a numerical point. "Save my marks" then the total in a status line.
- AI feedback (beta), answer writing practice only (`region` "AI feedback (beta)", under the typing box): a 1px rule above, a hint line, the consent checkbox row until the student agrees, a labelled photo input, one solid button "Get AI feedback", "Uploads left today: n of 5." in a status line, errors in an alert. Results: Covered points on the answer key's green fill with a 3px green left rule, Missed points on the wrong fill with a 3px coral left rule, each "marking key: comment", then Suggestions. Photos are shrunk in the browser to 2000 px JPEG before upload.
- Full-paper results add Part I, Part II (choice rule; "n questions not marked yet") and Total in Courier Prime, with a "Mark Part II" link.
- My error log (`/errors`): Paper and Chapter selects with a Show button (GET form), entries as ledger rows (`article`), revised entries at 75% opacity with a "Revised" badge, one quiet button "Mark revised" / "Mark not revised".

## 5. Layout Principles

### Page Composition

- Every page: header, one `main` column, footer.
- Home: column widens to `72rem`. Hero: heading (Young Serif, `clamp(2.25rem, 1.5rem + 3vw, 3.25rem)`), copy and "Choose a paper" left, sample question right (`minmax(0, 1fr) minmax(0, 26rem)`) on laptops, below on phones; then Papers (3 cards), How the questions are made (audit trail), What you get (feature row), Who runs CAAPS. Sections `2.5rem` apart.
- Papers list: h1, then a ledger-row list of the three Group I papers.
- Paper page: h1 paper name, one line of rules ("Each mock: 23 questions, 30 marks, 23 minutes. No negative marking."), "Start a random mock" button, then ledger rows of named mocks (name, status, Start/Resume).
- Mock runner: sticky bar (timer, saved state, navigator toggle on phones, Submit) over the question column; navigator to the right on laptops.
- Paper page, under the mocks: "Practice" heading, one line on how it works, three quiet buttons (Practise 10, 25 or 50 questions).
- Practice (`/practice/[id]`): h1 "<paper> practice", the runner bar (stopwatch counting up, answered, correct, Finish practice) over one question column (max `52rem`), no navigator, no motif, nothing moves. After an answer: options lock, the key and a wrong choice get the answer marks (section 4), Correct or Wrong as an outcome line, the explanation, then "Report this question". A reload resumes at the first unanswered question. "Practice set done" shows answered, correct and time used; nothing is saved to the score or Your ledger.
- Results: CAAPS score with double rule under it, %, time used, then topic accuracy rows (v1 block 5).

### Spacing System

| Token       | Value     |
| ----------- | --------- |
| `--space-1` | `0.25rem` |
| `--space-2` | `0.5rem`  |
| `--space-3` | `1rem`    |
| `--space-4` | `1.5rem`  |
| `--space-5` | `2.5rem`  |

Use only these steps.

### Grid & Container

- Every page: header, main and footer share `min(100% - 2rem, 72rem)`; reading text (paragraphs, lists, tables, h1, h2) keeps `max-width: 70ch`. h1 `clamp(2rem, 1.6rem + 1.5vw, 2.5rem)` (home larger).

- Text pages: `width: min(100% - 2rem, 70ch)`, centred.
- Mock runner on laptops: `min(100% - 2rem, 72rem)`, grid `1fr 18rem`, gap `1.5rem`.

### Section Rhythm

- `main` padding block `2.5rem`. Between sections `1.5rem`. Ledger rows `0.5rem` block padding.
- Double rule (`3px double` rule) under totals: score, footer top.

### Border Radius Scale

- `--radius: 4px` everywhere. No other radius.

## 6. Depth & Elevation

| Level | Treatment                                      | Use                       |
| ----- | ---------------------------------------------- | ------------------------- |
| 0     | Paper, no border                               | Page                      |
| 1     | White surface, rule border or rule left border | Case box, navigator cells |
| 2     | Sticky, paper background, rule bottom border   | Runner bar                |
| 3     | `<dialog>` with backdrop, no shadow            | Submit confirm            |
| Sheet | Fixed to bottom, paper, `3px double` rule top  | Navigator on phones       |

No drop shadows, no blur, no gradients. Depth comes from rules and white surfaces.

## 7. Do's and Don'ts

### Do

- Use the tokens; never a raw hex in components except surface white.
- Put each page's single motif behind content: ledger table on the papers list and paper pages, T-account on results, balance sheet on the home page. None on mock pages. Static, except on the home page: there the balance sheet, its ticks and the VERIFIED stamp drift by `6px, -10px` in 26, 30 and 34 s loops (`.float`, transform only), off with `prefers-reduced-motion`. Nothing moves on any other page, and nothing at all on mock pages.
- Keep motifs faint: `--motif-opacity` 7% on laptops, 5% below 900px; ink lines and Courier Prime figures, pencil only for audit ticks and the VERIFIED stamp. One `<Motif>` SVG per page (`src/app/motif.tsx`), fixed top right (bottom right on phones); on the home page it scrolls with the hero, behind the heading, `aria-hidden`, `pointer-events: none`, `z-index: -1`, never on mock pages.
- Use Courier Prime for every number a student compares: timer, marks, scores, question numbers.
- Use the double rule under totals.
- Respect `prefers-reduced-motion` (all motion off).

### Don't

- No cream background, no italic accent words in headings, no "01/02/03" section labels, no monospace labels for words, no pill buttons.
- No red, no flashing, no countdown animation, no motion during a mock.
- No pass/fail labels, no crowd stats.
- No brass or base coral text below 24px. Small wrong-answer words use deep coral `--color-wrong` only.
- No cards inside cards, no shadows.

## 8. Responsive Behavior

- One breakpoint: `900px`.
- Below 900px: single column; navigator is a bottom sheet opened by the "Questions" toggle in the sticky bar; sheet hidden with `visibility: hidden` when closed so its buttons are out of the tab order.
- 900px and up: question left, navigator sticky on the right (`top: 4rem`), toggle hidden.
- Touch targets at least 44px on phones; navigator cells 2.5rem (40px) grow to 2.75rem below 900px.
- Header links wrap; no hamburger menu (four links when signed in: Papers, Results, Your ledger, My error log).

## 9. Quick Reference

- Primary colours: paper `#F6F8F5`, ink `#1C2B45`, green `#2E6B52`, brass `#B7862F`, rule `#D6E3DC`.
- Type: Young Serif headings and score, Literata for all words, Courier Prime for numbers only.
- Components: ledger rows not cards; 4px radius; green primary button; brass for attention; coral only for wrong answers on results and practice.
- Structure: header, single 70ch column, footer with double rule; runner widens to 72rem with a right navigator above 900px.
- Short brief: "Ledger paper background, navy ink, ruled lines, green actions, brass timer at the end, serif headings, typewriter figures, one faint CA object behind the page, calm and still."

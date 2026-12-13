# SAEWS design system

SAEWS uses a data-dense dashboard for historical academic support. The main layout pairs broad learning activity with a compact risk distribution and exposes review actions in a dedicated queue. The timeline motif and path-based brand symbol identify the research workspace.

| Role | Light | Dark |
| --- | --- | --- |
| Canvas | `#F3F6F8` | `#111D29` |
| Surface | `#FFFFFF` | `#192838` |
| Main text | `#142A3B` | `#ECF4F7` |
| Intelligence accent | `#087C69` | `#73E0BE` |
| High risk text | `#A8333D` | `#FFABB3` |
| Moderate risk text | `#8A5008` | `#FFD594` |
| Low risk text | `#107454` | `#A0EFD0` |

Manrope Variable carries headings and interface copy. IBM Plex Mono identifies pseudonyms and artifact versions. Numeric comparison uses tabular figures. Surfaces use 7–13 px radii, 15 px panel gaps, and a single border plus soft elevation.

Desktop navigation remains near the data with a persistent rail. Tablet and mobile use a keyboard-accessible dialog. The attention queue changes its row layout on narrow screens. Wide analytical tables keep their scroll inside the table wrapper. Reusable components include the context controls, disclosure, buttons, risk badges, probabilities, keyboard-search dialog, chart wrapper, and status feedback.

Use semantic text alongside risk colors. Use units, descriptive legends, and accessible tabular values for charts. Keep motion brief and honor reduced-motion preferences. Use CSS variables from `apps/web/app/globals.css` as the implementation source of truth.

UI/UX Pro Max generated a data-dense analytics direction. SAEWS applies its contextual metrics, state-specific colors, and filter recommendations. The original learning-path motif, mint on navy palette, and typography reflect the product’s academic context.

import { signal } from "nsh";
import { later } from "../../i18n";
import type { PaperName } from "../../theme";

// The reader's display choices. They apply to every book and last for the session.

export const paperName = signal<PaperName>("dark");
export const typeface = signal<"serif" | "sans">("serif");
/** The EPUB text size in points. */
export const textSize = signal(19);
export const textSizes = { min: 14, max: 30 };
/** The EPUB line height as a multiple of the text size. */
export const leading = signal(1.6);
export const leadings = [
  { label: later("Tight"), value: 1.4 },
  { label: later("Normal"), value: 1.6 },
  { label: later("Loose"), value: 1.9 },
];
/** EPUB chapters turn a screen at a time, or scroll freely. */
export const flow = signal<"paged" | "scroll">("paged");
/** Comic pages fill the height of the window, or its width. */
export const fit = signal<"height" | "width">("height");
/** Comics show one page or a two-page spread. */
export const spread = signal<"single" | "double">("single");
/** Right-to-left reading chosen for a comic, by book ID; otherwise the file's own direction applies. */
export const direction = signal<Record<string, boolean>>({});
/** PDF zoom steps, relative to the whole page in view. */
export const zooms = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

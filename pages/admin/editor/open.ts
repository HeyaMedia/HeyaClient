import { signal } from "nsh";
import { openSection } from "../../../store";

/** The item that the page "Metadata editor" goes to when it opens. */
export const wanted = signal<string | undefined>(undefined);
export function openInEditor(id: string) {
  wanted.set(id);
  openSection("Settings", "Metadata editor");
}

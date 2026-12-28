// The links of the open section, for the menu that slides out on a phone. A page's sidebar
// offers them; pages without a sidebar keep those of the section they were opened from.
import { signal, untracked } from "nsh";
import type { Tab } from "../store";
import type { SideGroup } from "./Sidebar";

export interface SideLinks {
  tab: Tab;
  groups: () => SideGroup[];
  active: () => string;
  select: (name: string, id?: string) => void;
}
export const sideLinks = signal<SideLinks | undefined>(undefined);
export function offerLinks(links: SideLinks) {
  queueMicrotask(() => {
    if (untracked(sideLinks) !== links) sideLinks.set(links);
  });
}

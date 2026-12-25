// Where a page of Settings or Administration is.
import type { PathPart } from "../../components/Path";
import { enterPage } from "../../shell/focus";
import { openSection } from "../../store";

const go = (area: string) => () => enterPage(() => openSection("Settings", area));

/** Settings > Administration > the page that holds this one, when there is such a page. */
export const settingsPath = (area: string, admin: boolean, under?: string): PathPart[] => [
  { id: "settings-index", label: "Settings", open: go("") },
  ...(admin
    ? [{
      id: "settings-administration",
      label: "Administration",
      open: area === "Dashboard" ? undefined : go("Dashboard"),
    }]
    : []),
  ...(under && under !== area ? [{ id: "settings-under", label: under, open: go(under) }] : []),
];

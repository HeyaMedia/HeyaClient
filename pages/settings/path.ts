// Where a page of Settings or Administration is.
import type { PathPart } from "../../components/Path";
import { said, t } from "../../i18n";
import { enterPage } from "../../shell/focus";
import { openSection } from "../../store";

const go = (area: string) => () =>
  enterPage(() => area === "Profile" ? openSection("Profile") : openSection("Settings", area));

/** Settings > Administration > the page that holds this one, when there is such a page. */
export const settingsPath = (area: string, admin: boolean, under?: string): PathPart[] => [
  { id: "settings-index", label: t("Settings"), open: go("settings-index") },
  ...(admin
    ? [{
      id: "settings-administration",
      label: t("Administration"),
      open: area === "Dashboard" ? undefined : go("Dashboard"),
    }]
    : []),
  ...(under && under !== area
    ? [{ id: "settings-under", label: said(under), open: go(under) }]
    : []),
];

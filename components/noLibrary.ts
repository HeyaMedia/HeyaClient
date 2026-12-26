import { t } from "../i18n";
import { rights } from "../api/rights";
import { openSection } from "../store";

const owner = () => !!rights()?.admin;
const libraries = () => openSection("Settings", "Libraries");

/**
 * What a page says while no library feeds it. The owner gets the way to add
 * one. A guest learns whom to ask. `kind` names the media, as "movies".
 */
export const noLibrary = (kind: string | undefined, press: () => void, action: string) =>
  owner()
    ? {
      title: kind ? t("No {kind} yet", { kind }) : t("Add your first library"),
      text: kind
        ? t("Add a library with {kind}, and they appear here.", { kind })
        : t("Choose a folder with movies, TV shows, music or books. Heya sorts what it finds."),
      action: kind ? t("Open Libraries") : t("Add a library"),
      press: libraries,
    }
    : {
      title: kind ? t("No {kind} shared with you", { kind }) : t("No shared libraries"),
      text: kind
        ? t("Ask the server owner to share a library with {kind}.", { kind })
        : t("Ask the server owner to share a library."),
      action,
      press,
    };

/** What a page says while its libraries hold nothing that Heya has found. */
export const noTitles = (title: string, press: () => void, action: string) => ({
  title,
  text: t("Titles appear here while Heya scans the library."),
  ...(owner() ? { action: t("Open Libraries"), press: libraries } : { action, press }),
});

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
      title: kind ? "No " + kind + " yet" : "Add your first library",
      text: kind
        ? "Add a library with " + kind + ", and they appear here."
        : "Choose a folder with movies, TV shows, music or books. Heya sorts what it finds.",
      action: kind ? "Open Libraries" : "Add a library",
      press: libraries,
    }
    : {
      title: kind ? "No " + kind + " shared with you" : "No shared libraries",
      text: "Ask the server owner to share a library" + (kind ? " with " + kind : "") + ".",
      action,
      press,
    };

/** What a page says while its libraries hold nothing that Heya has found. */
export const noTitles = (title: string, press: () => void, action: string) => ({
  title,
  text: "Titles appear here while Heya scans the library.",
  ...(owner() ? { action: "Open Libraries", press: libraries } : { action, press }),
});

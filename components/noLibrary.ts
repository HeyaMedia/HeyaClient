import { later, said, t } from "../i18n";
import { rights } from "../api/rights";
import { openSection } from "../store";

const owner = () => !!rights()?.admin;
const libraries = () => openSection("Settings", "Libraries");

/** The media a page is about. */
type Kind = "movies" | "TV shows" | "books" | "music";

const nothing: Record<Kind, string> = {
  movies: later("No movies yet"),
  "TV shows": later("No TV shows yet"),
  books: later("No books yet"),
  music: later("No music yet"),
};
const addOne: Record<Kind, string> = {
  movies: later("Add a library with movies, and they appear here."),
  "TV shows": later("Add a library with TV shows, and they appear here."),
  books: later("Add a library with books, and they appear here."),
  music: later("Add a library with music, and they appear here."),
};
const notShared: Record<Kind, string> = {
  movies: later("No movies shared with you"),
  "TV shows": later("No TV shows shared with you"),
  books: later("No books shared with you"),
  music: later("No music shared with you"),
};
const askOwner: Record<Kind, string> = {
  movies: later("Ask the server owner to share a library with movies."),
  "TV shows": later("Ask the server owner to share a library with TV shows."),
  books: later("Ask the server owner to share a library with books."),
  music: later("Ask the server owner to share a library with music."),
};
export const nothingYet = (kind: Kind) => said(nothing[kind]);

/**
 * What a page says while no library feeds it. The owner gets the way to add
 * one. A guest learns whom to ask.
 */
export const noLibrary = (kind: Kind | undefined, press: () => void, action: string) =>
  owner()
    ? {
      title: kind ? nothingYet(kind) : t("Add your first library"),
      text: kind
        ? said(addOne[kind])
        : t("Choose a folder with movies, TV shows, music or books. Heya sorts what it finds."),
      action: kind ? t("Open Libraries") : t("Add a library"),
      press: libraries,
    }
    : {
      title: kind ? said(notShared[kind]) : t("No shared libraries"),
      text: kind ? said(askOwner[kind]) : t("Ask the server owner to share a library."),
      action,
      press,
    };

/** What a page says while its libraries hold nothing that Heya has found. */
export const noTitles = (title: string, press: () => void, action: string) => ({
  title,
  text: t("Titles appear here while Heya scans the library."),
  ...(owner() ? { action: t("Open Libraries"), press: libraries } : { action, press }),
});

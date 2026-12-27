import { expect, test } from "nsh/test";
import { homeRowsOf } from "./browseScope";
import type { BrowseEvent } from "./events";

const change = (kind: string, sections: string[], op = "add") =>
  ({
    type: "catalog",
    changes: [{ id: "a", library_id: "l", kind, op, sections, parent_id: null }],
  }) as unknown as BrowseEvent;

test("a change of the library reads only the rows of Home for its kind", () => {
  const sorted = (events: BrowseEvent[]) => homeRowsOf(events)?.sort();
  expect(sorted([change("album", ["home", "music"])])).toEqual(["albums", "artists", "shell"]);
  expect(sorted([change("movie", ["movies"])]))
    .toEqual(["banner", "for-you", "movies", "shell", "top-rated"]);
  expect(sorted([change("movie", ["movies"], "update")])).toContain("watching");
  expect(sorted([change("episode", ["home", "tv"])])).toContain("series");
  // The kind says it when the server names no more than Home.
  expect(sorted([change("book", ["home"])])).toEqual(["books", "shell"]);
  // These can change any row, so the whole page is read.
  expect(homeRowsOf([change("album", ["music"], "remove")])).toBe(undefined);
  expect(homeRowsOf([change("new-kind", ["home"])])).toBe(undefined);
  expect(homeRowsOf([change("new-kind", ["new-section"])])).toBe(undefined);
});

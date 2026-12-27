import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { performerOf } from "../library";

const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const song = (id: string, number: number, title: string, performer?: ServerItem) =>
  item(id, "track", title, {
    parent_id: "album",
    number,
    creator: performer?.title,
    performers: performer && [{ id: performer.id, title: performer.title }],
    duration_ms: 240_000,
  });
const swimmers = item("swimmers", "artist", "The Swimmers");

test("a song names who performs it, and the album's artist when nobody is known", () => {
  expect(performerOf("Plastic Boy", "Various Artists")).toBe("Plastic Boy");
  expect(performerOf(null, "Various Artists")).toBe("Various Artists");
  // A guest does not take the place of the album's artist.
  expect(performerOf("Guest, The Band", "The Band")).toBe("The Band");
  // Part of a name is not the name.
  expect(performerOf("Band Aid", "Band")).toBe("Band Aid");
});

test("a compilation shows the performers, and its radio has the album's name", async () => {
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(
      {
        libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
        items: [
          item("artist", "artist", "Various Artists", { children: 1 }),
          item("album", "album", "Dance 1", { parent_id: "artist", children: 2 }),
          song("first", 1, "Silver", swimmers),
          swimmers,
          song("second", 2, "Nameless"),
        ],
        queues: { "radio:album": ["first", "second"] },
      },
    ),
  });
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/first");
  const shown = (part: string) => app.texts().some((text) => text.includes(part));
  expect(shown("The Swimmers")).toBe(true);
  await app.rightClick("id:track-artist/album/first");
  await app.press("id:action-Go to artist");
  await app.waitUntil(() =>
    !app.shows("id:track-artist/album/first") && app.texts().includes("The Swimmers") &&
    !shown("Various Artists")
  );
  await app.press("id:side-Albums");
  await app.waitFor("text:Dance 1");
  await app.rightClick("text:Dance 1");
  await app.press("label:Album radio");
  await app.waitUntil(() => !shown("Nothing playing"));
  await app.waitFor("label:Open The Swimmers");
  await app.keyboard.press("q");
  await app.waitFor("id:queue-source");
  expect(app.accessibility("id:queue-source")?.name).toBe("Playing from Dance 1 radio");
});

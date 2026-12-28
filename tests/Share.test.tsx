import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const link = "https://heya.media/share/11111111-2222-4333-8444-555555555555";
const other = "https://heya.media/share/11111111-2222-4333-8444-666666666666";
const known = (kind: string, title: string, url: string | null = link) => ({ kind, title, url });

test("a song's menu copies its public link, and says when there is none", async () => {
  const network = browseNetwork(
    {
      libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
      items: [
        item("artist", "artist", "The Swimmers", { children: 1 }),
        item("album", "album", "Dance 1", { parent_id: "artist", children: 3 }),
        item("known", "track", "Silver", { parent_id: "album", number: 1, duration_ms: 240_000 }),
        item("alone", "track", "Nameless", { parent_id: "album", number: 2, duration_ms: 240_000 }),
        item("old", "track", "Harbour", { parent_id: "album", number: 3, duration_ms: 240_000 }),
      ],
    },
    (r) =>
      r.url.endsWith("/share")
        ? r.url.includes("/old/")
          ? { status: 404, body: { code: "not_found" } }
          : r.url.includes("/known/")
          ? {
            body: {
              url: link,
              links: [
                known("track", "Silver"),
                known("album", "Dance 1", null),
                known("artist", "The Swimmers", other),
              ],
            },
          }
          : {
            body: {
              url: null,
              links: [known("track", "Nameless", null), known("album", "Dance 1", null)],
            },
          }
        : undefined,
  );
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  const asked = () => app.requests().filter((r) => r.url.endsWith("/share")).length;
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitFor("id:track-artist/album/known");
  // A list alone asks for nothing.
  expect(asked()).toBe(0);
  await app.rightClick("id:track-artist/album/known");
  await app.waitFor("id:action-share");
  await app.press("id:action-share");
  // The album has no page. The artist has one of its own.
  await app.waitFor("not enough information");
  await app.press("id:share-2");
  await app.waitFor("text:Copied");
  expect(app.clipboard()).toBe(other);
  await app.rightClick("id:track-artist/album/known");
  await app.press("id:action-share");
  await app.press("id:share-0");
  await app.waitUntil(() => app.clipboard() === link);
  await app.rightClick("id:track-artist/album/alone");
  await app.waitFor("Can't share this song: not enough information");
  expect(asked()).toBe(3);
  // A server that has no such address: the menu does not offer it.
  await app.keyboard.press("escape");
  await app.rightClick("id:track-artist/album/old");
  await app.waitFor("Go to artist");
  expect(asked()).toBe(4);
  expect(app.count("id:action-share")).toBe(0);
});

test("a film shares its page from its card and from its own page", async () => {
  const movie = (id: string, title: string) =>
    item(id, "movie", title, { library_id: "movies", year: 2024 });
  const network = browseNetwork(
    {
      libraries: [{ id: "movies", name: "Cinema", kind: "movies", roots: 1 }],
      items: [movie("known", "The Long Pier"), movie("alone", "Nameless Film")],
    },
    (r) =>
      r.url.endsWith("/share")
        ? r.url.includes("/known/")
          ? { body: { url: link, links: [known("movie", "The Long Pier")] } }
          : { body: { url: null, links: [known("movie", "Nameless Film", null)] } }
        : undefined,
  );
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  await app.waitFor("id:movies-known");
  await app.rightClick("id:movies-known");
  await app.waitFor("id:action-share");
  await app.keyboard.press("escape");
  // One without a page has no entry.
  await app.rightClick("id:movies-alone");
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith("/alone/share")));
  await app.waitFor("id:action-Open");
  expect(app.count("id:action-share")).toBe(0);
  await app.keyboard.press("escape");
  await app.press("id:movies-known");
  await app.press("id:movie-more");
  // A film stands alone, so its link is copied at once.
  await app.press("id:action-share");
  await app.waitFor("text:Copied");
  expect(app.clipboard()).toBe(link);
});

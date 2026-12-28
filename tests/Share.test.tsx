import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const item = (id: string, kind: string, title: string, extra: Partial<ServerItem> = {}) =>
  ({ id, kind, title, library_id: "records", children: 0, ...extra }) as ServerItem;
const link = "https://heya.media/share/11111111-2222-4333-8444-555555555555";

test("a song's menu copies its public link, and says when there is none", async () => {
  const network = browseNetwork(
    {
      libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
      items: [
        item("artist", "artist", "The Swimmers", { children: 1 }),
        item("album", "album", "Dance 1", { parent_id: "artist", children: 2 }),
        item("known", "track", "Silver", { parent_id: "album", number: 1, duration_ms: 240_000 }),
        item("alone", "track", "Nameless", { parent_id: "album", number: 2, duration_ms: 240_000 }),
      ],
    },
    (r) =>
      r.url.endsWith("/share")
        ? { body: { url: r.url.includes("/known/") ? link : null } }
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
  await app.press("id:action-share");
  await app.press("id:action-Copy link");
  await app.waitFor("text:Copied");
  expect(app.clipboard()).toBe(link);
  await app.rightClick("id:track-artist/album/alone");
  await app.waitFor("Can't share this song: not enough information");
  expect(asked()).toBe(2);
});

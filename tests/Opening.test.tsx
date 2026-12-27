// A page whose record is on the way shows its cover and title at once.
import { expect, open, test } from "nsh/test";
import type { ServerItem } from "../api/library";
import { browseNetwork } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const item = (
  id: string,
  kind: string,
  title: string,
  extra: Partial<ServerItem> = {},
): ServerItem => ({ id, library_id: "records", kind, title, children: 0, ...extra });

test("an artist and an album show their names while the server answers", async () => {
  const held: (() => void)[] = [];
  const routes = browseNetwork({
    libraries: [{ id: "records", name: "Records", kind: "music", roots: 1 }],
    items: [
      item("a1", "artist", "Nightwish", { children: 1 }),
      item("al1", "album", "Once", { parent_id: "a1", year: 2004, release_type: "Album" }),
    ],
  });
  const network = Object.fromEntries(
    Object.entries(routes).map(([name, answer]) => [
      name,
      async (r: Parameters<typeof answer>[0]) => {
        if (r.url.includes("view=detail")) await new Promise<void>((go) => held.push(go));
        return answer(r);
      },
    ]),
  );
  const app = await open("../App.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    storage: signedInStorage,
    network,
  });
  const shown = (part: string) => app.texts().some((text) => text.includes(part));
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  await app.waitFor("id:artist-a1");
  // A step ends when no request is open. So the two pages are looked at without
  // one, and each step ends after its answer.
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i++) await new Promise((go) => setTimeout(go, 50));
    expect(done()).toBe(true);
  };
  const artist = app.press("id:artist-a1");
  await until(() => held.length > 0 && app.shows("id:opening"));
  expect(shown("Nightwish")).toBe(true);
  expect(shown("Loading…")).toBe(false);
  held.splice(0).forEach((go) => go());
  await artist;
  await app.waitFor("id:album-al1");
  expect(app.shows("id:opening")).toBe(false);

  const album = app.press("id:album-al1");
  await until(() => held.length > 0 && app.shows("id:opening"));
  expect(shown("Once")).toBe(true);
  expect(shown("2004")).toBe(true);
  held.splice(0).forEach((go) => go());
  await album;
  await app.waitUntil(() => !app.shows("id:opening"));
  expect(shown("Once")).toBe(true);
});

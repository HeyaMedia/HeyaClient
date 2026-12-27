// Music asks for each of its rows once, also when they arrive one after another.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

test("a row that arrives does not make the others load again", async () => {
  const items = [
    { id: "a1", kind: "artist", title: "Ado", children: 1 },
    { id: "al1", kind: "album", title: "Zanmu", parent_id: "a1", year: 2024, children: 1 },
    { id: "t1", kind: "track", title: "Show", parent_id: "al1", playable: true },
  ].map((item) => ({ library_id: "l", ...item })) as Catalog["items"];
  const rows = ["latest_releases", "releases", "artists"];
  const routes = browseNetwork({
    libraries: [{ id: "l", name: "Music", kind: "music", roots: 1 }],
    items,
  } as Catalog);
  const asked: string[] = [];
  const network = Object.fromEntries(
    Object.entries(routes).map(([name, route]) => [
      name,
      async (request: Parameters<typeof route>[0]) => {
        const query = new URL(request.url).searchParams;
        const part = query.get("part");
        const answer = route(request);
        if (query.get("view") !== "music" || !part) return answer;
        asked.push(part);
        const body = answer.body as { music: { sections: { shelf: string }[] } };
        // The outline names the rows. Each row then answers a little later than the last.
        const sections = part === "outline"
          ? body.music.sections.map((row) => ({ ...row, pending: true }))
          : body.music.sections.filter((row) => row.shelf === part);
        await new Promise((go) => setTimeout(go, 250 * (rows.indexOf(part) + 1)));
        return { body: { ...body, music: { ...body.music, sections } } };
      },
    ]),
  );
  const app = await open("../App.tsx", {
    width: 1400,
    height: 1000,
    platform: "macos",
    network,
    storage: signedInStorage,
  });
  await app.waitFor("id:tab-Music");
  await app.press("id:tab-Music");
  for (const row of rows) await app.waitFor("id:" + row);
  expect(asked.filter((part) => part !== "outline").sort()).toEqual([...rows].sort());
});

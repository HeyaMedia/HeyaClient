// The front pages of the last launch: kept per account, and shown only when the server
// confirms the account's grants or does not answer at all.
import { expect, open, type StubRequest, type StubResponse, test } from "nsh/test";
import config from "../nsh.json";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { origin, signedInStorage, testToken } from "../fixtures/server";
import { cacheDir, type Disk, disk } from "./support/disk";

type Revision = { grants: string; content: string; age_limited?: boolean };
interface Server {
  revision: Revision;
  title?: string;
  /** How long a page takes. The revision answers at once. */
  delay?: number;
  down?: boolean;
}

async function launch(files: Disk, server: Server) {
  const catalog = {
    libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
    items: [{
      id: "a",
      kind: "movie",
      library_id: "l",
      title: server.title ?? "Alien",
      year: 1979,
    }],
  } as unknown as Catalog;
  const network = browseNetwork(catalog);
  const get = network["GET " + origin + "/*"];
  const answers = (r: StubRequest): StubResponse => {
    if (server.down) return { error: "offline" };
    const { pathname } = new URL(r.url);
    if (pathname === "/v1/browse/revision") return { body: server.revision };
    const answer = get(r);
    if (pathname !== "/v1/browse") return answer;
    const body = { ...answer.body as object, revision: server.revision };
    return { ...answer, body, delay: server.delay };
  };
  return await open("../App.tsx", {
    width: 1360,
    height: 800,
    platform: "macos",
    storage: signedInStorage,
    network: { ...network, ["GET " + origin + "/*"]: answers },
    modules: { process: { "default.cacheDir": cacheDir }, "fs/promises": disk(files) },
  });
}
type App = Awaited<ReturnType<typeof launch>>;
const pages = (files: Disk) =>
  [...files.keys()].filter((path) => path.startsWith(cacheDir + "/pages/"));
const shows = (app: App, text: string) => app.texts().some((line) => line.includes(text));
const open_ = { grants: "g1", content: "c1", age_limited: false };

/** A launch that leaves Home and the front page of Movies behind. */
async function filled() {
  const files: Disk = new Map();
  const app = await launch(files, { revision: open_ });
  await app.waitUntil(() => shows(app, "Alien"));
  await app.waitUntil(
    () => pages(files).length === 2 && pages(files).every((path) => path.endsWith(".json")),
    { timeout: 9000 },
  );
  return { files, app };
}

test("the next launch shows Home and Movies before the server's pages arrive", async () => {
  const { files } = await filled();
  const text = pages(files).map((path) =>
    new TextDecoder().decode(new Uint8Array(files.get(path)!))
  );
  expect(text.some((page) => page.includes(testToken))).toBe(false);
  const server = { revision: { ...open_, content: "c2" }, title: "Aliens", delay: 3000 };
  const app = await launch(files, server);
  await app.waitUntil(() => shows(app, "Alien"), { timeout: 1500 });
  expect(shows(app, "Aliens")).toBe(false);
  await app.press("id:tab-Movies");
  await app.waitUntil(() => shows(app, "Alien"), { timeout: 1000 });
  await app.press("id:tab-Home");
  await app.waitUntil(() => shows(app, "Aliens"), { timeout: 9000 });
});

test("other grants or an age limit remove the pages before they show", async () => {
  for (const revision of [{ ...open_, grants: "g2" }, { ...open_, age_limited: true }]) {
    const { files } = await filled();
    const app = await launch(files, { revision, title: "Other", delay: 1500 });
    await app.waitUntil(() => pages(files).length === 0);
    expect(shows(app, "Alien")).toBe(false);
    await app.waitUntil(() => shows(app, "Other"), { timeout: 9000 });
    expect(shows(app, "Alien")).toBe(false);
  }
});

test("a server that does not answer leaves the last Home on the screen", async () => {
  const { files } = await filled();
  const server: Server = { revision: open_, title: "Aliens", down: true };
  const app = await launch(files, server);
  await app.waitUntil(() => shows(app, "Alien"), { timeout: 8000 });
  server.down = false;
  await app.waitUntil(() => shows(app, "Aliens"), { timeout: 20000 });
});

test("a server that does not name age limits, and an account with one, keep nothing", async () => {
  for (const age_limited of [undefined, true]) {
    const files: Disk = new Map();
    const app = await launch(files, { revision: { ...open_, age_limited } });
    await app.waitUntil(() => shows(app, "Alien"));
    await app.wait(4500);
    expect(pages(files)).toEqual([]);
  }
});

test("signing out removes the pages", async () => {
  const { files, app } = await filled();
  await app.press("id:profile");
  await app.press("id:sign-out");
  await app.waitUntil(() => pages(files).length === 0);
});

// The disk here is a stand-in, so only this sees whether the real app may use the folder.
test("the app may read and write the folder of the kept pages", () => {
  const { read, write } = config.capabilities.fs;
  expect(read).toContain("${cacheDir}/pages");
  expect(write).toContain("${cacheDir}/pages");
});

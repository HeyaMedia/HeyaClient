import { expect, open, type StubResponse, test } from "nsh/test";
import { origin, signedInStorage, testToken } from "../fixtures/server";
import { cacheDir, type Disk, disk } from "./support/disk";

// A stand-in cache directory, as a desktop host gives the app. Bytes cross
// the stub as plain number lists. A versioned picture is saved there and read
// back on the next launch; an unversioned one and the token never reach it.
type App = Awaited<ReturnType<typeof open>>;
const folder = /^\/caches\/media\.heya\.client\/artwork\/[a-f0-9]{16}\//;
const saved = [
  "items-7b1d1c1e-0000-4000-8000-0000000000a1-poster-320-0123456789ab",
  "people-7b1d1c1e-0000-4000-8000-0000000000a3-portrait-320-0123456789ab",
  "pictures-cover-480-4f2a8e8eb2d1-4f2a8e8eb2d1",
];

const launch = (files: Disk, art: StubResponse) =>
  open("../fixtures/artwork.tsx", {
    storage: signedInStorage,
    network: {
      [`GET ${origin}/v1/items/*`]: art,
      [`GET ${origin}/v1/people/*`]: art,
      [`GET ${origin}/v1/pictures/*`]: art,
      [`DELETE ${origin}/v1/sessions/current`]: { status: 204 },
    },
    modules: { process: { "default.cacheDir": cacheDir }, "fs/promises": disk(files) },
  });
const artwork = (app: App) =>
  app.requests().map((r) => new URL(r.url).pathname).filter((path) => path.includes("/artwork/"));

test("Versioned artwork is read from the cache directory on the next launch", async () => {
  const files: Disk = new Map();
  const first = await launch(files, { body: "PNG", headers: { "content-type": "image/png" } });
  await first.waitFor("id:versioned-ready");
  await first.waitFor("id:plain-ready");
  await first.waitUntil(() =>
    files.size === 3 && [...files.keys()].every((path) => !path.endsWith(".tmp"))
  );
  expect([...files.keys()].every((path) => folder.test(path))).toBe(true);
  expect([...files.keys()].map((path) => path.replace(folder, "")).sort()).toEqual(saved);
  expect([...files.keys()].some((path) => path.includes(testToken))).toBe(false);
  expect(artwork(first).length).toBe(4);

  const second = await launch(files, { status: 500 });
  await second.waitFor("id:versioned-ready");
  await second.waitFor("id:portrait-ready");
  await second.waitFor("id:cover-ready");
  await second.waitUntil(() => artwork(second).length > 0);
  expect(artwork(second)).toEqual([
    "/v1/items/7b1d1c1e-0000-4000-8000-0000000000a2/artwork/poster",
  ]);
  expect(second.shows("id:plain-ready")).toBe(false);

  await second.press("id:sign-out");
  await second.waitUntil(() => files.size === 0);
});

test("A picture comes by itself when the server is back", async () => {
  let down = true;
  const app = await open("../fixtures/artwork.tsx", {
    storage: signedInStorage,
    network: {
      [`GET ${origin}/v1/*`]: () => down ? { status: 503 } : { body: "PNG" },
    },
    modules: { process: { "default.cacheDir": cacheDir }, "fs/promises": disk(new Map()) },
  });
  await app.waitUntil(() => artwork(app).length === 4);
  expect(app.shows("id:plain-ready")).toBe(false);
  down = false;
  await app.waitFor("id:plain-ready");
  await app.waitFor("id:versioned-ready");
});

test("A held picture shows in the first frame after many others", async () => {
  const app = await open("../fixtures/heldArt.tsx", {
    storage: signedInStorage,
    network: { [`GET ${origin}/v1/*`]: { body: "PNG" } },
    modules: { process: { "default.cacheDir": cacheDir }, "fs/promises": disk(new Map()) },
  });
  await app.waitFor("text:0 ready");
  await app.waitFor("text:1 ready");
  const before = app.texts()[0];
  await app.press("id:turn");
  await app.waitFor("text:50 ready");
  await app.press("id:turn");
  expect(app.texts()[0].slice(before.length)).toBe("0+1-");
  await app.waitFor("text:1 ready");
  const asked = artwork(app).filter((path) => /0000000000[0]{1}[01]\//.test(path));
  expect(asked.filter((path) => path.includes("000000000000/")).length).toBe(1);
  expect(asked.filter((path) => path.includes("000000000001/")).length).toBe(2);
});

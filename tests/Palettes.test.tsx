// The colors of covers: one request for a page, and further ones only for what was not ready.
import { expect, open, type StubResponse, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

const many = "/v1/artwork/palettes";
const colors: Record<string, string[] | null> = { a: ["#aa0000"], b: ["#0000bb"], none: null };

async function launch(o: { older?: boolean; slowAfter?: number; down?: number } = {}) {
  let slow = 0;
  let down = o.down ?? 0;
  const route = (r: { method: string; url: string; body?: string | null }): StubResponse => {
    const path = new URL(r.url).pathname;
    if (path === many && !o.older) {
      if (down-- > 0) return { status: 503, body: { code: "unavailable" } };
      const { items } = JSON.parse(r.body!) as { items: { id: string; role: string }[] };
      return {
        body: {
          palettes: items.map(({ id }) => {
            if (id !== "slow") return { colors: colors[id] };
            return ++slow > (o.slowAfter ?? Infinity)
              ? { colors: ["#00cc00"] }
              : { colors: null, later: true };
          }),
        },
      };
    }
    const one = /^\/v1\/items\/(\w+)\/artwork\/cover\/palette$/.exec(path)?.[1];
    if (one && colors[one]) return { body: { colors: colors[one] } };
    return { status: 404, body: { code: "not_found" } };
  };
  const app = await open("./support/PalettesApp.tsx", {
    platform: "macos",
    clock: {},
    storage: signedInStorage,
    network: Object.fromEntries(["GET", "POST"].map((m) => [m + " " + origin + "/*", route])),
  });
  const asked = () =>
    app.requests().filter((r) => r.url.endsWith(many)).map((r) =>
      (JSON.parse(r.body!).items as { id: string }[]).map(({ id }) => id)
    );
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await app.clock!.runFor(1000);
  };
  await pass(1);
  return { app, asked, pass };
}

test("a page asks once for all its covers, and shows what is there", async () => {
  const { app, asked, pass } = await launch({ slowAfter: 1 });
  await app.waitFor("text:one: #aa0000 #0000bb.");
  await app.waitFor("text:two: #aa0000 none.");
  await app.waitFor("text:three: #aa0000 ?");
  expect(asked()).toEqual([["a", "b", "none", "slow"]]);

  await pass(4);
  await app.waitFor("text:three: #aa0000 #00cc00.");
  expect(asked().slice(1)).toEqual([["slow"]]);

  // A card that opens later uses what is known.
  await app.press("id:more");
  await app.waitFor("text:four: #0000bb.");
  await pass(60);
  expect(asked()).toHaveLength(2);
});

test("colors that never come are asked for five times", async () => {
  const { app, asked, pass } = await launch();
  await pass(120);
  await app.waitFor("text:three: #aa0000 none.");
  expect(asked()).toHaveLength(5);
});

test("nobody asks again for a card that left", async () => {
  const { app, asked, pass } = await launch();
  await app.waitFor("text:three: #aa0000 ?");
  await app.press("id:gone");
  await pass(60);
  expect(asked()).toHaveLength(1);
});

test("a server that is away for a moment is asked again", async () => {
  const { app, asked, pass } = await launch({ down: 1, slowAfter: 0 });
  await pass(5);
  await app.waitFor("text:one: #aa0000 #0000bb.");
  expect(asked()).toHaveLength(2);
});

test("an older server is asked for one cover at a time", async () => {
  const { app, asked, pass } = await launch({ older: true });
  await app.waitFor("text:one: #aa0000 #0000bb.");
  await app.waitFor("text:three: #aa0000 none.");
  await app.press("id:more");
  await pass(30);
  expect(asked()).toHaveLength(1);
  const single = app.requests().filter((r) => r.url.endsWith("/cover/palette"));
  expect(single).toHaveLength(4);
});

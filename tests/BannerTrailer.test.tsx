// The banner of Home plays the trailer of its title by itself, and gives way to anything else.
import { expect, open, test } from "nsh/test";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";

const films = (): Catalog => ({
  libraries: [{ id: "films", name: "Films", kind: "movies", roots: 1 }],
  items: [{
    id: "f1",
    library_id: "films",
    kind: "movie",
    title: "Harbor Lights",
    year: 2020,
    children: 0,
    playable: true,
    duration_ms: 6_000_000,
    artwork: { backdrop: "/v1/items/f1/artwork/backdrop" },
    trailer: { id: "clip", duration_ms: 90_000 },
  }],
} as unknown as Catalog);

async function home(battery = false) {
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    modules: {
      "heya-native": {
        "Power.onBattery": battery,
        "Video.available": true,
        "Video.create": 1,
      },
    },
    network: browseNetwork(films(), (r) => {
      if (!r.url.includes("/v1/files/clip/ticket")) return;
      return r.method === "POST"
        ? { status: 201, body: { url: "/v1/files/clip/content?ticket=" + "a".repeat(64) } }
        : { status: 204 };
    }),
  });
  await app.waitFor("id:home-hero");
  const asked = () => app.requests().filter((r) => r.url.includes("/v1/files/clip/ticket")).length;
  return { app, asked };
}

test("a trailer starts by itself after some seconds, and goes when something opens", async () => {
  const { app, asked } = await home();
  expect(asked()).toBe(0);
  await app.clock!.runFor(4500);
  await app.waitFor("id:banner-trailer");
  // The search lies over Home, so the trailer ends and gives its ticket back.
  await app.keyboard.press("mod+k");
  await app.clock!.runFor(1000);
  await app.waitUntil(() => !app.shows("id:banner-trailer"));
  expect(asked()).toBe(2);
  // It comes again when Home is in front.
  await app.keyboard.press("escape");
  await app.clock!.runFor(4500);
  await app.waitFor("id:banner-trailer");
}, 60000);

test("no trailer starts on battery", async () => {
  const { app, asked } = await home(true);
  await app.clock!.runFor(6000);
  expect(asked()).toBe(0);
  expect(app.shows("id:banner-trailer")).toBe(false);
}, 60000);

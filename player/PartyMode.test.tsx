import { expect, test } from "nsh/test";
import { openMusic, playAlbum, tracks } from "../tests/support/music";
import { qrCode } from "./qr";

const drawn = (text: string) =>
  qrCode(text)?.map((line) => line.map((on) => on ? "#" : ".").join(""));

test("the code has the size, corners and timing lines that scanners look for", () => {
  // Every length was read once by a real scanner. This keeps the shape.
  for (const [length, size] of [[14, 21], [15, 25], [62, 33], [106, 41], [213, 57]]) {
    const code = drawn("x".repeat(length))!;
    expect(code.length).toBe(size);
    const corner = ["#######", "#.....#", "#.###.#", "#.###.#", "#.###.#", "#.....#", "#######"];
    corner.forEach((line, y) => {
      expect(code[y].startsWith(line)).toBe(true);
      expect(code[y].endsWith(line)).toBe(true);
      expect(code[size - 7 + y].startsWith(line)).toBe(true);
    });
    expect(code[6].slice(8, size - 8)).toBe("#.".repeat(size).slice(0, size - 16));
  }
  expect(qrCode("x".repeat(214))).toBe(undefined);
});

test("party mode shows the song and what comes next, and keeps the screen on", async () => {
  const screen: boolean[] = [];
  const app = await openMusic({
    file: "../App.tsx",
    clock: {},
    modules: { "heya-native": { "Power.keepScreenOn": (on: boolean) => void screen.push(on) } },
  });
  await playAlbum(app);
  await app.press("id:open-now-playing");
  await app.press("id:open-party");
  expect(app.shows("id:party-song")).toBe(true);
  expect(app.shows("id:party-next")).toBe(true);
  expect(screen).toEqual([true]);

  await app.press("id:visualizer-party");
  expect(app.shows("id:party-song")).toBe(false);
  expect(screen).toEqual([true, false]);
}, 60000);

test("the code comes up once guests may add songs, and goes when they may not", async () => {
  let open = false;
  const app = await openMusic({ file: "../App.tsx", clock: {} }, undefined, (r) => {
    if (new URL(r.url).pathname === "/v1/account/guests") {
      if (r.method !== "GET") open = r.method === "PUT";
      return {
        body: open
          ? {
            open,
            path: "/guest/" + "a".repeat(43),
            ends_at: "2030-01-01T00:00:00Z",
            songs_each: 5,
            added: [{ item_id: tracks[1].id, by: "Robin", at: "2029-12-31T20:00:00Z" }],
          }
          : { open },
      };
    }
  });
  await playAlbum(app);
  await app.press("id:open-now-playing");
  await app.press("id:open-party");
  await app.clock!.runFor(400);
  await app.waitFor("id:party-guests");
  expect(app.shows("id:party-qr")).toBe(false);

  await app.hover("id:visualizer");
  await app.press("id:party-guests");
  await app.waitFor("id:party-qr");
  expect(app.texts().some((text) => text.includes("from Robin"))).toBe(true);

  await app.hover("id:visualizer");
  await app.press("id:party-guests");
  expect(app.shows("id:party-qr")).toBe(false);
}, 60000);

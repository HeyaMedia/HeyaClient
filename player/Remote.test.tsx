import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

test("the queue moves to the device that is picked, which takes over", async () => {
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
  });
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:devices");
  expect(app.accessibility("id:device-this")?.selected).toBe(true);
  await app.press("id:device-00000000-0000-4000-8000-000000000002");
  // This device keeps playing until the other one does.
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:other-plays");
  await app.waitFor("Silent here");
  expect(app.texts()).toContain("Playing on Living room");
});

test("a Chromecast stands among the devices and takes over once it plays", async () => {
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
  });
  await app.press("id:devices");
  expect(app.texts()).toContain("Den");
  expect(app.texts()).toContain("Not reachable");
  await app.press("id:device-00000000-0000-4000-8000-000000000008");
  await app.press("id:tv-connects");
  // It only loads its player, so the music goes on here.
  await app.wait(100);
  expect(app.shows("Plays here")).toBe(true);
  await app.press("id:tv-plays");
  await app.waitFor("Silent here");
  expect(app.texts()).toContain("Playing on Den");
});

test("a film goes to a television at its place, and not to a speaker", async () => {
  const tv = "00000000-0000-4000-8000-000000000008";
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
    storage: signedInStorage,
    network: { ["POST " + origin + "/v1/players/*"]: { status: 202 } },
  });
  const sent = () => app.requests().filter((r) => r.method === "POST");
  await app.press("id:film");
  await app.press("id:devices");
  await app.press("id:device-00000000-0000-4000-8000-000000000009");
  await app.wait(100);
  expect(sent().length).toBe(0);
  await app.press("id:devices");
  await app.press("id:device-" + tv);
  await app.waitUntil(() => sent().length === 1);
  expect(sent()[0].url).toBe(origin + "/v1/players/" + tv + "/commands");
  expect(JSON.parse(String(sent()[0].body))).toEqual({
    command: "open",
    item: "00000000-0000-4000-8000-000000000007",
    position_ms: 63_000,
    file_id: "00000000-0000-4000-8000-000000000006",
    audio_track: 1,
    subtitle_track: -1,
  });
});

test("a film on a television changes its sound and subtitles, and music repeats", async () => {
  const tv = "00000000-0000-4000-8000-000000000008";
  const film = "00000000-0000-4000-8000-000000000007";
  const track = (id: number, language: string) => ({
    id,
    language,
    label: "",
    codec: id > 2 ? "subrip" : "aac",
    commentary: false,
    default: false,
    external: false,
    forced: false,
    hearing_impaired: false,
    selected: false,
  });
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
    storage: signedInStorage,
    network: {
      ["POST " + origin + "/v1/players/*"]: { status: 202 },
      ["GET " + origin + "/v1/items/" + film + "/tracks*"]: {
        body: {
          file_id: "00000000-0000-4000-8000-000000000006",
          audio_tracks: [track(1, "eng"), track(2, "jpn")],
          subtitle_tracks: [track(3, "eng")],
          remembered: { audio: false, subtitles: false, version: false },
          versions: [],
        },
      },
    },
  });
  const sent = () =>
    app.requests().filter((r) => r.url === origin + "/v1/players/" + tv + "/commands")
      .map((r) => JSON.parse(String(r.body)));
  await app.press("id:tv-shows-film");
  await app.waitFor("id:remote-tracks");
  expect(app.shows("id:remote-repeat")).toBe(false);
  await app.press("id:remote-tracks");
  await app.waitFor("id:remote-audio-2");
  expect(app.accessibility("id:remote-audio-1")?.selected).toBe(true);
  expect(app.accessibility("id:remote-subtitles--1")?.selected).toBe(true);
  await app.press("id:remote-audio-1");
  await app.press("id:remote-audio-2");
  await app.press("id:remote-subtitles-3");
  await app.waitUntil(() => sent().length === 2);
  expect(sent()).toEqual([
    { command: "tracks", audio_track: 2 },
    { command: "tracks", subtitle_track: 3 },
  ]);
  await app.press("id:remote-tracks");
  await app.waitUntil(() => !app.shows("id:remote-audio-2"));
  await app.press("id:tv-repeats");
  await app.waitFor("id:remote-repeat");
  expect(app.shows("id:remote-tracks")).toBe(false);
  await app.press("id:remote-repeat");
  await app.waitUntil(() => sent().length === 3);
  expect(sent()[2]).toEqual({ command: "repeat", repeat: "all" });
});

test("a Chromecast learns whether songs are mixed, and other devices do not", async () => {
  const tv = "00000000-0000-4000-8000-000000000008";
  const app = await open("../tests/support/devices.tsx", {
    width: 900,
    height: 600,
    platform: "macos",
    storage: signedInStorage,
    network: { ["POST " + origin + "/v1/players/*"]: { status: 202 } },
  });
  const sent = () =>
    app.requests().filter((r) => r.url.endsWith("/commands"))
      .map((r) => ({ to: r.url.split("/").at(-2), ...JSON.parse(String(r.body)) }));
  await app.press("id:mixes");
  await app.press("id:devices");
  await app.press("id:device-" + tv);
  await app.waitUntil(() => sent().length === 1);
  expect(sent()[0]).toMatchObject({ to: tv, command: "start", dj_mixing: true });
  await app.press("id:tv-repeats");
  await app.press("id:mixes");
  await app.waitUntil(() => sent().length === 2);
  expect(sent()[1]).toEqual({ to: tv, command: "mixing", dj_mixing: false });
  await app.press("id:other-plays");
  await app.press("id:mixes");
  expect(sent().length).toBe(2);
});

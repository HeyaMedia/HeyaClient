import { expect, test } from "nsh/test";
import { openMusic, playAlbum } from "./testing/music";
import { choose, isOn } from "./testing/menu";

test("queue edits, reactions, and the sleep timer", async () => {
  const app = await openMusic({ clock: {} });
  await playAlbum(app);
  await app.press("id:thumb-up");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(true);
  await app.press("id:thumb-down");
  expect(app.accessibility("id:thumb-up")?.selected).toBe(false);
  expect(app.accessibility("id:thumb-down")?.selected).toBe(true);
  await app.press("id:open-queue");
  expect(app.texts()).toContain("UP NEXT · 15");
  await app.press("id:queue-remove-0");
  await app.waitFor("UP NEXT · 14");
  await app.press("id:queue-next-3");
  await app.press("id:next-item");
  expect(app.texts()).toContain("Slow Tide");
  await app.press("id:close-queue");
  await app.press("id:play-pause");
  expect(app.accessibility("id:play-pause")?.name).toBe("Play");
});

test("equalizer presets and the now playing view", async () => {
  const app = await openMusic({ width: 1700 });
  await playAlbum(app);
  await app.press("id:equalizer");
  await app.press("id:preset-Bass boost");
  expect(app.accessibility("id:equalizer-power")?.selected).toBe(true);
  expect(app.texts()).toContain("+6 dB");
  await app.press("id:equalizer");
  await app.press("id:open-now-playing");
  expect(app.texts()).toContain("NOW PLAYING");
  await app.keyboard.press("escape");
  expect(app.shows("id:close-now-playing")).toBe(false);
});

test("narrower windows fold the bar's extras into the More menu", async () => {
  const app = await openMusic();
  await app.setViewport(1180, 800);
  await playAlbum(app);
  expect(app.shows("id:thumb-up")).toBe(false);
  await app.press("id:more");
  await app.press("id:choice-Sleep timer");
  await app.waitFor("id:choice-End of song");
  await choose(app, "More like this");
  await app.press("id:more");
  await app.waitFor("id:choice-More like this");
  expect(isOn(app, "More like this")).toBe(true);
  await choose(app, "Equalizer and sound…");
  await app.waitFor("id:close-equalizer");
});

test("a song list turns its order around and keeps it, apart from the other lists", async () => {
  const app = await openMusic();
  const chosen = (key: string) => app.accessibility("id:track-sort-" + key)?.selected === true;
  await app.press("id:tab-Music");
  await app.waitFor("id:side-Songs");
  await app.press("id:side-Songs");
  await app.waitUntil(() => chosen("title"));
  expect(app.accessibility("id:track-sort-duration")?.label).toBe("Sort by length");
  await app.press("id:track-sort-duration");
  const kept = () =>
    Object.entries(app.storage()).find(([key]) => key.includes("music:songs"))?.[1];
  await app.waitUntil(() => !!kept()?.includes('"sort":"duration","descending":false'));
  await app.keyboard.press("enter");
  await app.waitUntil(() => !!kept()?.includes('"sort":"duration","descending":true'));
  expect(chosen("duration")).toBe(true);
  // The server sorts, so the list asks for its order.
  await app.waitUntil(() =>
    app.requests().some((r) => /sort=duration/.test(r.url) && /order=desc/.test(r.url))
  );

  await app.press("id:side-Loved songs");
  await app.waitUntil(() => !chosen("duration"));
  await app.press("id:side-Songs");
  await app.waitUntil(() => chosen("duration"));

  const again = await openMusic({ storage: app.storage() });
  await again.press("id:tab-Music");
  await again.waitFor("id:side-Songs");
  await again.press("id:side-Songs");
  await again.waitUntil(() => again.accessibility("id:track-sort-duration")?.selected === true);
});

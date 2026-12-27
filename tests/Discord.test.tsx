// What Discord would show, and when it shows nothing.
import { expect, test } from "nsh/test";
import { discordLines, kindOf, readDiscord } from "../player/Discord";
import type { Playable } from "../library";

const item = (part: object) => ({ id: "x", title: "Usseewa", ...part }) as unknown as Playable;

test("a song shows its artist and album, a film only its title", () => {
  const song = item({ artist: { title: "Ado" }, album: { title: "Kyougen" } });
  expect(discordLines(song)).toEqual({
    kind: "listening",
    details: "Usseewa",
    state: "Ado · Kyougen",
  });
  const film = item({ title: "Dune", video: { kind: "movie", title: "Dune" } });
  expect(kindOf(film)).toBe("video");
  expect(discordLines(film)).toEqual({ kind: "watching", details: "Dune" });
});

test("an episode shows the series first", () => {
  const episode = { id: "e2", title: "Cat's in the Bag..." };
  const series = {
    kind: "tv",
    title: "Breaking Bad",
    seasons: [{ number: 1, title: "", episodes: [episode] }],
  };
  expect(discordLines(item({ title: "Breaking Bad", video: series, episode }))).toEqual({
    kind: "watching",
    details: "Breaking Bad",
    state: "Season 1 · Cat's in the Bag...",
  });
});

test("saved settings that make no sense stay off or hidden", () => {
  expect(readDiscord(undefined).account).toBe("");
  expect(readDiscord({ account: 5 }).account).toBe("");
  const read = readDiscord({ account: "sam", app: "http://home", off: ["music", "films"] });
  expect([read.hidden, read.app, read.off.join()]).toEqual([true, "", "music"]);
});

import { expect, test } from "nsh/test";
import { playable } from "./browserSongs";

test("a browser names the kinds of songs that it plays", () => {
  const says = (type: string) => /flac|mp4a|mpeg/.test(type) ? "probably" : "";
  expect(playable(says)).toEqual({
    containers: ["flac", "mp3", "mp4"],
    audio_codecs: ["flac", "mp3", "aac"],
  });
  // The server makes AAC copies only for a player that names both.
  expect(playable(() => "maybe").containers).toContain("mp4");
});

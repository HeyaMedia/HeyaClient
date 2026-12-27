import { expect, test } from "nsh/test";
import { eachOnce } from "../api/radio";

const play = (title: string, stream_url: string, station_uuid?: string) => ({
  title,
  stream_url,
  station_uuid,
  played_at: "2026-12-25T12:00:00Z",
});

test("a station whose stream address changed counts once, by its latest play", () => {
  const plays = [
    play("ANR", "https://a.example/anr?token=2", "u1"),
    play("Own station", "https://b.example/live"),
    play("ANR", "https://a.example/anr?token=1", "u1"),
    play("Another", "https://c.example/live"),
    play("Own station", "https://b.example/live"),
  ];
  expect(eachOnce(plays).map((p) => p.stream_url)).toEqual([
    "https://a.example/anr?token=2",
    "https://b.example/live",
    "https://c.example/live",
  ]);
});

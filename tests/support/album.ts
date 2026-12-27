// One album of three songs, for tests of players and pickers.
import type { Album, Artist } from "../../model";

export const album: Album = {
  id: "night-harbor",
  title: "Night Harbor",
  year: 2021,
  type: "Album",
  quality: "FLAC",
  tracks: ["First Light", "Slow Ferry", "Home Again"].map((title, i) => ({
    id: "song-" + (i + 1),
    title,
    seconds: 200 + i * 20,
  })),
};
export const artist: Artist = {
  kind: "artist",
  id: "the-lanterns",
  title: "The Lanterns",
  genres: ["Folk"],
  summary: "",
  albums: [album],
};

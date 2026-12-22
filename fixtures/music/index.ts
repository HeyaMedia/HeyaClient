import type { Artist } from "../../model.ts";
import { albumDetails, artistDetails } from "./details";

import adoPortrait from "./art/ado-portrait.webp";
import zanmuCover from "./art/ado-zanmu.webp";
import showCover from "./art/ado-show.webp";
import kyougenCover from "./art/ado-kyougen.webp";
import pinkFloydPortrait from "./art/pink-floyd-portrait.webp";
import pinkFloydBackdrop from "./art/pink-floyd-backdrop.webp";
import animalsRemixCover from "./art/pink-floyd-animals-remix.webp";
import taylorSwiftPortrait from "./art/taylor-swift-portrait.webp";
import taylorSwiftBackdrop from "./art/taylor-swift-backdrop.webp";
import theLifeOfAShowgirlCover from "./art/taylor-swift-the-life-of-a-showgirl.webp";
import nineLanaPortrait from "./art/9lana-portrait.webp";
import dollCover from "./art/9lana-doll.webp";
import theBeatlesPortrait from "./art/the-beatles-portrait.webp";
import abbeyRoadCover from "./art/the-beatles-abbey-road.webp";
import pleasePleaseMeCover from "./art/the-beatles-please-please-me.webp";
import snoopDoggPortrait from "./art/snoop-dogg-portrait.webp";
import missionaryCover from "./art/snoop-dogg-missionary.webp";

const library: Artist[] = [
  {
    id: "ado",
    kind: "artist",
    title: "Ado",
    summary:
      "Japanese singer Ado came up through online cover performances. Her songs pair an expressive voice with pop, rock, and electronic production.",
    genres: ["J-Pop", "Pop Rock"],
    portrait: adoPortrait,
    albums: [
      {
        id: "ado-zanmu",
        title: "Zanmu",
        year: 2024,
        type: "Album",
        cover: zanmuCover,
        tracks: [
          { id: "ado-zanmu-01", title: "Nukegara", seconds: 188 },
          { id: "ado-zanmu-02", title: "missing", seconds: 189 },
          { id: "ado-zanmu-03", title: "DIGNITY", seconds: 252 },
          { id: "ado-zanmu-04", title: "Chocolat Cadabra", seconds: 183 },
          { id: "ado-zanmu-05", title: "Kura Kura", seconds: 191 },
          { id: "ado-zanmu-06", title: "I’m a Controversy", seconds: 194 },
          { id: "ado-zanmu-07", title: "Rebellion", seconds: 178 },
          { id: "ado-zanmu-08", title: "All Night Radio", seconds: 213 },
          { id: "ado-zanmu-09", title: "Himawari", seconds: 259 },
          { id: "ado-zanmu-10", title: "Eien No Akuruhi", seconds: 246 },
          { id: "ado-zanmu-11", title: "MIRROR", seconds: 178 },
          { id: "ado-zanmu-12", title: "RuLe", seconds: 197 },
          { id: "ado-zanmu-13", title: "Show", seconds: 189 },
          { id: "ado-zanmu-14", title: "Ibara", seconds: 261 },
          { id: "ado-zanmu-15", title: "Value", seconds: 185 },
          { id: "ado-zanmu-16", title: "0", seconds: 180 },
        ],
      },
      {
        id: "ado-show",
        title: "Show",
        year: 2023,
        type: "Single",
        cover: showCover,
        tracks: [
          { id: "ado-show-01", title: "Show", seconds: 189 },
        ],
      },
      {
        id: "ado-kyougen",
        title: "Kyougen",
        year: 2022,
        type: "Album",
        cover: kyougenCover,
        tracks: [
          { id: "ado-kyougen-01", title: "Readymade", seconds: 244 },
          { id: "ado-kyougen-02", title: "Odo", seconds: 208 },
          { id: "ado-kyougen-03", title: "Domestic De Violence", seconds: 158 },
          { id: "ado-kyougen-04", title: "Freedom", seconds: 186 },
          { id: "ado-kyougen-05", title: "Fireworks", seconds: 212 },
          { id: "ado-kyougen-06", title: "Aitakute", seconds: 294 },
          { id: "ado-kyougen-07", title: "Lucky Bruto", seconds: 209 },
          { id: "ado-kyougen-08", title: "Gira Gira", seconds: 276 },
          { id: "ado-kyougen-09", title: "Ashura-chan", seconds: 196 },
          { id: "ado-kyougen-10", title: "KokoroToIuNaNoFukakai", seconds: 269 },
          { id: "ado-kyougen-11", title: "Usseewa", seconds: 204 },
          { id: "ado-kyougen-12", title: "Motherland", seconds: 260 },
          { id: "ado-kyougen-13", title: "Kagakushu", seconds: 215 },
          { id: "ado-kyougen-14", title: "Yoru No Pierrot", seconds: 200 },
        ],
      },
    ],
  },
  {
    id: "pink-floyd",
    kind: "artist",
    title: "Pink Floyd",
    summary:
      "English rock band Pink Floyd built concept albums around long instrumental passages, sound effects, and stories told across several tracks.",
    genres: ["Progressive Rock", "Psychedelic Rock"],
    portrait: pinkFloydPortrait,
    backdrop: pinkFloydBackdrop,
    albums: [
      {
        id: "pink-floyd-animals-remix",
        title: "Animals (2018 Remix)",
        year: 2022,
        type: "Album",
        cover: animalsRemixCover,
        tracks: [
          // These durations are approximate fixture values.
          { id: "pink-floyd-animals-remix-01", title: "Pigs on the Wing 1", seconds: 85 },
          { id: "pink-floyd-animals-remix-02", title: "Dogs", seconds: 1026 },
          { id: "pink-floyd-animals-remix-03", title: "Pigs (Three Different Ones)", seconds: 687 },
          { id: "pink-floyd-animals-remix-04", title: "Sheep", seconds: 618 },
          { id: "pink-floyd-animals-remix-05", title: "Pigs on the Wing 2", seconds: 94 },
        ],
      },
    ],
  },
  {
    id: "taylor-swift",
    kind: "artist",
    title: "Taylor Swift",
    summary:
      "American singer-songwriter Taylor Swift began in country music. Her later albums span synth-pop, folk, and pop built around narrative lyrics.",
    genres: ["Pop", "Country Pop"],
    portrait: taylorSwiftPortrait,
    backdrop: taylorSwiftBackdrop,
    albums: [
      {
        id: "taylor-swift-the-life-of-a-showgirl",
        title: "The Life of a Showgirl",
        year: 2025,
        type: "Album",
        cover: theLifeOfAShowgirlCover,
        tracks: [
          // These durations are approximate fixture values.
          {
            id: "taylor-swift-the-life-of-a-showgirl-01",
            title: "The Fate of Ophelia",
            seconds: 226,
          },
          { id: "taylor-swift-the-life-of-a-showgirl-02", title: "Elizabeth Taylor", seconds: 208 },
          { id: "taylor-swift-the-life-of-a-showgirl-03", title: "Opalite", seconds: 235 },
          { id: "taylor-swift-the-life-of-a-showgirl-04", title: "Father Figure", seconds: 212 },
          { id: "taylor-swift-the-life-of-a-showgirl-05", title: "Eldest Daughter", seconds: 246 },
          {
            id: "taylor-swift-the-life-of-a-showgirl-06",
            title: "Ruin the Friendship",
            seconds: 220,
          },
          {
            id: "taylor-swift-the-life-of-a-showgirl-07",
            title: "Actually Romantic",
            seconds: 163,
          },
          { id: "taylor-swift-the-life-of-a-showgirl-08", title: "Wi$h Li$t", seconds: 207 },
          { id: "taylor-swift-the-life-of-a-showgirl-09", title: "Wood", seconds: 150 },
          { id: "taylor-swift-the-life-of-a-showgirl-10", title: "CANCELLED!", seconds: 211 },
          { id: "taylor-swift-the-life-of-a-showgirl-11", title: "Honey", seconds: 181 },
          {
            id: "taylor-swift-the-life-of-a-showgirl-12",
            title: "The Life of a Showgirl (feat. Sabrina Carpenter)",
            seconds: 241,
          },
        ],
      },
    ],
  },
  {
    id: "9lana",
    kind: "artist",
    title: "9Lana",
    summary:
      "Japanese singer 9Lana uses distinct vocal characters in songs that blend pop and electronic production. “Let me battle” appeared in Pokémon Horizons.",
    genres: ["J-Pop", "Electronic Pop"],
    portrait: nineLanaPortrait,
    albums: [
      {
        id: "9lana-doll",
        title: "DOLL",
        year: 2024,
        type: "Album",
        cover: dollCover,
        tracks: [
          { id: "9lana-doll-01", title: "Let me battle", seconds: 181 },
          { id: "9lana-doll-02", title: "Let me battle (Anime Size)", seconds: 90 },
          { id: "9lana-doll-03", title: "MIGIPOCKET", seconds: 162 },
          { id: "9lana-doll-04", title: "BALALAIKA", seconds: 190 },
          { id: "9lana-doll-05", title: "GAME", seconds: 170 },
          { id: "9lana-doll-06", title: "MANEGOTO", seconds: 210 },
          { id: "9lana-doll-07", title: "ITTOITEYO", seconds: 215 },
        ],
      },
    ],
  },
  {
    id: "the-beatles",
    kind: "artist",
    title: "The Beatles",
    summary:
      "The Beatles formed in Liverpool. Their records trace a path from rhythm and blues covers and pop singles to layered studio experiments.",
    genres: ["Rock", "Pop"],
    portrait: theBeatlesPortrait,
    albums: [
      {
        id: "the-beatles-abbey-road",
        title: "Abbey Road",
        year: 1969,
        type: "Album",
        cover: abbeyRoadCover,
        tracks: [
          { id: "the-beatles-abbey-road-01", title: "Come Together", seconds: 259 },
          { id: "the-beatles-abbey-road-02", title: "Something", seconds: 182 },
          { id: "the-beatles-abbey-road-03", title: "Maxwell’s Silver Hammer", seconds: 207 },
          { id: "the-beatles-abbey-road-04", title: "Oh! Darling", seconds: 207 },
          { id: "the-beatles-abbey-road-05", title: "Octopus’s Garden", seconds: 170 },
          { id: "the-beatles-abbey-road-06", title: "I Want You (She’s So Heavy)", seconds: 467 },
          { id: "the-beatles-abbey-road-07", title: "Here Comes the Sun", seconds: 185 },
          { id: "the-beatles-abbey-road-08", title: "Because", seconds: 165 },
          { id: "the-beatles-abbey-road-09", title: "You Never Give Me Your Money", seconds: 242 },
          { id: "the-beatles-abbey-road-10", title: "Sun King", seconds: 146 },
          { id: "the-beatles-abbey-road-11", title: "Mean Mr Mustard", seconds: 66 },
          { id: "the-beatles-abbey-road-12", title: "Polythene Pam", seconds: 72 },
          {
            id: "the-beatles-abbey-road-13",
            title: "She Came In Through the Bathroom Window",
            seconds: 118,
          },
          { id: "the-beatles-abbey-road-14", title: "Golden Slumbers", seconds: 91 },
          { id: "the-beatles-abbey-road-15", title: "Carry That Weight", seconds: 96 },
          { id: "the-beatles-abbey-road-16", title: "The End", seconds: 141 },
          { id: "the-beatles-abbey-road-17", title: "Her Majesty", seconds: 25 },
        ],
      },
      {
        id: "the-beatles-please-please-me",
        title: "Please Please Me",
        year: 1963,
        type: "Album",
        cover: pleasePleaseMeCover,
        tracks: [
          {
            id: "the-beatles-please-please-me-01",
            title: "I Saw Her Standing There",
            seconds: 172,
          },
          { id: "the-beatles-please-please-me-02", title: "Misery", seconds: 108 },
          { id: "the-beatles-please-please-me-03", title: "Anna (Go to Him)", seconds: 177 },
          { id: "the-beatles-please-please-me-04", title: "Chains", seconds: 145 },
          { id: "the-beatles-please-please-me-05", title: "Boys", seconds: 146 },
          { id: "the-beatles-please-please-me-06", title: "Ask Me Why", seconds: 146 },
          { id: "the-beatles-please-please-me-07", title: "Please Please Me", seconds: 120 },
          { id: "the-beatles-please-please-me-08", title: "Love Me Do", seconds: 141 },
          { id: "the-beatles-please-please-me-09", title: "P.S. I Love You", seconds: 124 },
          { id: "the-beatles-please-please-me-10", title: "Baby It's You", seconds: 160 },
          {
            id: "the-beatles-please-please-me-11",
            title: "Do You Want to Know a Secret",
            seconds: 117,
          },
          { id: "the-beatles-please-please-me-12", title: "A Taste of Honey", seconds: 123 },
          { id: "the-beatles-please-please-me-13", title: "There's a Place", seconds: 110 },
          { id: "the-beatles-please-please-me-14", title: "Twist and Shout", seconds: 153 },
        ],
      },
    ],
  },
  {
    id: "snoop-dogg",
    kind: "artist",
    title: "Snoop Dogg",
    summary:
      "Snoop Dogg helped define West Coast hip-hop with his relaxed delivery and G-funk records. He reunited with producer Dr. Dre for Missionary.",
    genres: ["Hip-Hop", "G-Funk"],
    portrait: snoopDoggPortrait,
    albums: [
      {
        id: "snoop-dogg-missionary",
        title: "Missionary",
        year: 2024,
        type: "Album",
        cover: missionaryCover,
        tracks: [
          // These durations are approximate fixture values.
          {
            id: "snoop-dogg-missionary-01",
            title: "Fore Play (feat. BJ the Chicago Kid)",
            seconds: 102,
          },
          { id: "snoop-dogg-missionary-02", title: "Shangri-La", seconds: 213 },
          { id: "snoop-dogg-missionary-03", title: "Outta Da Blue (feat. Alus)", seconds: 161 },
          { id: "snoop-dogg-missionary-04", title: "Hard Knocks", seconds: 190 },
          { id: "snoop-dogg-missionary-05", title: "Gorgeous (feat. Jhené Aiko)", seconds: 175 },
          {
            id: "snoop-dogg-missionary-06",
            title: "Last Dance with Mary Jane (feat. Tom Petty & Jelly Roll)",
            seconds: 230,
          },
          { id: "snoop-dogg-missionary-07", title: "Thank You", seconds: 222 },
          { id: "snoop-dogg-missionary-08", title: "Pressure (feat. K.A.A.N.)", seconds: 184 },
          {
            id: "snoop-dogg-missionary-09",
            title: "Another Part of Me (feat. Sting)",
            seconds: 180,
          },
          {
            id: "snoop-dogg-missionary-10",
            title: "Skyscrapers (feat. Method Man & Smitty)",
            seconds: 250,
          },
          { id: "snoop-dogg-missionary-11", title: "Fire (feat. Cocoa Sarai)", seconds: 179 },
          {
            id: "snoop-dogg-missionary-12",
            title: "Gunz N Smoke (feat. 50 Cent & Eminem)",
            seconds: 212,
          },
          {
            id: "snoop-dogg-missionary-13",
            title: "Sticcy Situation (feat. K.A.A.N. & Cocoa Sarai)",
            seconds: 213,
          },
          {
            id: "snoop-dogg-missionary-14",
            title: "Now or Never (feat. BJ the Chicago Kid)",
            seconds: 182,
          },
          {
            id: "snoop-dogg-missionary-15",
            title: "Gangsta Pose (feat. Dem Jointz, Stalone & Fat Money)",
            seconds: 166,
          },
        ],
      },
    ],
  },
];

// The media server reports the best file quality of each album. The
// metadata service adds popularity, relations, and releases outside it.
const quality: Record<string, string> = {
  "ado-zanmu": "FLAC 24/96",
  "ado-kyougen": "FLAC 16/44.1",
  "9lana-doll": "FLAC 24/48",
  "the-beatles-abbey-road": "FLAC 24/96",
  "pink-floyd-animals-remix": "FLAC 24/192",
};
export const artists: Artist[] = library.map((artist) => ({
  ...artist,
  ...artistDetails[artist.id],
  albums: artist.albums.map((album) => ({
    quality: quality[album.id] ?? "MP3 320",
    ...album,
    ...albumDetails[album.id],
  })),
}));

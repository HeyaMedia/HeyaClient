import type { Station } from "../../model.ts";

import velvetRelay from "./covers/velvet-relay.svg";
import harborAfterDark from "./covers/harbor-after-dark.svg";
import apricotStatic from "./covers/apricot-static.svg";
import pinewireRadio from "./covers/pinewire-radio.svg";
import grooveSalad from "./covers/groove-salad.svg";
import droneZone from "./covers/drone-zone.svg";
import secretAgent from "./covers/secret-agent.svg";
import indiePopRocks from "./covers/indie-pop-rocks.svg";
import folkForward from "./covers/folk-forward.svg";
import sonicUniverse from "./covers/sonic-universe.svg";
import fip from "./covers/fip.svg";
import radioSwissJazz from "./covers/radio-swiss-jazz.svg";
import radioSwissClassic from "./covers/radio-swiss-classic.svg";
import radioParadise from "./covers/radio-paradise.svg";
import ntsRadio from "./covers/nts-radio.svg";

// The first four stations are samples: they have no stream and report a
// rotation of made-up tracks. The others are public streams. The client
// opens a stream only when the "Play radio streams" setting is on.
export const stations: Station[] = [
  {
    id: "station-velvet-relay",
    title: "Velvet Relay",
    genre: "Jazz",
    cover: velvetRelay,
    now: "After Closing · Leon March Trio",
    country: "Denmark",
    language: "Danish",
    description:
      "Late-night trios and quartets from small clubs, with very little talk between the sets.",
    playlist: [
      { title: "After Closing", artist: "Leon March Trio", seconds: 312 },
      { title: "Coat Check", artist: "Ida Brask Quartet", seconds: 268 },
      { title: "Two Chairs Left", artist: "Leon March Trio", seconds: 401 },
      { title: "Harbor Lights, Slowly", artist: "Saga Holm", seconds: 344 },
    ],
  },
  {
    id: "station-harbor-after-dark",
    title: "Harbor After Dark",
    genre: "Ambient",
    cover: harborAfterDark,
    now: "Buoy Lights · Tidal Glass",
    country: "Japan",
    language: "Japanese",
    description: "Slow ambient music and field recordings from ports, ferries, and sea walls.",
    playlist: [
      { title: "Buoy Lights", artist: "Tidal Glass", seconds: 420 },
      { title: "Container Crane at 3 AM", artist: "Mio Arata", seconds: 515 },
      { title: "Breakwater", artist: "Tidal Glass", seconds: 376 },
    ],
  },
  {
    id: "station-apricot-static",
    title: "Apricot Static",
    genre: "Indie",
    cover: apricotStatic,
    now: "Green Receipt · Kitchen Weather",
    country: "Spain",
    language: "Spanish",
    description:
      "New indie pop and guitar records, chosen by a rotating crew of record-shop staff.",
    playlist: [
      { title: "Green Receipt", artist: "Kitchen Weather", seconds: 198 },
      { title: "Bicicleta Prestada", artist: "Las Hojas", seconds: 224 },
      { title: "Second Floor Party", artist: "Paper Lanterns", seconds: 187 },
      { title: "Mapa de Verano", artist: "Las Hojas", seconds: 241 },
    ],
  },
  {
    id: "station-pinewire-radio",
    title: "Pinewire Radio",
    genre: "Folk",
    cover: pinewireRadio,
    now: "Where the Fence Ends · Alma Wren",
    country: "Canada",
    language: "English",
    description: "Folk songs, fiddle tunes, and porch recordings from the northern woods.",
    playlist: [
      { title: "Where the Fence Ends", artist: "Alma Wren", seconds: 236 },
      { title: "Cedar Smoke", artist: "The Long Portage", seconds: 289 },
      { title: "Snowshoe Reel", artist: "Ruth Ashdown", seconds: 174 },
    ],
  },
  {
    id: "station-somafm-groove-salad",
    title: "Groove Salad",
    genre: "Ambient",
    cover: grooveSalad,
    now: "Ambient and downtempo beats",
    country: "United States",
    language: "English",
    description: "A nicely chilled plate of ambient/downtempo beats and grooves. From SomaFM.",
    stream: "https://ice6.somafm.com/groovesalad-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/groovesalad/",
  },
  {
    id: "station-somafm-drone-zone",
    title: "Drone Zone",
    genre: "Ambient",
    cover: droneZone,
    now: "Atmospheric textures with minimal beats",
    country: "United States",
    language: "English",
    description:
      "Served best chilled, safe with most medications. Atmospheric textures with minimal beats. From SomaFM.",
    stream: "https://ice6.somafm.com/dronezone-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/dronezone/",
  },
  {
    id: "station-somafm-secret-agent",
    title: "Secret Agent",
    genre: "Lounge",
    cover: secretAgent,
    now: "Spy soundtracks and lounge",
    country: "United States",
    language: "English",
    description:
      "The soundtrack for your stylish, mysterious, dangerous life. For Spies and PIs too! From SomaFM.",
    stream: "https://ice6.somafm.com/secretagent-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/secretagent/",
  },
  {
    id: "station-somafm-indie-pop-rocks",
    title: "Indie Pop Rocks!",
    genre: "Indie",
    cover: indiePopRocks,
    now: "New and classic indie pop",
    country: "United States",
    language: "English",
    description: "New and classic favorite indie pop tracks. From SomaFM.",
    stream: "https://ice6.somafm.com/indiepop-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/indiepop/",
  },
  {
    id: "station-somafm-folk-forward",
    title: "Folk Forward",
    genre: "Folk",
    cover: folkForward,
    now: "Indie folk and alt-folk",
    country: "United States",
    language: "English",
    description: "Indie Folk, Alt-folk and the occasional folk classics. From SomaFM.",
    stream: "https://ice2.somafm.com/folkfwd-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/folkfwd/",
  },
  {
    id: "station-somafm-sonic-universe",
    title: "Sonic Universe",
    genre: "Jazz",
    cover: sonicUniverse,
    now: "Eclectic and avant-garde jazz",
    country: "United States",
    language: "English",
    description:
      "Transcending the world of jazz with eclectic, avant-garde takes on tradition. From SomaFM.",
    stream: "https://ice2.somafm.com/sonicuniverse-128-mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://somafm.com/sonicuniverse/",
  },
  {
    id: "station-fip",
    title: "FIP",
    genre: "Eclectic",
    cover: fip,
    now: "Jazz, pop, rock, and world music",
    country: "France",
    language: "French",
    description:
      "Radio France's music station: a continuous mix of jazz, pop, rock, electronic, and world music.",
    stream: "https://icecast.radiofrance.fr/fip-midfi.mp3",
    codec: "MP3",
    bitrate: 128,
    website: "https://www.radiofrance.fr/fip",
  },
  {
    id: "station-radio-swiss-jazz",
    title: "Radio Swiss Jazz",
    genre: "Jazz",
    cover: radioSwissJazz,
    now: "Jazz, soul, and blues",
    country: "Switzerland",
    language: "German",
    description: "Jazz, soul, and blues around the clock from the Swiss public broadcaster.",
    stream: "https://stream.srg-ssr.ch/m/rsj/mp3_128",
    codec: "MP3",
    bitrate: 128,
    website: "https://www.radioswissjazz.ch",
  },
  {
    id: "station-radio-swiss-classic",
    title: "Radio Swiss Classic",
    genre: "Classical",
    cover: radioSwissClassic,
    now: "Classical music without interruption",
    country: "Switzerland",
    language: "German",
    description: "Classical music around the clock from the Swiss public broadcaster.",
    stream: "https://stream.srg-ssr.ch/m/rsc_de/mp3_128",
    codec: "MP3",
    bitrate: 128,
    website: "https://www.radioswissclassic.ch",
  },
  {
    id: "station-radio-paradise",
    title: "Radio Paradise",
    genre: "Eclectic",
    cover: radioParadise,
    now: "Rock, world, and electronic, mixed by hand",
    country: "United States",
    language: "English",
    description:
      "A listener-supported mix of rock, world, electronic, and jazz, chosen by human hosts.",
    stream: "https://stream.radioparadise.com/mp3-128",
    codec: "MP3",
    bitrate: 128,
    website: "https://radioparadise.com",
  },
  {
    id: "station-nts-1",
    title: "NTS 1",
    genre: "Eclectic",
    cover: ntsRadio,
    now: "Live shows from London",
    country: "United Kingdom",
    language: "English",
    description: "Live shows and guest mixes broadcast from London and other cities.",
    stream: "https://stream-relay-geo.ntslive.net/stream",
    codec: "MP3",
    bitrate: 128,
    website: "https://www.nts.live",
  },
];

/** Stations the sample listener marked as favorites. */
export const favored = ["station-velvet-relay", "station-somafm-groove-salad", "station-fip"];

import type { MediaFile, ScreenTitle, Stream } from "../../model";

// Media server file details: container, video, and the audio and subtitle
// streams a player can choose. The metadata service never reports these.
const english = (codec: string, channels: string): Stream => ({
  language: "English",
  codec,
  channels,
  default: true,
});
const commentary: Stream = {
  language: "English",
  codec: "AC3",
  channels: "2.0",
  title: "Commentary",
};
const danishSubs: Stream = { language: "Danish", codec: "SRT" };
const englishSubs: Stream = { language: "English", codec: "PGS" };
const sdh: Stream = { language: "English", codec: "SRT", title: "SDH" };
const japanese = (channels: string): Stream => ({
  language: "Japanese",
  codec: "FLAC",
  channels,
  default: true,
});

function file(id: string, gigabytes: number, extra: Partial<MediaFile> = {}): MediaFile {
  return {
    id,
    container: "MKV",
    gigabytes,
    resolution: "4K",
    video: "HEVC Main 10",
    hdr: "HDR10",
    audio: [english("TrueHD Atmos", "7.1")],
    subtitles: [englishSubs, danishSubs, sdh],
    ...extra,
  };
}

export const files: Record<string, MediaFile[]> = {
  "dune-2": [file("dune-2-uhd", 71.2, { hdr: "Dolby Vision" })],
  dune: [file("dune-uhd", 62.8, { hdr: "Dolby Vision" })],
  interstellar: [file("interstellar-uhd", 74.5, { audio: [english("DTS-HD MA", "5.1")] })],
  "blade-runner-2049": [
    file("blade-runner-2049-uhd", 58.1, { audio: [english("TrueHD Atmos", "7.1"), commentary] }),
  ],
  inception: [file("inception-uhd", 55.3, { audio: [english("DTS-HD MA", "5.1")] })],
  "the-matrix": [
    file("the-matrix-uhd", 49.7, {
      hdr: "Dolby Vision",
      audio: [english("TrueHD Atmos", "7.1"), commentary],
    }),
  ],
  alien: [
    file("alien-theatrical", 52.6, {
      edition: "Theatrical",
      minutes: 117,
      audio: [english("DTS-HD MA", "5.1"), commentary],
    }),
    file("alien-directors-cut", 52.1, {
      edition: "Director's Cut",
      minutes: 116,
      audio: [english("DTS-HD MA", "5.1")],
    }),
  ],
  "the-dark-knight": [
    file("the-dark-knight-uhd", 66.0, { edition: "IMAX", audio: [english("TrueHD", "5.1")] }),
  ],
  "spirited-away": [
    file("spirited-away-bd", 31.4, {
      resolution: "1080p",
      video: "AVC High",
      hdr: undefined,
      audio: [japanese("2.0"), { language: "English", codec: "DTS-HD MA", channels: "2.0" }],
      subtitles: [englishSubs, danishSubs],
    }),
  ],
};
export const defaultFiles = (title: ScreenTitle) => [
  file(title.id + "-file", title.kind === "movie" ? 24.6 : 4.2, {
    resolution: "1080p",
    video: "HEVC Main 10",
    hdr: undefined,
    audio: title.kind === "anime"
      ? [japanese("2.0"), { language: "English", codec: "AC3", channels: "5.1" }]
      : [english("EAC3", "5.1")],
    subtitles: [englishSubs, danishSubs],
  }),
];

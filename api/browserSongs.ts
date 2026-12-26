// The kinds of songs that this browser plays, as it says itself.
import { pageWindow } from "./page";

const containers: Record<string, string> = {
  flac: "audio/flac",
  mp3: "audio/mpeg",
  mp4: 'audio/mp4; codecs="mp4a.40.2"',
  ogg: 'audio/ogg; codecs="vorbis"',
  wav: "audio/wav",
  aac: "audio/aac",
  aiff: "audio/aiff",
  caf: "audio/x-caf",
  webm: 'audio/webm; codecs="opus"',
};
const wav = 'audio/wav; codecs="1"';
const codecs: Record<string, string> = {
  flac: "audio/flac",
  mp3: "audio/mpeg",
  aac: 'audio/mp4; codecs="mp4a.40.2"',
  alac: 'audio/mp4; codecs="alac"',
  vorbis: 'audio/ogg; codecs="vorbis"',
  opus: 'audio/ogg; codecs="opus"',
  pcm_s16le: wav,
  pcm_s24le: wav,
  pcm_s32le: wav,
  pcm_f32le: wav,
  pcm_u8: wav,
};

type Says = (type: string) => string;
export function playable(says: Says) {
  const those = (types: Record<string, string>) =>
    Object.keys(types).filter((name) => says(types[name]) !== "");
  return { containers: those(containers), audio_codecs: those(codecs) };
}

let known: ReturnType<typeof playable> | undefined;
/** Undefined in the app, whose engine plays more. */
export function browserSongs() {
  if (known) return known;
  const audio = pageWindow()?.document?.createElement("audio") as
    | { canPlayType?: Says }
    | undefined;
  if (!audio?.canPlayType) return;
  return known = playable((type) => audio.canPlayType!(type));
}

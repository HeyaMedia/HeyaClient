// What happens to the sound between the file and the output, in order. The
// player's track information and the playing track's page list these steps.
import { inside, later, number, plural, said, t } from "../i18n";
import type { Schema } from "../api/client";

export interface Step {
  name: string;
  text: string;
  /** The step changes the samples, so the output differs from the file. */
  changes: boolean;
}

export interface SignalInput {
  /** The server's answer; undefined for a local sample. */
  quality?: Schema["AudioQuality"] | null;
  /** The engine's report: "FLAC · 16-bit · 44.1 kHz · Stereo → 44100 Hz · … → Device · …". */
  engine?: string | null;
  /** The output's name, such as "Studio Display". */
  device?: string;
  gainSource?: string | null;
  gainMode?: string;
  peakLimited?: boolean;
  leveling: boolean;
  tone: { on: boolean; preset: string };
  /** The name of the headphone correction in effect. */
  correction?: string;
  bass: number;
  rate: number;
  volume: number;
}

const khz = (hz: string | number) => Number(hz) / 1000 + " kHz";
function formatText(f: Schema["AudioFormat"]) {
  const codec = f.codec.startsWith("pcm_") ? "PCM" : f.codec.toUpperCase();
  return [
    codec,
    f.bit_depth && t("{n}-bit", { n: f.bit_depth }),
    f.sample_rate && khz(f.sample_rate),
    f.channel_layout || (f.channels && plural(f.channels, "{n} channels", "{n} channels")),
    f.bit_rate && t("{n} kbit/s", { n: Math.round(f.bit_rate / 1000) }),
  ].filter(Boolean).join(" · ");
}
const sources: Record<string, string> = {
  original_mix: later("the original mix"),
  r128: later("R128 tags"),
  replay_gain: later("ReplayGain tags"),
  measured: later("a measurement"),
};

export function signalSteps(p: SignalInput): Step[] {
  const [decoded = "", mixer = "", output = ""] = (p.engine ?? "").split(" → ");
  const steps: Step[] = [];
  const add = (name: string, text: string, changes = false) => steps.push({ name, text, changes });
  const source = p.quality ? formatText(p.quality.source) : decoded;
  if (source) add(t("File"), source);
  if (p.quality) {
    if (p.quality.original_audio) add(t("Server"), t("Sends the file's own audio"));
    else {add(
        t("Server"),
        t("Converts to {delivered}", { delivered: formatText(p.quality.delivered) }),
        true,
      );}
  }
  if (!p.engine) return steps;
  if (decoded.includes("downmix")) add(t("Channels"), t("Mixed down to stereo"), true);
  const resampled = /resampled to (\d+) Hz/.exec(mixer);
  if (resampled) {
    add(t("Sample rate"), t("Resampled to {resampled}", { resampled: khz(resampled[1]) }), true);
  }

  const level = /gain ([+-][\d.]+) dB/.exec(mixer);
  const db = level ? Number(level[1]) : 0;
  if (!p.leveling) add(t("Volume leveling"), t("Off"));
  else {
    const from = p.gainSource
      ? said(sources[p.gainSource]) ?? p.gainSource.replaceAll("_", " ")
      : "";
    add(
      t("Volume leveling"),
      [
        db ? (db > 0 ? "+" : "−") + number(Math.abs(db), 1) + " dB" : t("No change"),
        db && p.gainMode ? p.gainMode === "album" ? t("for the album") : t("for the track") : "",
        db && from ? t("from {from}", { from }) : "",
        db && p.peakLimited ? t("held back at the peak") : "",
      ].filter(Boolean).join(" · "),
      db !== 0,
    );
  }
  if (p.correction) add(t("Headphone correction"), p.correction, true);
  add(t("Equalizer"), p.tone.on ? said(p.tone.preset) : t("Off"), p.tone.on);
  if (p.bass) add(t("Bass"), "+" + Math.round(p.bass * 100) + "%", true);
  if (p.rate !== 1) add(t("Speed"), p.rate + "×", true);
  if (mixer.includes("crossfading")) add(t("Crossfade"), t("Two songs overlap now"), true);
  add(t("Volume"), Math.round(p.volume * 100) + "%", p.volume < 1);

  const out = /(\d+) Hz(?: · (\S+))?(?: · (\d+) ch)?/.exec(output);
  const again = output.includes("resampled to");
  add(
    t("Output"),
    [
      p.device,
      out ? (again ? t("resampled to {rate}", { rate: khz(out[1]) }) : khz(out[1])) : output,
    ].filter(Boolean).join(" · "),
    again,
  );
  return steps;
}

/** The whole path in one line. */
export function signalVerdict(steps: Step[]) {
  const changed = steps.filter((s) => s.changes).map((s) => s.name);
  if (!changed.length) return t("Nothing changes the sound on the way to the system");
  if (changed.length === 1 && changed[0] === t("Volume")) return t("Only the volume is changed");
  return t("Changed by {changed}", {
    changed: changed.map((name) => inside(name)).join(", "),
  });
}

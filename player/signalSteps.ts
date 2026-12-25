// What happens to the sound between the file and the output, in order. The
// player's track information and the playing track's page list these steps.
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
export function formatText(f: Schema["AudioFormat"]) {
  const codec = f.codec.startsWith("pcm_") ? "PCM" : f.codec.toUpperCase();
  return [
    codec,
    f.bit_depth && f.bit_depth + "-bit",
    f.sample_rate && khz(f.sample_rate),
    f.channel_layout || (f.channels && f.channels + " channels"),
    f.bit_rate && Math.round(f.bit_rate / 1000) + " kbit/s",
  ].filter(Boolean).join(" · ");
}
const sources: Record<string, string> = {
  original_mix: "the original mix",
  r128: "R128 tags",
  replay_gain: "ReplayGain tags",
  measured: "a measurement",
};

export function signalSteps(p: SignalInput): Step[] {
  const [decoded = "", mixer = "", output = ""] = (p.engine ?? "").split(" → ");
  const steps: Step[] = [];
  const add = (name: string, text: string, changes = false) => steps.push({ name, text, changes });
  const source = p.quality ? formatText(p.quality.source) : decoded;
  if (source) add("File", source);
  if (p.quality) {
    if (p.quality.original_audio) add("Server", "Sends the file's own audio");
    else add("Server", "Converts to " + formatText(p.quality.delivered), true);
  }
  if (!p.engine) return steps;
  if (decoded.includes("downmix")) add("Channels", "Mixed down to stereo", true);
  const resampled = /resampled to (\d+) Hz/.exec(mixer);
  if (resampled) add("Sample rate", "Resampled to " + khz(resampled[1]), true);

  const level = /gain ([+-][\d.]+) dB/.exec(mixer);
  const db = level ? Number(level[1]) : 0;
  if (!p.leveling) add("Volume leveling", "Off");
  else {
    const from = p.gainSource ? sources[p.gainSource] ?? p.gainSource.replaceAll("_", " ") : "";
    add(
      "Volume leveling",
      [
        db ? (db > 0 ? "+" : "−") + Math.abs(db).toFixed(1) + " dB" : "No change",
        db && p.gainMode ? "for the " + p.gainMode : "",
        db && from ? "from " + from : "",
        db && p.peakLimited ? "held back at the peak" : "",
      ].filter(Boolean).join(" · "),
      db !== 0,
    );
  }
  if (p.correction) add("Headphone correction", p.correction, true);
  add("Equalizer", p.tone.on ? p.tone.preset : "Off", p.tone.on);
  if (p.bass) add("Bass", "+" + Math.round(p.bass * 100) + "%", true);
  if (p.rate !== 1) add("Speed", p.rate + "×", true);
  if (mixer.includes("crossfading")) add("Crossfade", "Two songs overlap now", true);
  add("Volume", Math.round(p.volume * 100) + "%", p.volume < 1);

  const out = /(\d+) Hz(?: · (\S+))?(?: · (\d+) ch)?/.exec(output);
  const again = output.includes("resampled to");
  add(
    "Output",
    [
      p.device,
      out ? (again ? "resampled to " : "") + khz(out[1]) : output,
    ].filter(Boolean).join(" · "),
    again,
  );
  return steps;
}

/** The whole path in one line. */
export function signalVerdict(steps: Step[]) {
  const changed = steps.filter((s) => s.changes).map((s) => s.name);
  if (!changed.length) return "Nothing changes the sound on the way to the system";
  if (changed.length === 1 && changed[0] === "Volume") return "Only the volume is changed";
  return "Changed by " + changed.map((name) => name.toLowerCase()).join(", ");
}

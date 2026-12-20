import { cleanup, Scroll, signal, Text, View } from "nsh";
import { Video, type VideoStats } from "heya-native";
import { time } from "../library";
import { audioTrack, playing, position } from "../store";
import { barHeight, compact, ink, inset, radius, row, type } from "../theme";
import { Circle } from "../components/Controls";
import type { MediaFile } from "../model";
import type { PlaybackPlan } from "../api/types";
import type { PlaySummary } from "../api/play";

// Statistics for nerds: what the player decodes and draws, over the video.
// A native session reports libmpv's figures; the fixture player shows the
// file's catalogue details and its clock.

type Rows = [string, string][];

const fixed = (n: number | null | undefined, digits = 0, unit = "") =>
  n == null || !Number.isFinite(n) ? "" : n.toFixed(digits) + unit;
const rate = (bits: number | null | undefined) =>
  bits == null || !Number.isFinite(bits) || bits <= 0 ? "" : bits >= 1e6 ? (bits / 1e6).toFixed(2) + " Mb/s" : Math.round(bits / 1e3) + " kb/s";
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join("  ·  ");
const upper = (s: string | null | undefined) => (s ? s.toUpperCase() : "");

// HDR from the transfer function, as players label it.
function range(gamma: string | null | undefined, peak: number | null | undefined) {
  if (gamma === "pq") return "HDR10 (PQ)";
  if (gamma === "hlg") return "HLG";
  return gamma ? "SDR" + (peak && peak > 1 ? " · peak " + peak.toFixed(1) : "") : "";
}

function averageBitrate(bytes: number, duration: number) {
  const average = rate(8 * bytes / duration);
  return average ? average + " (file average)" : "";
}

/** libmpv's figures, with the catalog's file size when the demuxer has no rate or size. */
export function nativeRows(s: VideoStats, file?: MediaFile, duration = 0, speed = s.speed ?? 1): Rows {
  const transfer = s as VideoStats & { transferBps?: number | null; targetKbps?: number | null; qualityDecision?: string | null };
  const bitrate = rate(s.videoBitrate) ||
    averageBitrate(s.fileSize ?? (file?.gigabytes ?? 0) * 1024 ** 3, s.duration || duration);
  return [
    ["Container", s.fileFormat ?? ""],
    ["Video", join(upper(s.videoFormat), s.videoCodec)],
    ["Resolution", join(s.width && s.height ? s.width + "×" + s.height : "", s.pixelFormat, s.hardwarePixelFormat)],
    ["Frame rate", join(fixed(s.estimatedFps, 3, " fps"), s.containerFps ? "container " + fixed(s.containerFps, 3) : "")],
    ["Decoder", s.hwdecCurrent && s.hwdecCurrent !== "no" ? s.hwdecCurrent + " (hardware)" : "software"],
    [
      "Dropped",
      join(
        fixed(s.frameDropCount ?? 0, 0, " output"),
        fixed(s.decoderFrameDropCount ?? 0, 0, " decoder"),
        fixed(s.delayedFrameCount ?? 0, 0, " late"),
      ),
    ],
    ["Video bitrate", bitrate],
    ["Transfer", rate(transfer.transferBps)],
    ["Quality", join(transfer.qualityDecision, transfer.targetKbps ? rate(transfer.targetKbps * 1000) + " target" : "")],
    ["Color", join(s.colorMatrix, s.primaries, s.gamma, s.colorLevels)],
    ["Range", join(range(s.gamma, s.signalPeak), s.toneMapping)],
    ["Audio", join(upper(s.audioCodecName), s.audioChannels, fixed(s.audioSampleRate, 0, " Hz"), s.audioFormat, rate(s.audioBitrate))],
    ["Cache", fixed(s.cacheSeconds, 1, " s ahead")],
    ["A/V sync", fixed(s.avsync == null ? null : s.avsync * 1000, 1, " ms")],
    ["Position", time(s.position ?? 0) + " / " + time(s.duration ?? 0)],
    ["Speed", speed + "×"],
    ["Renderer", join(s.renderer ?? "libmpv", s.surface, fixed(s.renderedFrames, 0, " frames"))],
  ];
}

const actions: Record<string, string> = {
  direct: "Direct play",
  remux: "Remux",
  convert_audio: "Convert audio",
  transcode: "Transcode",
};
/** How the server delivers the file and what it plays, from the play response. */
export function serverRows(plan: PlaybackPlan, summary: PlaySummary): Rows {
  const local = (plan as PlaybackPlan & { client_tone_mapping?: boolean }).client_tone_mapping;
  const reasons = plan.reasons.map((reason) => reason.replace(/_/g, " ")).join(", ");
  return [
    ["Delivery", join(actions[plan.action] ?? plan.action, reasons)],
    ["Tone mapping", plan.tone_map ? "Server · HDR to SDR" : local ? "Native · HDR to SDR" : ""],
    ["Subtitles", plan.burn_subtitle ? "Server overlay" : ""],
    ["Source video", summary.video ?? ""],
    ["Source audio", summary.audio ?? ""],
    ["HDR", summary.hdr ?? ""],
  ];
}

/** The fixture file's details and the fixture clock, as rows. */
export function fixtureRows(file: MediaFile | undefined, seconds: number, duration: number, audio: number, speed = 1): Rows {
  const stream = file?.audio[audio] ?? file?.audio[0];
  return [
    ["Source", "Fixture: no media is decoded"],
    ["Container", file ? join(file.container, file.gigabytes + " GB", file.edition) : ""],
    ["Video", file ? join(file.video, file.resolution, file.hdr) : ""],
    ["Audio", stream ? join(stream.codec, stream.channels, stream.language) : ""],
    ["Subtitles", file ? file.subtitles.map((s) => s.language).join(", ") : ""],
    ["Position", time(seconds) + " / " + time(duration)],
    ["Speed", speed + "×"],
    ["Clock", "Fixture clock"],
  ];
}

/**
 * The statistics overlay. With `session` it reads libmpv twice a second
 * while open; without, it describes the playing fixture.
 */
export function Stats(p: {
  session: number | null;
  duration: number;
  rate: number;
  web: boolean;
  /** A server playback's plan and summary. */
  server?: { plan: PlaybackPlan; summary: PlaySummary };
  recovery?: string;
  focus: (inside: boolean) => void;
  close: () => void;
}) {
  const id = p.session;
  const live = signal<VideoStats | null>(id == null ? null : Video.stats(id));
  if (id != null) {
    const timer = setInterval(() => live.set(Video.stats(id)), 500);
    cleanup(() => clearInterval(timer));
  }
  const rows = (): Rows => {
    const file = playing()?.file;
    const server = p.server ? serverRows(p.server.plan, p.server.summary) : [];
    if (p.recovery) server.push(["Recovery", p.recovery]);
    if (p.session != null) {
      const s = live();
      return [...server, ...(s ? nativeRows(s, file, p.duration, s.speed ?? p.rate) : [["Status", "Reading statistics…"], ["Speed", p.rate + "×"]] as Rows)];
    }
    if (p.web) {
      return [
        ...server,
        ["Renderer", "Browser video"],
        ["Position", time(position()) + " / " + time(p.duration)],
        ["Speed", p.rate + "×"],
      ];
    }
    return fixtureRows(file, position(), p.duration, audioTrack(), p.rate);
  };
  return (
    <View
      accessible
      accessibilityLabel="Statistics for nerds"
      onFocusIn={() => p.focus(true)}
      onFocusOut={() => p.focus(false)}
      style={{
        position: "absolute",
        top: barHeight + 12,
        left: compact() ? 10 : inset(),
        right: compact() ? 10 : undefined,
        width: compact() ? undefined : 470,
        maxHeight: "78%",
        padding: 14,
        gap: 7,
        borderRadius: radius.card,
        backgroundColor: ink.glass,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { justifyContent: "space-between", marginTop: -6, marginRight: -8 }]}>
        <Text style={[type.mono, { color: ink.accent }]}>STATS FOR NERDS</Text>
        <Circle id="close-stats" label="Close statistics" icon="close" size={16} press={p.close} />
      </View>
      <Scroll style={{ flexShrink: 1, minHeight: 0 }}>
        <View style={{ gap: 7 }}>
          <Each of={rows().filter((r) => r[1])} key={(r) => r[0]}>
            {(r) => (
              <View style={[row, { gap: 12, alignItems: "flex-start" }]}>
                <Text style={[type.mono, { width: 114 }]}>{r()[0].toUpperCase()}</Text>
                <Text style={[type.mono, { flex: 1, color: ink.text, letterSpacing: 0.4 }]}>{r()[1]}</Text>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}

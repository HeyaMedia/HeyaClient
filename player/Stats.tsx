import { Clipboard, Scroll, Text, View } from "nsh";
import type { VideoStats } from "heya-native";
import { time } from "../library";
import { audioTrack, playing, position } from "../store";
import { barHeight, compact, ink, inset, radius, row, type } from "../theme";
import { Button, Circle } from "../components/Controls";
import { notify } from "../components/Toast";
import type { MediaFile } from "../model";
import type { PlaybackDynamicRange, PlaybackPlan } from "../api/types";
import type { PlaySummary } from "../api/play";

// Statistics for nerds: what the player decodes and draws, over the video.
// A native session reports libmpv's figures; the fixture player shows the
// file's catalogue details and its clock.

type Rows = [string, string][];
export type RendererStats = VideoStats & {
  outputRange?: string | null;
  displayHeadroom?: number | null;
  sampledPeak?: number | null;
  hardwareDecodeSupported?: boolean | null;
};

const fixed = (n: number | null | undefined, digits = 0, unit = "") =>
  n == null || !Number.isFinite(n) ? "" : n.toFixed(digits) + unit;
const rate = (bits: number | null | undefined) =>
  bits == null || !Number.isFinite(bits) || bits <= 0
    ? ""
    : bits >= 1e6
    ? (bits / 1e6).toFixed(2) + " Mb/s"
    : Math.round(bits / 1e3) + " kb/s";
export { rate as formatBitrate };

export const dynamicRangeLabel = (range: PlaybackDynamicRange | null | undefined) =>
  range
    ? {
      sdr: "SDR",
      hdr10: "HDR10",
      hlg: "HLG",
      dolby_vision: "Dolby Vision",
      unknown: "Unknown",
    }[range]
    : "";

const join = (...parts: (string | null | undefined | false)[]) =>
  parts.filter(Boolean).join("  ·  ");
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
export function nativeRows(
  s: VideoStats,
  file?: MediaFile,
  duration = 0,
  speed = s.speed ?? 1,
): Rows {
  const output: RendererStats = s;
  const bitrate = rate(s.videoBitrate) ||
    averageBitrate(s.fileSize ?? (file?.gigabytes ?? 0) * 1024 ** 3, s.duration || duration);
  return [
    ["Container", s.fileFormat ?? ""],
    ["Video", join(upper(s.videoFormat), s.videoCodec)],
    [
      "Resolution",
      join(
        s.width && s.height ? s.width + "×" + s.height : "",
        s.pixelFormat,
        s.hardwarePixelFormat,
      ),
    ],
    [
      "Frame rate",
      join(
        fixed(s.estimatedFps, 3, " fps"),
        s.containerFps ? "container " + fixed(s.containerFps, 3) : "",
      ),
    ],
    [
      "Decoder",
      s.hwdecCurrent && s.hwdecCurrent !== "no"
        ? s.hwdecCurrent + " (hardware)"
        : output.hardwareDecodeSupported === false
        ? "Software · no " + upper(s.videoFormat) + " hardware decoder"
        : "software",
    ],
    [
      "Dropped",
      join(
        fixed(s.frameDropCount ?? 0, 0, " output"),
        fixed(s.decoderFrameDropCount ?? 0, 0, " decoder"),
        fixed(s.delayedFrameCount ?? 0, 0, " late"),
      ),
    ],
    ["Video bitrate", bitrate],
    ["Transfer", rate(s.transferBps)],
    [
      "Adaptive quality",
      join(s.qualityDecision, s.targetKbps ? rate(s.targetKbps * 1000) + " target" : ""),
    ],
    ["Color", join(s.colorMatrix, s.primaries, s.gamma, s.colorLevels)],
    ["Range", range(s.gamma, s.signalPeak)],
    ["Display output", output.outputRange ?? "Unknown"],
    ["Sampled peak", fixed(output.sampledPeak, 2, "× SDR white before display mapping")],
    ["Display headroom", fixed(output.displayHeadroom, 2, "× SDR white")],
    ["Renderer tone map", s.toneMapping ?? ""],
    [
      "Audio",
      join(
        upper(s.audioCodecName),
        s.audioChannels,
        fixed(s.audioSampleRate, 0, " Hz"),
        s.audioFormat,
        rate(s.audioBitrate),
      ),
    ],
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
  const output = plan.output;
  const reasons = plan.reasons.map((reason) => reason.replace(/_/g, " ")).join(", ");
  const option = plan.quality_options?.find(({ id }) => id === plan.quality);
  return [
    ["Selection", option?.label ?? (plan.quality === "auto" ? "Automatic" : plan.quality ?? "")],
    ["Source video", summary.video ?? ""],
    ["Source audio", summary.audio ?? ""],
    ["Source range", summary.hdr || dynamicRangeLabel(plan.source_dynamic_range)],
    ["Delivery", join(actions[plan.action] ?? plan.action, reasons)],
    [
      "Delivered video",
      join(
        upper(output?.video_codec),
        output?.width && output.height ? output.width + "×" + output.height : "",
      ),
    ],
    ["Delivered audio", upper(output?.audio_codec)],
    ["Delivered range", dynamicRangeLabel(output?.dynamic_range) || (plan.tone_map ? "SDR" : "")],
    ["Planned bitrate", output?.kbps ? rate(output.kbps * 1000) : ""],
    ["Server tone map", plan.tone_map ? "HDR to SDR" : ""],
    ["Subtitles", plan.burn_subtitle ? "Server overlay" : ""],
  ];
}

/** The fixture file's details and the fixture clock, as rows. */
export function fixtureRows(
  file: MediaFile | undefined,
  seconds: number,
  duration: number,
  audio: number,
  speed = 1,
): Rows {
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
 * The statistics overlay combines the server's delivery plan with renderer measurements.
 */
export function Stats(p: {
  session: number | null;
  nativeStats?: VideoStats | null;
  duration: number;
  rate: number;
  web: boolean;
  webDimensions?: { width: number; height: number };
  /** A server playback's plan and summary. */
  server?: { plan: PlaybackPlan; summary: PlaySummary };
  recovery?: string;
  focus: (inside: boolean) => void;
  close: () => void;
}) {
  const rows = (): Rows => {
    const file = playing()?.file;
    const server = p.server ? serverRows(p.server.plan, p.server.summary) : [];
    if (p.recovery) server.push(["Recovery", p.recovery]);
    if (p.session != null) {
      const s = p.nativeStats;
      if (!s) return [...server, ["Status", "Reading statistics…"], ["Speed", p.rate + "×"]];
      const renderer = nativeRows(s, p.server ? undefined : file, p.duration, s.speed ?? p.rate)
        .map(([label, value]): [string, string] => {
          if (label === "Range") return ["Decoded range", value];
          if (p.server && label === "Video bitrate") {
            return [label, rate(s.videoBitrate) || "Unavailable"];
          }
          return [label, value];
        });
      return [...server, ...renderer];
    }
    if (p.web) {
      return [
        ...server,
        ["Renderer", "Browser video"],
        [
          "Decoded size",
          p.webDimensions ? p.webDimensions.width + "×" + p.webDimensions.height : "",
        ],
        ["Video bitrate", "Unavailable from the browser"],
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
        width: compact() ? undefined : 520,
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
        <View style={[row, { gap: 4 }]}>
          <Button
            small
            id="copy-stats"
            label="Copy"
            press={() => {
              const text = rows().filter((r) => r[1]).map((r) => r.join(": ")).join("\n");
              void Clipboard.writeText(text).then(
                () => notify("Copied the playback details.", { tone: "good" }),
                () => notify("Could not copy the playback details.", { tone: "poor" }),
              );
            }}
          />
          <Circle
            id="close-stats"
            label="Close statistics"
            icon="close"
            size={16}
            press={p.close}
          />
        </View>
      </View>
      <Scroll style={{ flexShrink: 1, minHeight: 0 }}>
        <View style={{ gap: 7 }}>
          <Each of={rows().filter((r) => r[1])} key={(r) => r[0]}>
            {(r) => (
              <View style={[row, { gap: 12, alignItems: "flex-start" }]}>
                <Text style={[type.mono, { width: compact() ? 114 : 148 }]}>
                  {r()[0].toUpperCase()}
                </Text>
                <Text style={[type.mono, { flex: 1, color: ink.text, letterSpacing: 0.4 }]}>
                  {r()[1]}
                </Text>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}

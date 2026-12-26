import { Scroll, Text, View } from "nsh";
import { capitals, later, number, said, t } from "../i18n";
import { fromServer } from "../i18n/server";
import type { VideoStats } from "heya-native";
import { bitrate, time } from "../library";
import { playing, position } from "../store";
import { barHeight, compact, ink, inset, rounding, row, type } from "../theme";
import { Button, Circle } from "../components/Controls";
import { copyText } from "../components/Toast";
import type { MediaFile } from "../model";
import type { PlaybackDynamicRange, PlaybackPlan } from "../api/types";
import type { PlaySummary } from "../api/play";

// Statistics for nerds: what the player decodes and draws, over the video.
// A native session reports libmpv's figures, beside the server's plan.

type Rows = [string, string][];
export type RendererStats = VideoStats & {
  outputRange?: string | null;
  displayHeadroom?: number | null;
  sampledPeak?: number | null;
  hardwareDecodeSupported?: boolean | null;
};

const fixed = (n: number | null | undefined, digits = 0, unit = "") =>
  n == null || !Number.isFinite(n) ? "" : number(n, digits) + unit;

export const dynamicRangeLabel = (range: PlaybackDynamicRange | null | undefined) =>
  range
    ? {
      sdr: "SDR",
      hdr10: "HDR10",
      hlg: "HLG",
      dolby_vision: "Dolby Vision",
      unknown: t("Unknown"),
    }[range]
    : "";

const join = (...parts: (string | null | undefined | false)[]) =>
  parts.filter(Boolean).join("  ·  ");
const upper = (s: string | null | undefined) => (s ? s.toUpperCase() : "");

// HDR from the transfer function, as players label it.
function range(gamma: string | null | undefined, peak: number | null | undefined) {
  if (gamma === "pq") return "HDR10 (PQ)";
  if (gamma === "hlg") return "HLG";
  return gamma
    ? (peak && peak > 1 ? t("SDR · peak {peak}", { peak: number(peak, 1) }) : "SDR")
    : "";
}

function averageBitrate(bytes: number, duration: number) {
  const average = bitrate(8 * bytes / duration);
  return average ? t("{average} (file average)", { average }) : "";
}

/** libmpv's figures, with the catalog's file size when the demuxer has no rate or size. */
export function nativeRows(
  s: VideoStats,
  file?: MediaFile,
  duration = 0,
  speed = s.speed ?? 1,
): Rows {
  const output: RendererStats = s;
  const measured = bitrate(s.videoBitrate) ||
    averageBitrate(s.fileSize ?? (file?.gigabytes ?? 0) * 1e9, s.duration || duration);
  return [
    [t("Container"), s.fileFormat ?? ""],
    [t("Video"), join(upper(s.videoFormat), s.videoCodec)],
    [
      t("Resolution"),
      join(
        s.width && s.height ? s.width + "×" + s.height : "",
        s.pixelFormat,
        s.hardwarePixelFormat,
      ),
    ],
    [
      t("Frame rate"),
      join(
        fixed(s.estimatedFps, 3, " fps"),
        s.containerFps
          ? t("container {containerFps}", { containerFps: fixed(s.containerFps, 3) })
          : "",
      ),
    ],
    [
      t("Decoder"),
      s.hwdecCurrent && s.hwdecCurrent !== "no"
        ? t("{decoder} (hardware)", { decoder: s.hwdecCurrent })
        : output.hardwareDecodeSupported === false
        ? t("Software · no {videoFormat} hardware decoder", { videoFormat: upper(s.videoFormat) })
        : t("software"),
    ],
    [
      t("Dropped"),
      join(
        fixed(s.frameDropCount ?? 0, 0, " " + t("output")),
        fixed(s.decoderFrameDropCount ?? 0, 0, " " + t("decoder")),
        fixed(s.delayedFrameCount ?? 0, 0, " " + t("late")),
      ),
    ],
    [t("Video bitrate"), measured],
    [t("Transfer"), bitrate(s.transferBps)],
    [
      t("Adaptive quality"),
      join(
        s.qualityDecision,
        s.targetKbps ? t("{targetKbps} target", { targetKbps: bitrate(s.targetKbps * 1000) }) : "",
      ),
    ],
    [t("Color"), join(s.colorMatrix, s.primaries, s.gamma, s.colorLevels)],
    [t("Range"), range(s.gamma, s.signalPeak)],
    [t("Display output"), output.outputRange ?? t("Unknown")],
    [t("Sampled peak"), fixed(output.sampledPeak, 2, t("× SDR white before display mapping"))],
    [t("Display headroom"), fixed(output.displayHeadroom, 2, t("× SDR white"))],
    [t("Renderer tone map"), s.toneMapping ?? ""],
    [
      t("Audio"),
      join(
        upper(s.audioCodecName),
        s.audioChannels,
        fixed(s.audioSampleRate, 0, " Hz"),
        s.audioFormat,
        bitrate(s.audioBitrate),
      ),
    ],
    [t("Cache"), fixed(s.cacheSeconds, 1, " " + t("s ahead"))],
    [t("A/V sync"), fixed(s.avsync == null ? null : s.avsync * 1000, 1, " ms")],
    [t("Position"), time(s.position ?? 0) + " / " + time(s.duration ?? 0)],
    [t("Speed"), speed + "×"],
    [
      t("Renderer"),
      join(s.renderer ?? "libmpv", s.surface, fixed(s.renderedFrames, 0, " " + t("frames"))),
    ],
  ];
}

const actions: Record<string, string> = {
  direct: later("Direct play"),
  remux: later("Remux"),
  convert_audio: later("Convert audio"),
  transcode: later("Transcode"),
};
/** How the server delivers the file and what it plays, from the play response. */
function serverRows(plan: PlaybackPlan, summary: PlaySummary): Rows {
  const output = plan.output;
  const reasons = plan.reasons.map((reason) => reason.replace(/_/g, " ")).join(", ");
  const option = plan.quality_options?.find(({ id }) => id === plan.quality);
  return [
    [
      t("Selection"),
      fromServer(option?.label) ?? (plan.quality === "auto" ? t("Automatic") : plan.quality ?? ""),
    ],
    [t("Source video"), summary.video ?? ""],
    [t("Source audio"), summary.audio ?? ""],
    [t("Source range"), summary.hdr || dynamicRangeLabel(plan.source_dynamic_range)],
    [t("Delivery"), join(said(actions[plan.action]) ?? plan.action, reasons)],
    [
      t("Delivered video"),
      join(
        upper(output?.video_codec),
        output?.width && output.height ? output.width + "×" + output.height : "",
      ),
    ],
    [t("Delivered audio"), upper(output?.audio_codec)],
    [
      t("Delivered range"),
      dynamicRangeLabel(output?.dynamic_range) || (plan.tone_map ? "SDR" : ""),
    ],
    [t("Planned bitrate"), output?.kbps ? bitrate(output.kbps * 1000) : ""],
    [t("Server tone map"), plan.tone_map ? t("HDR to SDR") : ""],
    [t("Subtitles"), plan.burn_subtitle ? t("Server overlay") : ""],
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
    if (p.recovery) server.push([t("Recovery"), p.recovery]);
    if (p.session != null) {
      const s = p.nativeStats;
      if (!s) {
        return [...server, [t("Status"), t("Reading statistics…")], [t("Speed"), p.rate + "×"]];
      }
      const renderer = nativeRows(s, p.server ? undefined : file, p.duration, s.speed ?? p.rate)
        .map(([label, value]): [string, string] => {
          if (label === "Range") return [t("Decoded range"), value];
          if (p.server && label === "Video bitrate") {
            return [label, bitrate(s.videoBitrate) || t("Unavailable")];
          }
          return [label, value];
        });
      return [...server, ...renderer];
    }
    if (p.web) {
      return [
        ...server,
        [t("Renderer"), t("Browser video")],
        [
          t("Decoded size"),
          p.webDimensions ? p.webDimensions.width + "×" + p.webDimensions.height : "",
        ],
        [t("Video bitrate"), t("Unavailable from the browser")],
        [t("Position"), time(position()) + " / " + time(p.duration)],
        [t("Speed"), p.rate + "×"],
      ];
    }
    return server;
  };
  return (
    <View
      accessible
      accessibilityLabel={t("Statistics for nerds")}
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
        ...rounding.card,
        backgroundColor: ink.glass,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={[row, { justifyContent: "space-between", marginTop: -6, marginRight: -8 }]}>
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Stats for nerds"))}</Text>
        <View style={[row, { gap: 4 }]}>
          <Button
            small
            id="copy-stats"
            label={t("Copy")}
            press={() => {
              const text = rows().filter((r) => r[1]).map((r) => r.join(": ")).join("\n");
              void copyText(
                text,
                t("Copied the playback details."),
                t("Could not copy the playback details."),
              );
            }}
          />
          <Circle
            id="close-stats"
            label={t("Close statistics")}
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
                  {capitals(r()[0])}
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

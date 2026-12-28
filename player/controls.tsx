// Controls that the music bar and the film player share.
import { computed, effect, fontScale, shadersAvailable, signal, Text, View } from "nsh";
import { LiquidButton } from "./LiquidButton";
import { toneScope } from "../components/ArtTone";
import { Slider } from "nsh/base";
import { t } from "../i18n";
import { type Playable } from "../library";
import {
  advance,
  audioTrack,
  canAdvance,
  openAlbum,
  paused,
  playing,
  queueSource,
  togglePause,
  volume,
} from "../store";
import {
  center,
  compact,
  curve,
  ink,
  light,
  reduceMotion,
  rounding,
  row,
  thumbRing,
  type,
  width,
} from "../theme";
import { Circle, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { nudgeVolume, toggleMute as toggleAudioMute } from "../shell/menus";
import { openingAudio } from "./ServerAudio";
import { playbackSource } from "./SongInfo";

/** True once a song has been opening for a moment, so a quick start shows nothing. */
function slowOpening() {
  const slow = signal(false);
  effect(() => {
    if (!openingAudio()) return;
    const timer = setTimeout(() => slow.set(true), 400);
    return () => {
      clearTimeout(timer);
      queueMicrotask(() => slow.set(false));
    };
  });
  return computed(() => slow() && openingAudio());
}

/** A round button of the transport in the colors of the cover. */
function Transport(p: {
  id: string;
  label: string;
  icon: SymbolName;
  size: number;
  /** The one that stands out: bright without the pointer too. */
  bright?: boolean;
  disabled?: boolean;
  press: () => void;
}) {
  const tone = toneScope();
  const over = signal(false);
  const rest = () => !p.bright && !over();
  const deep = () => light() ? tone().accent : ink.onArt;
  return (
    <View onMouseEnter={() => over.set(true)} onMouseLeave={() => over.set(false)}>
      <Tap
        depth={rest() ? "raised" : "primary"}
        label={p.label}
        tip
        id={p.id}
        disabled={p.disabled}
        press={p.press}
        style={[center, {
          width: p.size,
          height: p.size,
          borderRadius: p.size / 2,
          backgroundColor: rest() ? tone().selected : tone().accent,
        }]}
        hover={{}}
      >
        {p.disabled ? null : <LiquidButton moves={over()} rest={rest()} />}
        <Icon
          name={p.icon}
          color={p.disabled
            ? ink.text
            : !rest()
            ? tone().onPrimary
            : shadersAvailable()
            ? deep()
            : tone().accent}
          size={Math.round(p.size * 0.45)}
        />
      </Tap>
    </View>
  );
}

export function Play() {
  const tone = toneScope();
  const opening = slowOpening();
  return (
    <View style={center}>
      <Transport
        id="play-pause"
        label={paused() ? t("Play") : t("Pause")}
        icon={paused() ? "play" : "pause"}
        size={42}
        bright={!paused()}
        press={togglePause}
      />
      {opening()
        ? (
          <View
            testID="audio-opening"
            role="status"
            accessibilityLabel={t("Opening audio")}
            style={[
              {
                position: "absolute",
                top: -4,
                left: -4,
                width: 50,
                height: 50,
                borderRadius: 25,
                borderCurve: curve(),
                borderWidth: 2,
                borderColor: ink.rule,
                borderTopColor: tone().accent,
                pointerEvents: "none",
              },
              reduceMotion() ? null : {
                animationName: "spin",
                animationDuration: "1s",
                animationTimingFunction: "linear",
                animationIterationCount: "infinite",
                animationFrameRate: 30,
              },
            ]}
          />
        )
        : null}
    </View>
  );
}

export function Skip(p: { by: number }) {
  return (
    <View style={[center, { width: 44, height: 44 }]}>
      <Transport
        id={p.by > 0 ? "next-item" : "previous-item"}
        label={p.by > 0 ? t("Next") : t("Previous")}
        icon={p.by > 0 ? "next" : "prev"}
        size={34}
        disabled={!canAdvance(p.by)}
        press={() => advance(p.by)}
      />
    </View>
  );
}

export function quality(f: NonNullable<ReturnType<typeof playing>["file"]>) {
  const audio = f.audio[audioTrack()] ?? f.audio[0];
  return [f.resolution, f.hdr, audio?.codec].filter(Boolean).join("  ·  ");
}

// The bar stays mounted for a moment after playback stops; read a blank
// item then rather than the missing one.
const blank: Playable = { id: "", title: "", subtitle: "", duration: 0 };

export const now = () => playing() ?? blank;

// The transport stays in the middle of the window, so both sides get the same
// room. Controls that do not fit fold into the More menu: each place lists its
// own with their widths, the ones that stay longest first.
// These stand before the transport, so that the left side is all the song's.
const songControls = [["love", 36], ["thumbs", 72], ["add", 36]] as const;

const rightControls = [
  ["mute", 46],
  ["expand", 46],
  ["lyrics", 46],
  ["slider", 90],
  ["equalizer", 46],
  ["visualizer", 46],
  ["sleep", 46],
  ["percent", 50],
] as const;

type BarControl = (typeof songControls)[number][0] | (typeof rightControls)[number][0];

// More, the queue and Stop.
const rightLeast = 138;

/** Below this width of the middle, shuffle, repeat and the autopilot are in the More menu. */
export const tightMiddle = 350;

export const barLayout = computed(() => {
  if (compact()) return { middle: 0, shown: ["love", "expand", "lyrics"] as BarControl[] };
  const inner = width() - 76;
  const middle = Math.min(630, Math.max(262, Math.round(width() * 0.44)));
  const side = (inner - middle) / 2;
  const shown: BarControl[] = [];
  const fit = (room: number, controls: readonly (readonly [BarControl, number])[]) => {
    for (const [name, size] of controls) {
      room -= size;
      if (room < 0) return;
      shown.push(name);
    }
  };
  const text = Math.max(1, fontScale());
  // Half of Play, Previous, and where there is room shuffle and the autopilot.
  const transport = middle < tightMiddle * text ? 77 : 171;
  fit(middle / 2 - transport, songControls);
  fit(side - rightLeast * text, rightControls);
  return { middle, shown };
});

export const barShows = (name: BarControl) => computed(() => barLayout().shown.includes(name));

const showsSlider = barShows("slider");

const showsPercent = barShows("percent");

/** Room for the file's format beside the buttons. */
export const chipFits = computed(() => barLayout().middle >= 460);

// Scrolling over the volume changes it, as in the old client.
export function VolumeSlider(p: { value: number; width: number; change: (value: number) => void }) {
  return (
    <Slider
      accessibilityLabel={t("Volume")}
      style={{ width: p.width, height: 32 }}
      min={0}
      max={1}
      step={0.05}
      value={p.value}
      onChange={(e) => {
        if (typeof e.value === "number") p.change(e.value);
      }}
      trackStyle={{ height: 32, justifyContent: "center" }}
      indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
      rangeStyle={{ backgroundColor: ink.secondary, borderRadius: 2 }}
      thumbStyle={{
        boxShadow: ink.thumbShadow,
        width: 10,
        height: 10,
        backgroundColor: ink.text,
        borderRadius: 5,
      }}
      thumbClass={thumbRing()}
    />
  );
}

export function Volume() {
  return (
    <View
      style={[row, { gap: 2 }]}
      onWheel={(e) => nudgeVolume(-e.delta.y * (e.deltaMode === "lines" ? 0.05 : 0.004))}
    >
      <Circle
        id="mute"
        label={volume() ? t("Mute") : t("Unmute")}
        icon={volume() ? "volume" : "mute"}
        size={18}
        color={ink.secondary}
        press={toggleAudioMute}
      />
      {showsSlider()
        ? (
          // At full volume the thumb must not touch the button beside it.
          <View style={{ marginRight: showsPercent() ? 0 : 10 }}>
            <VolumeSlider
              value={volume()}
              width={78}
              change={(value) => volume.set(value)}
            />
          </View>
        )
        : null}
      {showsPercent()
        ? (
          <Text
            style={[type.mono, { width: 36, marginRight: 10, textAlign: "right", fontSize: 10 }]}
          >
            {Math.round(volume() * 100)}%
          </Text>
        )
        : null}
    </View>
  );
}

export const speedLabel = (rate: number) => rate + "×";

export function Toggle(
  p: { id: string; label: string; icon: SymbolName; on: boolean; press: () => void },
) {
  const tone = toneScope();
  return (
    <Circle
      id={p.id}
      label={p.label}
      icon={p.icon}
      size={18}
      selected={p.on}
      color={p.on ? tone().accent : ink.secondary}
      press={p.press}
    />
  );
}

export function PlayingFrom(p: { id: string; close?: () => void; maxWidth?: number }) {
  const tone = toneScope();
  const source = computed(() => {
    const stored = queueSource();
    if (stored) return stored;
    const item = now();
    const name = playbackSource(item);
    if (!name) return null;
    const { artist, album } = item;
    return { name, open: artist && album ? () => openAlbum(artist, album) : undefined };
  });
  const linked = computed(() => !!source()?.open);
  const shown = computed(() => !!source());
  const label = () => t("Playing from {name}", { name: source()?.name ?? "" });
  return (
    <>
      {linked()
        ? (
          <Tap
            id={p.id}
            label={label()}
            press={() => {
              const open = source()?.open;
              p.close?.();
              open?.();
            }}
            style={{
              minWidth: 0,
              maxWidth: p.maxWidth,
              minHeight: 26,
              flexShrink: 1,
              justifyContent: "center",
              ...rounding.button,
            }}
          >
            <Text style={[type.meta, { color: tone().accent, numberOfLines: 1 }]}>{label()}</Text>
          </Tap>
        )
        : shown()
        ? (
          <Text testID={p.id} style={[type.meta, { color: ink.muted, numberOfLines: 1 }]}>
            {label()}
          </Text>
        )
        : null}
    </>
  );
}

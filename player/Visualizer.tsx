import {
  Canvas,
  cleanup,
  computed,
  effect,
  gpuView,
  lifecycle,
  List,
  type PickedFile,
  Picker,
  Shader,
  shadersAvailable,
  signal,
  Storage,
  type StyleProp,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { useScenes } from "../components/ArtistArt";
import { SoftArt } from "../components/Backdrop";
import { toneScope } from "../components/ArtTone";
import { Input, Slider, TitleBar } from "nsh/base";
import { currentWindow, isAvailable, titleBar } from "nsh/desktop";
import { Power } from "heya-native";
import { capitals, later, plural, said, t } from "../i18n";
import { Audio, inBrowser } from "./audio";
import classicManifest from "../ext/heya-presets/presets";
import { songArtist, time } from "../library";
import { bindHotkeys } from "../shell/hotkeys";
import {
  advance,
  canAdvance,
  length,
  paused,
  playing,
  position,
  seek,
  togglePause,
  volume,
} from "../store";
import { PlayingCover } from "./PlayingTone";
import { Button, Circle, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon } from "../components/Icon";
import { notify } from "../components/Toast";
import {
  center,
  compact,
  curve,
  fieldText,
  fill,
  handheld,
  ink,
  inset,
  radius,
  reduceMotion,
  ring,
  rounding,
  row,
  slab,
  sunken,
  thumbRing,
  type,
} from "../theme";
import { waveform } from "../api/music";
import { toggleMute } from "../shell/menus";
import { now, VolumeSlider } from "./controls";
import { isMusic, nativeActive } from "./engine";
import { awakeControls } from "./awake";
import { Lyrics } from "./Lyrics";
import { sceneOf, scenes } from "./scenes/all";
import { Blend } from "./scenes/Blend";
import { partyMode, partyScale, PartyScreen, PartyShade } from "./PartyMode";
import { QueuePanel } from "./Queue";
import { pictureShadow, RiseIn, Swirl, VisualizerStrip } from "./VisualizerStrip";
import {
  soundBands,
  Starfield,
  visualizerFrames,
  visualizerPalette,
  VuMeters,
} from "./VisualizerModes";

// The native engine provides the spectrum and waveform. Where it does not
// play (headless tests, web, no native engine), a song drives a preview.

const BANDS = 64;
const POINTS = 256;

const STORAGE_MODE = "heya.visualizer.mode";
const STORAGE_FAVORITES = "heya.milkdrop.favorites";
const STORAGE_USER_PRESETS = "heya.milkdrop.user";
const STORAGE_CYCLE = "heya.milkdrop.cycle";
const STORAGE_PRESET = "heya.milkdrop.preset";
const STORAGE_SHUFFLE = "heya.milkdrop.shuffle";
const MAX_USER_PRESET_BYTES = 2 * 1024 * 1024;
const MAX_USER_PRESET_COUNT = 100;
const STORAGE_BACK = "heya.visualizer.artist";
const STORAGE_LYRICS = "heya.visualizer.lyrics";
const STORAGE_LIKED = "heya.visualizer.favorites";
const STORAGE_CHANGES = "heya.visualizer.changes";
/** Songs after which another visualizer comes, when they change by themselves. */
const SONGS_EACH = 3;
const BANNER_MS = 3000;
/** How long the name of a visualizer shows after the arrow keys chose it. */
const NAME_MS = 1200;
/** How long a new song says what it is. */
const SONG_MS = 5000;

const CYCLE_CHOICES = [0, 15, 30, 60] as const;
type CycleSeconds = (typeof CYCLE_CHOICES)[number];
type PresetFilter = "all" | "favorites" | "heya" | "classic" | "user";
type PresetCatalog = "heya" | "winamp" | "cream" | "user";

/** The stock presets in the native API's order. */
const STOCK_PRESET_NAMES = () => [
  t("Heya Aurora"),
  t("Amber Pulse"),
  t("Azure Tunnel"),
  t("Chromatic Prism"),
  t("Crimson Tide"),
  t("Crystal Lattice"),
  t("Cyber Grid"),
  t("Deep Nebula"),
  t("Echo Chamber"),
  t("Electric Bloom"),
  t("Emerald Vortex"),
  t("Event Horizon"),
  t("Fractal Fern"),
  t("Golden Spiral"),
  t("Hologram Rings"),
  t("Indigo Rain"),
  t("Jade Ripple"),
  t("Kaleidoscope Bloom"),
  t("Lunar Orbit"),
  t("Midnight Silk"),
  t("Neon Ribbon"),
  t("Obsidian Shard"),
  t("Plasma Horizon"),
  t("Prism Vortex"),
  t("Rose Nebula"),
  t("Solar Flare"),
  t("Starfield Drift"),
  t("Velvet Wave"),
  t("Idle"),
];

const classicPresets = new Map<string, "winamp" | "cream">();
const manifestRepositories: readonly { key: string; assets: readonly { path: string }[] }[] =
  classicManifest.repositories;
for (const repository of manifestRepositories) {
  const key = repository.key;
  if (key !== "winamp" && key !== "cream") continue;
  for (const asset of repository.assets) {
    const name = asset.path.slice(asset.path.lastIndexOf("/") + 1).replace(/\.milk$/i, "");
    classicPresets.set(name, key);
  }
}

/** A MilkDrop preset shown in the visualizer browser. */
export interface MilkdropPreset {
  id: string;
  name: string;
  origin: "bundled" | "user";
  catalog: PresetCatalog;
  bundledIndex?: number;
  source?: string;
}

interface StoredUserPresets {
  folder: string;
  presets: { id: string; name: string; source: string }[];
}

function slug(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "preset";
}

function stemName(fileName: string) {
  return fileName.replace(/\.milk$/i, "").trim() || fileName;
}

/** Whether the full-screen visualizer is open. */
export const visualizerOpen = signal(false);

/** A preview spectrum where no engine plays: smooth waves, louder in the bass. */
function preview(count: number, subject: number) {
  return Array.from({ length: count }, (_, i) => {
    const x = i / count;
    const beat = Math.max(0, Math.sin(subject * Math.PI * 2 * 1.9)) ** 6 * (1 - x) * 0.35;
    const v = 0.38 +
      0.22 * Math.sin(subject * 1.7 + i * 0.41) * Math.sin(subject * 0.83 + i * 0.13) + beat;
    return Math.max(0, Math.min(1, v * (1 - x * 0.45)));
  });
}

const zeros = (n: number) => new Array<number>(n).fill(0);

/**
 * Spectrum bands (0 to 1) and, with `points`, the newest samples, updated
 * on each display frame while music plays (every 250 ms with reduced
 * motion). The loop stops once the levels fell silent.
 */
function audioFrames(bands = BANDS, points = 0, few = false) {
  const levels = signal(zeros(bands));
  const wave = signal(zeros(Math.max(points, 2)));
  visualizerFrames(() => {
    if (nativeActive()) {
      const next = bands ? soundBands(bands) : [];
      const samples = points ? Audio.scope(points) : [];
      if (bands) levels.set(next);
      if (points) wave.set(samples);
      return !paused() || next.some((v) => v >= 0.01) || samples.some((v) => Math.abs(v) >= 0.01);
    }
    if (isMusic(playing()) && !paused()) {
      const subject = Date.now() / 1000;
      if (bands) levels.set(preview(bands, subject));
      if (points) {
        wave.set(
          Array.from(
            { length: points },
            (_, i) => 0.3 * Math.sin(i * 0.19 + subject * 9) * Math.sin(i * 0.031 + subject),
          ),
        );
      }
      return true;
    }
    if (bands) levels.set(zeros(bands));
    if (points) wave.set(zeros(points));
    return false;
  }, few);
  return { levels, wave };
}

/** Four values per `vec4f`, as the shaders' uniform arrays take them. */
function packed(values: number[], count: number) {
  const out: number[][] = [];
  for (let i = 0; i < count; i += 4) {
    out.push([values[i] ?? 0, values[i + 1] ?? 0, values[i + 2] ?? 0, values[i + 3] ?? 0]);
  }
  return out;
}

const barsShader = /* wgsl */ `
struct Uniforms {
  levels: array<vec4f, 16>,
  low: vec4f,
  mid: vec4f,
  high: vec4f,
  count: f32,
  mirror: f32,
};

fn level(i: i32) -> f32 {
  let c = clamp(i, 0, 63);
  return uniforms.levels[c / 4][c % 4];
}

fn shade(uv: vec2f) -> vec4f {
  let n = max(uniforms.count, 1.0);
  let x = uv.x * n;
  let f = fract(x);
  let h = max(level(i32(floor(x))), 0.015);
  var y = 1.0 - uv.y;
  if (uniforms.mirror > 0.5) {
    y = abs(uv.y - 0.5) * 2.0;
  }
  let bar = nsh.size.x / n;
  let gap = clamp(2.0 / max(bar, 1.0), 0.08, 0.45);
  let edge = 1.0 / max(bar, 1.0);
  let inside = smoothstep(gap * 0.5, gap * 0.5 + edge, f) * (1.0 - smoothstep(1.0 - gap * 0.5 - edge, 1.0 - gap * 0.5, f));
  let soft = 1.5 / max(nsh.size.y, 1.0);
  let lit = 1.0 - smoothstep(h - soft, h, y);
  let warm = mix(uniforms.low, uniforms.mid, clamp(y / 0.54, 0.0, 1.0));
  let color = mix(warm, uniforms.high, clamp((y - 0.54) / 0.46, 0.0, 1.0));
  return vec4f(color.rgb, color.a * inside * lit);
}
`;

const scopeShader = /* wgsl */ `
struct Uniforms {
  wave: array<vec4f, 64>,
  low: vec4f,
  high: vec4f,
};

fn sample(i: i32) -> f32 {
  let c = clamp(i, 0, 255);
  return uniforms.wave[c / 4][c % 4];
}

fn shade(uv: vec2f) -> vec4f {
  let x = uv.x * 255.0;
  let i = i32(floor(x));
  let a = sample(i);
  let b = sample(i + 1);
  let v = mix(a, b, fract(x));
  let y = 0.5 - v * 0.42;
  // Distance across the line, in points, so steep parts keep their width.
  let slope = (b - a) * 0.42 * nsh.size.y / max(nsh.size.x / 255.0, 0.001);
  let d = abs(uv.y - y) * nsh.size.y / sqrt(1.0 + slope * slope);
  let line = 1.0 - smoothstep(1.2, 2.4, d);
  let glow = (1.0 - smoothstep(0.0, 14.0, d)) * 0.28;
  let color = mix(uniforms.low, uniforms.high, clamp(abs(v) * 1.6, 0.0, 1.0));
  return vec4f(color.rgb, max(line, glow));
}
`;

/** Spectrum bars for the playing music, low to high; `mirror` draws them from the middle. */
function SpectrumBars(p: {
  bands?: number;
  mirror?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  const count = Math.min(64, Math.max(4, p.bands ?? 48));
  const { levels } = audioFrames(count, 0, p.small);
  const label = p.label ?? t("Spectrum visualizer");
  if (shadersAvailable()) {
    return (
      <Shader
        source={barsShader}
        paused
        accessible
        accessibilityLabel={label}
        uniforms={{
          levels: packed(levels(), 64),
          low: visualizerPalette().low.rgb,
          mid: visualizerPalette().mid.rgb,
          high: visualizerPalette().high.rgb,
          count,
          mirror: p.mirror ? 1 : 0,
        }}
        style={[{ pointerEvents: "none" }, p.style]}
      />
    );
  }
  return (
    <Canvas
      accessible
      accessibilityLabel={label}
      style={[{ pointerEvents: "none" }, p.style]}
      draw={(cx, size) => {
        const values = levels();
        if (!size.height) return;
        const w = size.width / count;
        const colors = visualizerPalette();
        const gradient = cx.createLinearGradient(0, 0, 0, size.height);
        gradient.addColorStop(0, colors.high.css);
        if (p.mirror) {
          gradient.addColorStop(0.23, colors.mid.css);
          gradient.addColorStop(0.5, colors.low.css);
          gradient.addColorStop(0.77, colors.mid.css);
          gradient.addColorStop(1, colors.high.css);
        } else {
          gradient.addColorStop(0.46, colors.mid.css);
          gradient.addColorStop(1, colors.low.css);
        }
        cx.fillStyle = gradient;
        for (let i = 0; i < count; i++) {
          const h = Math.max(0.015, values[i]) * (p.mirror ? size.height / 2 : size.height);
          const y = p.mirror ? size.height / 2 - h : size.height - h;
          cx.fillRect(i * w + w * 0.12, y, w * 0.76, p.mirror ? h * 2 : h);
        }
      }}
    />
  );
}

/** An oscilloscope of the newest samples. */
function Scope(p: { small?: boolean; style?: StyleProp<ViewStyle> }) {
  const { wave } = audioFrames(0, POINTS, p.small);
  if (shadersAvailable()) {
    return (
      <Shader
        source={scopeShader}
        paused
        accessible
        accessibilityLabel={t("Oscilloscope visualizer")}
        uniforms={{
          wave: packed(wave(), POINTS),
          low: visualizerPalette().low.rgb,
          high: visualizerPalette().mid.rgb,
        }}
        style={[{ pointerEvents: "none" }, p.style]}
      />
    );
  }
  return (
    <Canvas
      accessible
      accessibilityLabel={t("Oscilloscope visualizer")}
      style={[{ pointerEvents: "none" }, p.style]}
      draw={(cx, size) => {
        const values = wave();
        if (!size.height) return;
        const colors = visualizerPalette();
        const gradient = cx.createLinearGradient(0, size.height * 0.24, 0, size.height * 0.76);
        gradient.addColorStop(0, colors.mid.css);
        gradient.addColorStop(0.5, colors.low.css);
        gradient.addColorStop(1, colors.mid.css);
        cx.strokeStyle = gradient;
        cx.shadowColor = colors.low.css;
        cx.shadowBlur = 12;
        cx.lineWidth = 2;
        cx.beginPath();
        values.forEach((v, i) => {
          const x = (i / (values.length - 1)) * size.width;
          const y = size.height / 2 - v * size.height * 0.42;
          if (i) cx.lineTo(x, y);
          else cx.moveTo(x, y);
        });
        cx.stroke();
      }}
    />
  );
}

/** The waveform of the file the engine plays for the current item; empty while it loads or where none plays. */
function useWaveform() {
  const loaded = signal<{ id: string; levels: number[] }>({ id: "", levels: [] });
  // A phone shows the wave of a song that waits, and of one that the browser plays.
  const item = computed(() => nativeActive() ? playing()?.id : handheld() ? now().id : undefined);
  effect(() => {
    const id = item();
    if (!id) return;
    let live = true;
    const track = untracked(() => playing() ?? now()).serverAudio;
    if (!track) return;
    waveform(track.id, () => live).then(
      (levels) => {
        if (live) loaded.set({ id, levels });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  });
  return computed(() => (loaded().id === item() ? loaded().levels : []));
}

/**
 * The playback timeline as the playing file's waveform: the heard part in
 * the accent color. It seeks like the plain timeline (pointer and keyboard)
 * and shows a plain track until the waveform is ready.
 */
export function WaveformSeek(p: {
  style?: StyleProp<ViewStyle>;
  height?: number;
  /** The times stand below the wave, which then takes the whole width. */
  below?: boolean;
}) {
  const tone = toneScope();
  const height = p.height ?? 40;
  const peaks = useWaveform();
  const fraction = () => (length() > 0 ? Math.min(1, position() / length()) : 0);
  return (
    <View
      style={[
        row,
        { gap: 9, flexGrow: 1, flexShrink: 1, minWidth: 0, height: height + 2 },
        p.below && { height: height + 20, alignItems: "flex-start" },
        p.style,
      ]}
    >
      <Text style={[type.time, p.below && { position: "absolute", left: 0, bottom: 0 }]}>
        {time(position())}
      </Text>
      <View style={{ flex: 1, height }}>
        <Canvas
          style={[fill, { pointerEvents: "none" }]}
          draw={(cx, size) => {
            const values = peaks();
            const accent = tone().accent;
            const played = fraction() * size.width;
            if (!values.length) {
              const y = size.height / 2 - 2;
              cx.fillStyle = ink.track;
              cx.fillRect(0, y, size.width, 4);
              cx.fillStyle = accent;
              cx.fillRect(0, y, played, 4);
              return;
            }
            const bars = Math.max(8, Math.min(values.length, Math.floor(size.width / 5)));
            const w = size.width / bars;
            for (let i = 0; i < bars; i++) {
              const v = values[Math.min(values.length - 1, Math.floor((i / bars) * values.length))];
              const h = Math.max(2, v * size.height * 0.92);
              cx.fillStyle = i * w < played ? accent : ink.track;
              cx.fillRect(i * w + w * 0.18, (size.height - h) / 2, w * 0.64, h);
            }
          }}
        />
        <Slider
          accessibilityLabel={t("Playback position")}
          testID="waveform-timeline"
          style={{ flex: 1, height }}
          min={0}
          max={Math.max(1, length())}
          value={Math.min(position(), Math.max(1, length()))}
          step={1}
          onChange={(e) => {
            if (typeof e.value === "number") seek(e.value);
          }}
          trackStyle={{ height, justifyContent: "center" }}
          indicatorStyle={{ height, backgroundColor: ink.clear }}
          rangeStyle={{ backgroundColor: ink.clear }}
          thumbStyle={{
            boxShadow: ink.thumbShadow,
            width: 3,
            height: height * 0.8,
            backgroundColor: ink.text,
            borderRadius: 2,
          }}
          thumbClass={thumbRing()}
        />
      </View>
      <Text style={[type.time, p.below && { position: "absolute", right: 0, bottom: 0 }]}>
        {time(length())}
      </Text>
    </View>
  );
}

/**
 * MilkDrop presets drawn natively: the lactea crate's MilkDrop 2 pipeline
 * on wgpu (ext/heya-native/src/audio/milkdrop.rs), fed by the engine's PCM.
 */
export const MilkDrop = gpuView<{
  preset: number;
  presetName?: string;
  presetSource?: string;
  blendSeconds?: number;
  paused?: boolean;
}>("heya-native/milkdrop", {
  props: ["preset", "presetName", "presetSource", "blendSeconds", "paused"],
});

let cachedPresetNames: string[] | undefined;
/** The bundled MilkDrop preset names from native, or the fallback catalog in web/headless preview. */
export const milkdropPresets = (): string[] => {
  if (cachedPresetNames !== undefined) return cachedPresetNames;
  let names: string[] = [];
  try {
    names = Audio.available() ? Audio.milkdropPresets() : [];
  } catch {
    names = [];
  }
  if (!names.length) names = [...STOCK_PRESET_NAMES(), ...classicPresets.keys()];
  cachedPresetNames = names;
  return names;
};

const allModes = () => ([
  ...scenes.map((scene) => ({ id: scene.id, label: scene.label() })),
  { id: "bars", label: t("Spectrum") },
  { id: "scope", label: t("Oscilloscope") },
  { id: "vu", label: "VU" },
  { id: "starfield", label: t("Starfield") },
  { id: "mirror", label: t("Mirror") },
  { id: "milkdrop", label: t("MilkDrop") },
] as const);
type Mode = (ReturnType<typeof allModes>)[number]["id"];
const mode = signal<Mode>("bars");

function StarfieldSlider(p: {
  label: "Reactivity" | "Speed";
  value: number;
  change: (value: number) => void;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={type.label}>{said(p.label)}</Text>
      <Slider
        testID={"starfield-" + p.label.toLowerCase()}
        accessibilityLabel={said(p.label)}
        min={0}
        max={100}
        step={1}
        value={p.value}
        onChange={(e) => {
          if (typeof e.value === "number") p.change(e.value);
        }}
        style={{ height: 32 }}
        trackStyle={{ height: 32, justifyContent: "center" }}
        indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
        rangeStyle={{ backgroundColor: ink.accent, borderRadius: 2 }}
        thumbStyle={{
          boxShadow: ink.thumbShadow,
          width: 14,
          height: 14,
          borderRadius: 7,
          borderCurve: curve(),
          backgroundColor: ink.text,
        }}
        thumbClass={thumbRing()}
      />
    </View>
  );
}

/** Opens the full-screen visualizer; for the now playing view. */
export function VisualizerButton(p: { open?: () => void } = {}) {
  return (
    <Button
      small
      id="open-visualizer"
      icon="headphones"
      label={t("Visualizer")}
      selected={visualizerOpen()}
      press={p.open ?? (() => visualizerOpen.set(true))}
    />
  );
}

function parseFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseUserPresets(raw: string | null): StoredUserPresets {
  if (!raw) return { folder: "", presets: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<StoredUserPresets>;
    const folder = typeof parsed.folder === "string" ? parsed.folder : "";
    const list = Array.isArray(parsed.presets)
      ? parsed.presets.filter(
        (item): item is { id: string; name: string; source: string } =>
          !!item &&
          typeof item.id === "string" &&
          typeof item.name === "string" &&
          typeof item.source === "string",
      )
      : [];
    return { folder, presets: list };
  } catch {
    return { folder: "", presets: [] };
  }
}

function parseCycle(raw: string | null): CycleSeconds {
  const n = Number(raw);
  return CYCLE_CHOICES.includes(n as CycleSeconds) ? (n as CycleSeconds) : 0;
}

/** Reads `.milk` files from a picker result into deduplicated user presets. */
async function readPickedPresets(
  entries: PickedFile[],
  fallbackFolder: string,
): Promise<StoredUserPresets> {
  const milk = entries.filter(
    (entry) =>
      entry.name.toLowerCase().endsWith(".milk") && entry.status === "read" && entry.file != null,
  );
  if (!milk.length) return { folder: fallbackFolder, presets: [] };
  const firstRel = milk[0].relativePath || "";
  const folder = firstRel.includes("/") ? firstRel.split("/")[0] : fallbackFolder;
  const seen = new Set<string>();
  const presets: { id: string; name: string; source: string }[] = [];
  for (const entry of milk) {
    const source = await entry.file!.text();
    const name = stemName(entry.name);
    const base = "user-" + slug(entry.relativePath || entry.name);
    let id = base;
    let n = 2;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    presets.push({ id, name, source });
  }
  presets.sort((a, b) => a.name.localeCompare(b.name));
  return { folder, presets };
}

/**
 * The full-screen visualizer over the page: the playing track, its
 * selected visualization, and the waveform timeline.
 * Escape closes the preset browser first, then the visualizer.
 */
export function VisualizerView(props: { close?: () => void } = {}) {
  const close = () => props.close ? props.close() : visualizerOpen.set(false);
  const p = () => playing();
  const win = isAvailable ? currentWindow() : null;
  const visible = computed(
    () =>
      lifecycle() !== "background" && !win?.state()?.minimized && win?.state()?.visible !== false,
  );

  const reactivity = signal(50);
  const starSpeed = signal(40);

  // Per-device MilkDrop state persisted via Storage.
  const favorites = signal<string[]>([]);
  const userFolder = signal("");
  const userPresets = signal<MilkdropPreset[]>([]);
  const cycleSeconds = signal<CycleSeconds>(0);
  const shuffle = signal(false);
  const selectedId = signal("");
  // The presets shown before the current one, newest last, so Previous retraces a shuffle.
  const history: string[] = [];

  const browserOpen = signal(false);
  const searchQuery = signal("");
  const filter = signal<PresetFilter>("all");
  const banner = signal<string | null>(null);
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  let browserToggleNode: ViewRef | undefined;

  let dirtyMode = false;
  let dirtyFavs = false;
  let dirtyUser = false;
  let dirtyCycle = false;
  let dirtyShuffle = false;
  let dirtyPreset = false;

  const names = milkdropPresets();
  const classicNames = [...classicPresets.keys()];
  const classicStart = STOCK_PRESET_NAMES().length;
  const hasClassics = classicNames.every((name, index) => names[classicStart + index] === name);
  const ids = new Map<string, number>();
  const bundledList: MilkdropPreset[] = names.map((name, index) => {
    const classic = hasClassics && classicNames[index - classicStart] === name
      ? classicPresets.get(name)
      : undefined;
    const catalog = STOCK_PRESET_NAMES()[index] === name ? "heya" : classic ?? "user";
    const baseId = classic ? "classic-" + classic + "-" + slug(name) : "bundled-" + slug(name);
    const count = (ids.get(baseId) ?? 0) + 1;
    ids.set(baseId, count);
    return {
      id: count === 1 ? baseId : `${baseId}-${count}`,
      name,
      origin: "bundled",
      catalog,
      bundledIndex: index,
    };
  });

  const allPresets = computed<MilkdropPreset[]>(() => [...bundledList, ...userPresets()]);
  // The visualizers this person likes best, which come first in the strip.
  const liked = signal<string[]>([]);
  const modes = computed(() => {
    const all = allModes().filter((m) =>
      sceneOf(m.id)
        ? shadersAvailable()
        : m.id !== "milkdrop" || (!inBrowser && allPresets().length > 0)
    );
    const first = all.filter((m) => liked().includes(m.id));
    return [...first, ...all.filter((m) => !first.includes(m))];
  });
  const shown = computed<Mode>(() => modes().some((m) => m.id === mode()) ? mode() : "bars");

  const active = computed<MilkdropPreset>(() => {
    const list = allPresets();
    const id = selectedId();
    return list.find((item) => item.id === id) ?? list[0];
  });

  const activeIndex = computed(() => {
    const list = allPresets();
    const id = active()?.id;
    const at = list.findIndex((item) => item.id === id);
    return at >= 0 ? at : 0;
  });

  const isFavorite = (id: string) => favorites().includes(id);

  const filteredPresets = computed(() => {
    const q = searchQuery().trim().toLowerCase();
    const f = filter();
    const favs = new Set(favorites());
    return allPresets().filter((item) => {
      if (f === "favorites" && !favs.has(item.id)) return false;
      if (f === "heya" && item.catalog !== "heya") return false;
      if (f === "classic" && item.catalog !== "winamp" && item.catalog !== "cream") return false;
      if (f === "user" && item.catalog !== "user") return false;
      return !q || item.name.toLowerCase().includes(q);
    });
  });

  const clearBannerTimer = () => {
    if (bannerTimer !== undefined) {
      clearTimeout(bannerTimer);
      bannerTimer = undefined;
    }
  };

  const showBanner = (name: string, ms = BANNER_MS) => {
    clearBannerTimer();
    banner.set(name);
    bannerTimer = setTimeout(() => {
      banner.set(null);
      bannerTimer = undefined;
    }, ms);
  };

  const selectPreset = (item: MilkdropPreset, announce = true, remember = true) => {
    const current = untracked(active)?.id;
    if (remember && current && current !== item.id) {
      history.push(current);
      if (history.length > 200) history.shift();
    }
    dirtyPreset = true;
    selectedId.set(item.id);
    void Storage.setItem(STORAGE_PRESET, item.id).catch(() => {});
    if (announce) showBanner(item.name);
  };

  /** Any preset but the current one, skipping those shown recently (up to half the set). */
  const randomPreset = () => {
    const list = allPresets();
    const current = untracked(active)?.id;
    const recent = new Set(history.slice(-Math.floor(list.length / 2)));
    const fresh = list.filter((item) => item.id !== current && !recent.has(item.id));
    const pool = fresh.length ? fresh : list.filter((item) => item.id !== current);
    return pool[Math.floor(Math.random() * pool.length)];
  };

  const stepPreset = (delta: number) => {
    const list = allPresets();
    if (list.length < 2) return;
    if (untracked(shuffle)) {
      if (delta > 0) return selectPreset(randomPreset());
      const back = history.pop();
      const item = back ? list.find((preset) => preset.id === back) : undefined;
      if (item) return selectPreset(item, true, false);
    }
    const next = list[(activeIndex() + delta + list.length) % list.length];
    selectPreset(next, true);
  };

  const toggleShuffle = () => {
    dirtyShuffle = true;
    const on = !shuffle();
    shuffle.set(on);
    void Storage.setItem(STORAGE_SHUFFLE, on ? "1" : "0").catch(() => {});
    // Turning it on deals a random preset straight away.
    if (on && allPresets().length > 1) selectPreset(randomPreset());
  };

  const toggleFavorite = (id: string) => {
    dirtyFavs = true;
    const next = favorites().includes(id)
      ? favorites().filter((item) => item !== id)
      : [...favorites(), id];
    favorites.set(next);
    void Storage.setItem(STORAGE_FAVORITES, JSON.stringify(next)).catch(() => {});
  };

  const setCycle = (seconds: CycleSeconds) => {
    dirtyCycle = true;
    cycleSeconds.set(seconds);
    void Storage.setItem(STORAGE_CYCLE, String(seconds)).catch(() => {});
  };

  const persistUserPresets = (data: StoredUserPresets) => {
    dirtyUser = true;
    userFolder.set(data.folder);
    userPresets.set(
      data.presets.map((entry) => ({
        id: entry.id,
        name: entry.name,
        origin: "user",
        catalog: "user",
        source: entry.source,
      })),
    );
    if (data.presets.length) {
      searchQuery.set("");
      filter.set("user");
    } else if (filter() === "user") {
      filter.set("all");
    }
    if (
      !data.presets.some((entry) => entry.id === selectedId()) && selectedId().startsWith("user-")
    ) {
      const first = bundledList[0];
      if (first) selectPreset(first, false);
    }
    void Storage.setItem(STORAGE_USER_PRESETS, JSON.stringify(data)).catch(() => {
      notify(t("Could not save custom presets on this device."), { tone: "poor" });
    });
  };

  const importFiles = async () => {
    try {
      const picked = await Picker.pickFiles({
        multiple: true,
        limit: MAX_USER_PRESET_COUNT,
        maxSize: MAX_USER_PRESET_BYTES,
        filters: [{ name: t("MilkDrop presets"), extensions: ["milk"] }],
      });
      if (!picked.length) return;
      const result = await readPickedPresets(picked, t("Selected files"));
      if (!result.presets.length) {
        notify(t("No .milk presets found in that selection."), { tone: "fair" });
        return;
      }
      persistUserPresets(result);
      notify(
        plural(result.presets.length, "Added {n} custom preset.", "Added {n} custom presets."),
        {
          tone: "good",
        },
      );
    } catch {
      notify(t("Could not read those preset files."), { tone: "poor" });
    }
  };

  const addFolder = async () => {
    try {
      const picked = await Picker.pickFolder({
        limit: MAX_USER_PRESET_COUNT,
        maxSize: MAX_USER_PRESET_BYTES,
      });
      if (!picked.length) return;
      const result = await readPickedPresets(picked, t("Custom folder"));
      if (!result.presets.length) {
        notify(t("No .milk presets found in that folder."), { tone: "fair" });
        return;
      }
      persistUserPresets(result);
      notify(
        plural(
          result.presets.length,
          "Loaded {n} preset from {folder}.",
          "Loaded {n} presets from {folder}.",
          { folder: result.folder },
        ),
        {
          tone: "good",
        },
      );
    } catch (error) {
      if (error instanceof RangeError) {
        notify(t("Folder has more than 100 files. Pick preset files instead."), {
          tone: "fair",
          action: { label: t("Pick files"), run: () => void importFiles() },
        });
        return;
      }
      notify(t("Could not open that folder."), { tone: "poor" });
    }
  };

  const clearFolder = () => {
    persistUserPresets({ folder: "", presets: [] });
    void Storage.removeItem(STORAGE_USER_PRESETS).catch(() => {});
  };

  const closeBrowser = () => {
    if (!browserOpen()) return;
    browserOpen.set(false);
    queueMicrotask(() => browserToggleNode?.focus());
  };

  const toggleBrowser = () => {
    if (browserOpen()) closeBrowser();
    else browserOpen.set(true);
  };

  const selectMode = (next: Mode, keep = true) => {
    dirtyMode = true;
    songs = 0;
    mode.set(next);
    if (next !== "milkdrop") browserOpen.set(false);
    if (keep) void Storage.setItem(STORAGE_MODE, next).catch(() => {});
  };
  const stepMode = (by: number) => {
    const list = modes();
    const at = list.findIndex((x) => x.id === shown());
    const next = list[(at + by + list.length) % list.length];
    selectMode(next.id);
    showBanner(next.label, NAME_MS);
  };

  let dirtyLiked = false;
  const toggleLiked = (id: Mode) => {
    dirtyLiked = true;
    liked.update((ids) => ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]);
    void Storage.setItem(STORAGE_LIKED, JSON.stringify(liked())).catch(() => {});
  };
  // Another visualizer after some songs: one of the favorites when there are at least two.
  const changes = signal(false);
  let dirtyChanges = false;
  let songs = 0;
  const another = () => {
    const likes = modes().filter((m) => liked().includes(m.id));
    const others = (likes.length > 1 ? likes : modes()).filter((m) => m.id !== shown());
    const next = others[Math.floor(Math.random() * others.length)];
    if (!next) return;
    // At a party the picture changes by itself and says nothing about it.
    const quiet = partyMode();
    selectMode(next.id, !quiet);
    if (!quiet) showBanner(next.label, NAME_MS);
    else if (next.id === "milkdrop" && allPresets().length > 1) selectPreset(randomPreset(), false);
  };
  const toggleChanges = () => {
    dirtyChanges = true;
    songs = 0;
    changes.update((on) => !on);
    void Storage.setItem(STORAGE_CHANGES, changes() ? "1" : "0").catch(() => {});
  };

  const stripOpen = signal(false);
  const queueShown = signal(false);
  const ownLyrics = signal(false);
  /** At a party the words are on until somebody hides them. */
  const partyLyrics = signal(true);
  const lyricsOn = () => partyMode() ? partyLyrics() : ownLyrics();
  const hasLyrics = computed(() => now().serverAudio?.has_lyrics === true);
  /** The artist's backgrounds behind a visualizer that has no picture of its own. */
  const backOn = signal(false);
  let dirtyBack = false;
  const canHaveBack = computed(() =>
    ["bars", "mirror", "scope", "vu"].includes(shown()) && !!now().artist?.backdrop
  );
  const showsBack = () => canHaveBack() && (backOn() || partyMode());
  const scene = useScenes(
    () => showsBack() ? now().artist?.id : undefined,
    () => showsBack() ? now().artist?.backdrop : undefined,
    () => showsBack() && visible() && !paused(),
  );
  const toggleBack = () => {
    dirtyBack = true;
    backOn.update((on) => !on);
    void Storage.setItem(STORAGE_BACK, backOn() ? "1" : "0").catch(() => {});
  };
  let dirtyLyrics = false;
  const toggleLyrics = () => {
    if (partyMode()) return partyLyrics.update((on) => !on);
    dirtyLyrics = true;
    ownLyrics.update((on) => !on);
    void Storage.setItem(STORAGE_LYRICS, lyricsOn() ? "1" : "0").catch(() => {});
  };

  // Hydrate per-device settings without overwriting choices made during this mount.
  let mounted = true;
  void Promise.all([
    Storage.getItem(STORAGE_FAVORITES).catch(() => null),
    Storage.getItem(STORAGE_USER_PRESETS).catch(() => null),
    Storage.getItem(STORAGE_CYCLE).catch(() => null),
    Storage.getItem(STORAGE_PRESET).catch(() => null),
    Storage.getItem(STORAGE_MODE).catch(() => null),
    Storage.getItem(STORAGE_SHUFFLE).catch(() => null),
    Storage.getItem(STORAGE_LYRICS).catch(() => null),
    Storage.getItem(STORAGE_LIKED).catch(() => null),
    Storage.getItem(STORAGE_CHANGES).catch(() => null),
    Storage.getItem(STORAGE_BACK).catch(() => null),
  ]).then(
    (
      [
        favRaw,
        userRaw,
        cycleRaw,
        presetRaw,
        modeRaw,
        shuffleRaw,
        lyricsRaw,
        likedRaw,
        changesRaw,
        backRaw,
      ],
    ) => {
      if (!mounted) return;
      if (!dirtyLiked && likedRaw) liked.set(parseFavorites(likedRaw));
      if (!dirtyChanges) changes.set(changesRaw === "1");
      if (!dirtyBack) backOn.set(backRaw === "1");
      if (!dirtyLyrics) ownLyrics.set(lyricsRaw === "1");
      const savedMode = allModes().find((item) => item.id === modeRaw);
      if (!dirtyMode && savedMode && !partyMode()) mode.set(savedMode.id);
      if (!dirtyFavs && favRaw) favorites.set(parseFavorites(favRaw));
      if (!dirtyUser && userRaw) {
        const saved = parseUserPresets(userRaw);
        userFolder.set(saved.folder);
        userPresets.set(
          saved.presets.map((entry) => ({
            id: entry.id,
            name: entry.name,
            origin: "user",
            catalog: "user",
            source: entry.source,
          })),
        );
      }
      if (!dirtyCycle && cycleRaw !== null) cycleSeconds.set(parseCycle(cycleRaw));
      if (!dirtyShuffle && shuffleRaw !== null) shuffle.set(shuffleRaw === "1");
      // A shuffle starts each visit somewhere new.
      if (!dirtyPreset && shuffle() && allPresets().length > 1) selectedId.set(randomPreset().id);
      else if (!dirtyPreset && presetRaw) selectedId.set(presetRaw);
    },
  );

  // Escape order: register visualizer first, preset browser second so browser closes first.
  onEscape(close);
  onEscape(() => stripOpen.set(false), { when: () => stripOpen() });
  onEscape(() => queueShown.set(false), { when: () => queueShown() });
  onEscape(closeBrowser, { when: () => browserOpen() });

  // Auto-cycle presets while MilkDrop is visible and playing.
  effect(() => {
    const seconds = cycleSeconds();
    const activeMode = shown();
    const isPaused = paused();
    const isVisible = visible();
    const count = allPresets().length;
    if (activeMode !== "milkdrop" || seconds <= 0 || isPaused || !isVisible || count < 2) return;
    const timer = setInterval(() => stepPreset(1), seconds * 1000);
    return () => clearInterval(timer);
  });

  // Closing the now playing view closes this too; it opens fresh next time.
  cleanup(() => {
    mounted = false;
    clearBannerTimer();
    visualizerOpen.set(false);
    partyMode.set(false);
  });

  // A party starts with a picture of its own, and the screen stays on for as long as it lasts.
  effect(() => {
    if (!partyMode()) return;
    queueMicrotask(another);
    if (inBrowser) return;
    Power.keepScreenOn?.(true);
    return () => Power.keepScreenOn?.(false);
  });

  bindHotkeys(
    () => ({
      visualizerChoose: () => stripOpen.update((open) => !open),
      visualizerLyrics: () => {
        if (hasLyrics()) toggleLyrics();
      },
      visualizerParty: () => partyMode.update((on) => !on),
      visualizerQueue: () => queueShown.update((open) => !open),
      visualizerPrevious: () => stepMode(-1),
      visualizerNext: () => stepMode(1),
      presetPrevious: () => {
        if (shown() === "milkdrop") stepPreset(-1);
      },
      presetNext: () => {
        if (shown() === "milkdrop") stepPreset(1);
      },
      presetFavorite: () => {
        if (shown() === "milkdrop" && active()) toggleFavorite(active().id);
      },
      presetRandom: () => {
        if (shown() === "milkdrop" && allPresets().length > 1) selectPreset(randomPreset());
      },
    }),
    { when: "notEditing" },
  );

  // Everything but the picture goes after a moment without a move, the pointer too.
  const { shown: awake, wake, group, fade } = awakeControls({
    after: () => stripOpen() ? 10_000 : 2500,
    held: () => browserOpen() || queueShown(),
    asleep: () => {
      if (!untracked(browserOpen)) stripOpen.set(false);
    },
  });
  // What a press changes counts as a move: a finger moves nothing else.
  effect(() => {
    stripOpen();
    shown();
    cycleSeconds();
    shuffle();
    selectedId();
    untracked(wake);
  });
  // A new song says what it is, also when the controls are gone.
  const newSong = signal(false);
  const songId = computed(() => p()?.id);
  let known = untracked(songId);
  effect(() => {
    const id = songId();
    if (id === known) return;
    known = id;
    newSong.set(true);
    untracked(() => {
      if (partyMode() || changes() && ++songs >= SONGS_EACH) another();
    });
    const timer = setTimeout(() => newSong.set(false), SONG_MS);
    return () => clearTimeout(timer);
  });
  // Full screen hides the window's frame too. Leaving the visualizer undoes it.
  const full = () => win?.state()?.mode === "fullScreen";
  let enteredFull = false;
  const toggleFull = () => {
    if (!win) return;
    enteredFull = !full();
    win.setMode(full() ? "normal" : "fullScreen");
  };
  cleanup(() => {
    if (enteredFull && win?.state()?.mode === "fullScreen") win.setMode("normal");
  });

  const transport = () => (
    <View style={[row, { gap: 4, flexShrink: 0 }]}>
      <Circle
        id="visualizer-previous"
        label={t("Previous")}
        icon="prev"
        size={18}
        disabled={!canAdvance(-1)}
        press={() => advance(-1)}
      />
      <Circle
        id="visualizer-play-pause"
        label={paused() ? t("Play") : t("Pause")}
        icon={paused() ? "play" : "pause"}
        size={26}
        press={togglePause}
      />
      <Circle
        id="visualizer-next"
        label={t("Next")}
        icon="next"
        size={18}
        disabled={!canAdvance(1)}
        press={() => advance(1)}
      />
    </View>
  );

  const milkdropControls = () => (
    <View style={[row, { gap: 4 }]}>
      <Circle
        id="prev-preset"
        label={t("Previous preset")}
        icon="prev"
        size={18}
        press={() => stepPreset(-1)}
      />
      <Tap
        depth="raised"
        id="preset-browser-toggle"
        label={t("Presets")}
        selected={browserOpen()}
        press={toggleBrowser}
        node={(n) => {
          browserToggleNode = n;
        }}
        hover={{ backgroundColor: ink.raised }}
        style={[
          row,
          center,
          {
            paddingHorizontal: 14,
            gap: 9,
            minHeight: 39,
            ...rounding.button,
            backgroundColor: browserOpen() ? ink.selected : ink.glass,
          },
        ]}
      >
        <Icon name="grid" size={16} color={browserOpen() ? ink.accent : ink.text} />
        <Text style={[type.label, { fontSize: 13, color: browserOpen() ? ink.accent : ink.text }]}>
          {t("Presets")}
        </Text>
        <Text
          style={[type.mono, { fontSize: 10.5, letterSpacing: 1, color: ink.muted, opacity: 0.8 }]}
        >
          {String(allPresets().length)}
        </Text>
      </Tap>
      <Circle
        id="next-preset"
        label={t("Next preset")}
        icon="next"
        size={18}
        press={() => stepPreset(1)}
      />
      <Circle
        id="favorite-preset"
        label={active() && isFavorite(active().id)
          ? t("Remove preset from favorites")
          : t("Favorite preset")}
        icon={active() && isFavorite(active().id) ? "heartFilled" : "heart"}
        size={18}
        selected={!!active() && isFavorite(active().id)}
        press={() => active() && toggleFavorite(active().id)}
      />
      <Circle
        id="shuffle-presets"
        label={shuffle() ? t("Stop shuffling presets") : t("Shuffle presets")}
        icon="shuffle"
        size={18}
        selected={shuffle()}
        press={toggleShuffle}
      />
      {/* Steps auto-cycle through off, 15, 30 and 60 seconds. */}
      <Tap
        depth="raised"
        id="cycle-step"
        label={cycleSeconds() === 0
          ? t("Auto-cycle off")
          : t("Auto-cycle every {cycleSeconds} seconds", { cycleSeconds: cycleSeconds() })}
        selected={cycleSeconds() > 0}
        press={() =>
          setCycle(
            CYCLE_CHOICES[(CYCLE_CHOICES.indexOf(cycleSeconds()) + 1) % CYCLE_CHOICES.length],
          )}
        hover={{ backgroundColor: ink.raised }}
        style={[
          row,
          center,
          {
            paddingHorizontal: 12,
            gap: 7,
            minHeight: 39,
            ...rounding.button,
            backgroundColor: cycleSeconds() > 0 ? ink.selected : ink.glass,
          },
        ]}
      >
        <Icon name="repeat" size={16} color={cycleSeconds() > 0 ? ink.accent : ink.text} />
        <Text
          style={[type.mono, { fontSize: 11, color: cycleSeconds() > 0 ? ink.accent : ink.muted }]}
        >
          {cycleSeconds() === 0 ? capitals(t("Off")) : `${cycleSeconds()}S`}
        </Text>
      </Tap>
    </View>
  );

  const browserPanel = () => (
    <View
      testID="preset-browser"
      accessibilityLabel={t("Preset browser")}
      style={{
        width: compact() ? undefined : 380,
        flex: 1,
        minHeight: 0,
        marginHorizontal: 12,
        backgroundColor: ink.glass,
        ...slab(),
        borderWidth: 1,
        borderColor: ink.rule,
        ...rounding.card,
        overflow: "hidden",
      }}
    >
      <View
        style={[
          row,
          {
            gap: 8,
            paddingLeft: 16,
            paddingRight: 8,
            paddingVertical: 10,
            borderBottomWidth: 1,
            borderColor: ink.rule,
          },
        ]}
      >
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Presets"))}</Text>
        <Text style={[type.mono, { color: ink.muted, flex: 1 }]}>
          {capitals(t("{shown} of {all}", {
            shown: filteredPresets().length,
            all: allPresets().length,
          }))}
        </Text>
        <Circle
          id="close-preset-browser"
          label={t("Close preset browser")}
          icon="close"
          size={18}
          press={closeBrowser}
        />
      </View>

      <View
        style={{
          paddingHorizontal: 14,
          paddingTop: 12,
          paddingBottom: 10,
          gap: 10,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <View
          style={[
            row,
            {
              gap: 8,
              paddingHorizontal: 12,
              minHeight: 42,
              ...rounding.button,
              backgroundColor: ink.raised,
              ...sunken(),
            },
          ]}
          focusWithinStyle={ring()}
        >
          <Icon name="search" size={16} color={ink.muted} />
          <Input
            testID="preset-search"
            accessibilityLabel={t("Search presets")}
            value={searchQuery()}
            onChange={(e) => searchQuery.set(e.value)}
            placeholder={t("Search presets…")}
            style={{
              flex: 1,
              height: 38,
              fontSize: fieldText(14),
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {searchQuery()
            ? (
              <Circle
                id="clear-preset-search"
                label={t("Clear preset search")}
                icon="close"
                size={15}
                press={() => searchQuery.set("")}
              />
            )
            : null}
        </View>

        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Button
            small
            id="preset-filter-all"
            label={t("All")}
            selected={filter() === "all"}
            press={() => filter.set("all")}
          />
          <Button
            small
            id="preset-filter-favorites"
            label={t("Favorites")}
            detail={favorites().length ? String(favorites().length) : undefined}
            selected={filter() === "favorites"}
            press={() => filter.set("favorites")}
          />
          <Button
            small
            id="preset-filter-heya"
            label="Heya"
            selected={filter() === "heya"}
            press={() => filter.set("heya")}
          />
          <Button
            small
            id="preset-filter-classic"
            label={t("Classic")}
            selected={filter() === "classic"}
            press={() => filter.set("classic")}
          />
          <Button
            small
            id="preset-filter-user"
            label={t("My folder")}
            selected={filter() === "user"}
            press={() => filter.set("user")}
          />
        </View>

        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Text style={[type.mono, { color: ink.muted, marginRight: 2 }]}>
            {capitals(t("Auto-cycle"))}
          </Text>
          <Each of={[...CYCLE_CHOICES]} key={(s) => String(s)}>
            {(s) => (
              <Tap
                depth="raised"
                id={"cycle-" + s()}
                label={s() === 0
                  ? t("Auto-cycle off")
                  : t("Auto-cycle every {value} seconds", { value: s() })}
                selected={cycleSeconds() === s()}
                press={() => setCycle(s())}
                style={[
                  center,
                  {
                    paddingHorizontal: 10,
                    minHeight: 32,
                    ...rounding.button,
                    backgroundColor: cycleSeconds() === s() ? ink.selected : ink.glass,
                  },
                ]}
              >
                <Text
                  style={[
                    type.mono,
                    { color: cycleSeconds() === s() ? ink.accent : ink.secondary },
                  ]}
                >
                  {s() === 0 ? capitals(t("Off")) : `${s()}S`}
                </Text>
              </Tap>
            )}
          </Each>
        </View>

        <View style={[row, { gap: 8 }]}>
          <Button
            small
            id="milkdrop-add-folder"
            icon="folder"
            label={userFolder() ? t("Change folder") : t("Add folder")}
            press={() => void addFolder()}
          />
          {userFolder()
            ? (
              <>
                <Text style={[type.meta, { flex: 1, numberOfLines: 1 }]}>
                  {`${userFolder()} · ${userPresets().length}`}
                </Text>
                <Circle
                  id="milkdrop-clear-folder"
                  label={t("Remove custom folder")}
                  icon="close"
                  size={15}
                  press={clearFolder}
                />
              </>
            )
            : (
              <Text style={[type.meta, { flex: 1, numberOfLines: 1 }]}>
                {t("Kept on this device")}
              </Text>
            )}
        </View>
      </View>

      {filteredPresets().length
        ? (
          <List
            testID="preset-list"
            each={filteredPresets()}
            keyExtractor={(item) => item.id}
            estimatedItemSize={44}
            style={{ flex: 1, minHeight: 0 }}
          >
            {(item) => {
              const selected = () => active()?.id === item().id;
              const fav = () => isFavorite(item().id);
              const label = () =>
                ({
                  heya: "",
                  winamp: t("Winamp"),
                  cream: t("Cream of the Crop"),
                  user: t("Custom"),
                })[item().catalog];
              return (
                <View style={[row, { height: 44, gap: 4, paddingHorizontal: 8 }]}>
                  <Tap
                    id={"preset-item-" + item().id}
                    label={label()
                      ? t("{name}, {label} preset", { name: item().name, label: label() })
                      : item().name}
                    selected={selected()}
                    press={() => selectPreset(item(), true)}
                    style={[
                      row,
                      {
                        flex: 1,
                        minWidth: 0,
                        minHeight: 40,
                        paddingHorizontal: 10,
                        gap: 8,
                        ...rounding.button,
                        backgroundColor: selected() ? ink.selected : ink.clear,
                      },
                    ]}
                  >
                    <View style={{ width: 16, alignItems: "center" }}>
                      {selected() ? <Icon name="check" size={14} color={ink.accent} /> : null}
                    </View>
                    <Text
                      style={[
                        type.label,
                        {
                          flex: 1,
                          fontSize: 13.5,
                          color: selected() ? ink.accent : ink.text,
                          numberOfLines: 1,
                        },
                      ]}
                    >
                      {item().name}
                    </Text>
                    {label()
                      ? (
                        <Text style={[type.mono, { fontSize: 10, color: ink.muted }]}>
                          {label()}
                        </Text>
                      )
                      : null}
                  </Tap>
                  <Circle
                    id={"preset-fav-" + item().id}
                    label={fav()
                      ? t("Remove {name} from favorites", { name: item().name })
                      : t("Favorite {name}", { name: item().name })}
                    icon={fav() ? "heartFilled" : "heart"}
                    size={16}
                    selected={fav()}
                    press={() => toggleFavorite(item().id)}
                  />
                </View>
              );
            }}
          </List>
        )
        : (
          <View style={[center, { paddingVertical: 40, paddingHorizontal: 20, gap: 12 }]}>
            <Text style={[type.label, { textAlign: "center" }]}>{t("No matching presets")}</Text>
            <Text style={[type.meta, { textAlign: "center" }]}>
              {filter() === "favorites" && !searchQuery().trim()
                ? t("Favorite presets with the heart icon or press F.")
                : t("Try another search or clear your active filters.")}
            </Text>
            <Button
              small
              id="preset-clear-filters"
              label={t("Clear filters")}
              press={() => {
                searchQuery.set("");
                filter.set("all");
              }}
            />
          </View>
        )}
    </View>
  );

  const small = { flex: 1 } as const;
  const picture = (id: Mode) =>
    sceneOf(id)
      ? sceneOf(id)!.view({ small: true, peaks, style: small })
      : id === "milkdrop"
      ? <Swirl />
      : id === "scope"
      ? <Scope small style={small} />
      : id === "vu"
      ? (
        // The meters need room for their scales, so the picture is a large one made small.
        <View
          style={{
            position: "absolute",
            left: -118,
            top: -66,
            width: 354,
            height: 198,
            transform: [{ scale: 1 / 3 }],
          }}
        >
          <VuMeters small style={small} />
        </View>
      )
      : id === "starfield"
      ? <Starfield small reactivity={reactivity()} speed={starSpeed()} style={small} />
      : <SpectrumBars small bands={16} mirror={id === "mirror"} style={small} />;

  const peaks = useWaveform();
  const visualization = (id: string) =>
    id === "milkdrop"
      ? (
        nativeActive()
          ? (
            <MilkDrop
              preset={active()?.bundledIndex ?? 0}
              presetName={active()?.name ?? ""}
              presetSource={active()?.origin === "user" ? active()?.source ?? "" : ""}
              blendSeconds={reduceMotion() ? 0 : 2}
              paused={!visible()}
              accessible
              accessibilityLabel={t("MilkDrop visualizer")}
              style={{ flex: 1 }}
            />
          )
          : (
            <View
              accessible
              accessibilityLabel={t("MilkDrop visualizer")}
              style={[center, { flex: 1 }]}
            >
              <View style={[fill, { opacity: 0.24 }]}>
                <SpectrumBars bands={compact() ? 32 : 64} mirror style={fill} />
              </View>
              <Text style={[type.section, { textAlign: "center" }]}>
                {active()?.name ?? t("Heya Aurora")}
              </Text>
              <Text style={[type.meta, { textAlign: "center" }]}>
                {t("MilkDrop renders live with desktop audio.")}
              </Text>
            </View>
          )
      )
      : sceneOf(id)
      ? sceneOf(id)!.view({ peaks, style: { flex: 1 } })
      : id === "scope"
      ? <Scope style={{ flex: 1 }} />
      : id === "vu"
      ? <VuMeters style={{ flex: 1 }} />
      : id === "starfield"
      ? <Starfield reactivity={reactivity()} speed={starSpeed()} style={{ flex: 1 }} />
      : (
        <SpectrumBars
          bands={compact() ? 32 : 64}
          mirror={id === "mirror"}
          style={{ flex: 1 }}
        />
      );
  const showsLyrics = computed(() => lyricsOn() && hasLyrics());
  const options = () =>
    shown() === "milkdrop"
      ? milkdropControls()
      : shown() === "starfield"
      ? (
        <View style={[row, { gap: 16, width: 360, maxWidth: "100%" }]}>
          <StarfieldSlider
            label={later("Reactivity")}
            value={reactivity()}
            change={(v) => reactivity.set(v)}
          />
          <StarfieldSlider
            label={later("Speed")}
            value={starSpeed()}
            change={(v) => starSpeed.set(v)}
          />
        </View>
      )
      : null;
  /** Hidden controls take no clicks: the picture gets them. */
  const taken = () => awake() ? "auto" as const : "none" as const;
  const partyBottom = () => compact() ? 128 : 92;
  const topGap = () => Math.max(12, win ? titleBar().height : 0);

  return (
    <View
      testID="visualizer"
      onMouseMove={wake}
      onPressDown={wake}
      onPress={(event) => {
        if (event?.clickCount === 2) toggleFull();
      }}
      style={[fill, {
        zIndex: 6,
        backgroundColor: ink.stage,
        cursor: awake() ? "default" : "none",
      }]}
    >
      <SoftArt art={scene()} dim={0.5} />
      <Blend id={shown} view={visualization} />

      {partyMode() ? <PartyShade /> : null}
      {showsLyrics()
        ? (
          <>
            {/* The whole picture steps back a little, so that the words need no plate. */}
            {partyMode()
              ? null
              : <View style={[fill, { backgroundColor: "#00000052", pointerEvents: "none" }]} />}
            <View
              testID="visualizer-lyrics"
              style={{
                position: "absolute",
                top: topGap() + 44,
                bottom: partyMode() ? partyBottom() + 164 * partyScale() : compact() ? 170 : 120,
                left: inset(),
                width: compact() ? undefined : partyMode() ? "56%" : "46%",
                maskImage: partyMode()
                  ? "linear-gradient(to bottom, #000000 0%, #000000 86%, #00000000 100%)"
                  : undefined,
                right: compact() ? inset() : undefined,
              }}
            >
              <Lyrics
                id={now().serverAudio!.id}
                large
                size={partyMode() ? Math.max(24, 40 * partyScale()) : undefined}
                bare
                tools={awake()}
                steady={partyMode()}
              />
            </View>
          </>
        )
        : null}

      {partyMode()
        ? (
          <PartyScreen
            bottom={partyBottom()}
            covered={queueShown()}
            awake={awake()}
            group={group}
            fade={() => fade()}
          />
        )
        : null}

      {
        /* A soft shadow at the lower edge, only as deep as the words over it need. */
      }
      <View
        style={[{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 190,
          pointerEvents: "none",
          backgroundImage: "linear-gradient(to bottom, #00000000 0%, #00000085 100%)",
        }, fade(() => awake() || newSong())]}
      />

      {banner()
        ? (
          <View
            testID="preset-banner"
            accessibilityLiveRegion="polite"
            style={{
              pointerEvents: "none",
              position: "absolute",
              top: topGap() + 10,
              left: 0,
              right: 0,
              alignItems: "center",
            }}
          >
            <Text style={[type.section, { textShadow: pictureShadow }]}>{banner()}</Text>
          </View>
        )
        : null}

      {/* The picture covers the window's own title bar, so its upper edge moves the window. */}
      {win && !full()
        ? (
          <View
            testID="visualizer-drag"
            style={{ position: "absolute", top: 0, left: 0, right: 0, height: topGap() + 40 }}
          >
            <TitleBar style={{ height: topGap() + 40 }} />
          </View>
        )
        : null}
      <View
        {...group}
        style={[row, {
          position: "absolute",
          top: topGap(),
          right: inset() - 10,
          gap: 2,
          pointerEvents: taken(),
        }, fade()]}
      >
        <Circle
          id="visualizer-party"
          label={partyMode() ? t("Leave party mode") : t("Party mode")}
          icon="party"
          size={18}
          selected={partyMode()}
          plain
          press={() => partyMode.update((on) => !on)}
        />
        <Circle
          id="visualizer-modes"
          label={stripOpen() ? t("Hide visualizers") : t("Choose a visualizer")}
          icon="grid"
          size={18}
          selected={stripOpen()}
          plain
          press={() => stripOpen.update((open) => !open)}
        />
        {hasLyrics()
          ? (
            <Circle
              id="visualizer-lyrics-toggle"
              label={lyricsOn() ? t("Hide lyrics") : t("Show lyrics")}
              icon="captions"
              size={18}
              selected={lyricsOn()}
              plain
              press={toggleLyrics}
            />
          )
          : null}
        {canHaveBack() && !partyMode()
          ? (
            <Circle
              id="visualizer-back"
              label={backOn()
                ? t("Hide the artist's backgrounds")
                : t("Show the artist's backgrounds")}
              icon="image"
              size={18}
              selected={backOn()}
              plain
              press={toggleBack}
            />
          )
          : null}
        <Circle
          id="visualizer-queue"
          label={queueShown() ? t("Hide queue") : t("Show queue")}
          icon="queue"
          size={18}
          selected={queueShown()}
          plain
          press={() => queueShown.update((open) => !open)}
        />
        {win
          ? (
            <Circle
              id="visualizer-fullscreen"
              label={full() ? t("Exit full screen") : t("Full screen")}
              icon="expand"
              size={18}
              press={toggleFull}
            />
          )
          : null}
        <Circle
          id="close-visualizer"
          label={t("Close visualizer")}
          icon="close"
          size={18}
          press={close}
        />
      </View>

      <View
        {...group}
        style={{
          position: "absolute",
          left: inset(),
          right: inset(),
          bottom: compact() ? 12 : 18,
          gap: 10,
          pointerEvents: "box-none",
        }}
      >
        {stripOpen()
          ? (
            <RiseIn>
              {options()}
              <VisualizerStrip
                modes={modes()}
                shown={shown()}
                pick={selectMode}
                picture={picture}
                liked={liked()}
                like={toggleLiked}
                changes={changes()}
                change={toggleChanges}
              />
            </RiseIn>
          )
          : null}
        <View style={[row, { gap: compact() ? 10 : 18, pointerEvents: "box-none" }]}>
          <View
            testID="visualizer-song"
            style={[row, {
              gap: 12,
              flex: compact() ? 1 : undefined,
              width: compact() ? undefined : 280,
              minWidth: 0,
              display: partyMode() ? "none" : "flex",
              pointerEvents: "none",
            }, fade(() => awake() || newSong())]}
          >
            <View style={{ width: 48, height: 48, flexShrink: 0 }}>
              <PlayingCover src={p()?.image} radius={radius.art} fallbackIcon="music" />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={[type.label, { numberOfLines: 1, textShadow: pictureShadow }]}>
                {p()?.title ?? ""}
              </Text>
              <Text
                style={[type.meta, {
                  numberOfLines: 1,
                  color: ink.text,
                  opacity: 0.8,
                  textShadow: pictureShadow,
                }]}
              >
                {p() ? songArtist(p()!) || p()!.subtitle : ""}
              </Text>
            </View>
          </View>
          {compact()
            ? null
            : (
              <View style={[row, { flex: 1, gap: 14, pointerEvents: taken() }, fade()]}>
                <WaveformSeek style={{ flex: 1 }} height={26} />
                {transport()}
                <View style={[row, { gap: 2 }]}>
                  <Circle
                    id="visualizer-mute"
                    label={volume() ? t("Mute") : t("Unmute")}
                    icon={volume() ? "volume" : "mute"}
                    size={18}
                    press={toggleMute}
                  />
                  <VolumeSlider
                    value={volume()}
                    width={86}
                    change={(value) => volume.set(value)}
                  />
                </View>
              </View>
            )}
        </View>
        {compact()
          ? (
            <View style={[row, { gap: 10, pointerEvents: taken() }, fade()]}>
              {transport()}
              <WaveformSeek style={{ flex: 1 }} height={26} />
            </View>
          )
          : null}
      </View>

      {(shown() === "milkdrop" && browserOpen()) || queueShown()
        ? (
          <View
            style={{
              position: "absolute",
              top: topGap() + 40,
              bottom: compact() ? 120 : 84,
              right: 0,
              left: compact() ? 0 : undefined,
            }}
          >
            {queueShown()
              ? (
                <View
                  testID="visualizer-queue-panel"
                  style={{
                    flex: 1,
                    width: compact() ? undefined : 380,
                    marginHorizontal: 12,
                    paddingVertical: 8,
                    overflow: "hidden",
                    backgroundColor: ink.darkGlass,
                    ...rounding.card,
                  }}
                >
                  <QueuePanel docked />
                </View>
              )
              : browserPanel()}
          </View>
        )
        : null}
    </View>
  );
}

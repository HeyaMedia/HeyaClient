import {
  Canvas,
  Picker,
  Scroll,
  Shader,
  Storage,
  Text,
  View,
  cleanup,
  computed,
  effect,
  gpuView,
  keymap,
  lifecycle,
  shadersAvailable,
  signal,
  untracked,
  type PickedFile,
  type StyleProp,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { Input, Slider } from "nsh/base";
import { currentWindow, isAvailable } from "nsh/desktop";
import { Audio } from "heya-native";
import { time } from "../library";
import { length, paused, playing, position, seek } from "../store";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon } from "../components/Icon";
import { notify } from "../components/Toast";
import { center, compact, fill, ink, inset, radius, reduceMotion, ring, row, type } from "../theme";
import { analysis } from "../api/music";
import { engineFormat, isMusic, nativeActive, sampleFor } from "./audio";

// Visualizers for music. The native engine (player/audio.tsx) gives the
// spectrum and the newest samples, pulled once per display frame; a GPU
// shader draws them. Where the engine does not play (headless tests, the
// web, no sample files) a gentle preview pattern moves while the fixture
// track plays, as the fixture clock moves its time.

const BANDS = 64;
const POINTS = 256;

const STORAGE_FAVORITES = "heya.milkdrop.favorites";
const STORAGE_USER_PRESETS = "heya.milkdrop.user";
const STORAGE_CYCLE = "heya.milkdrop.cycle";
const STORAGE_PRESET = "heya.milkdrop.preset";
const MAX_USER_PRESET_BYTES = 2 * 1024 * 1024;
const MAX_USER_PRESET_COUNT = 100;
const BANNER_MS = 3000;

const CYCLE_CHOICES = [0, 15, 30, 60] as const;
type CycleSeconds = (typeof CYCLE_CHOICES)[number];
type PresetFilter = "all" | "favorites" | "user";

/** Fallback preset names when the native MilkDrop extension is absent (web preview, headless). */
const BUNDLED_PRESET_NAMES = [
  "Heya Aurora",
  "Amber Pulse",
  "Azure Tunnel",
  "Chromatic Prism",
  "Crimson Tide",
  "Crystal Lattice",
  "Cyber Grid",
  "Deep Nebula",
  "Echo Chamber",
  "Electric Bloom",
  "Emerald Vortex",
  "Event Horizon",
  "Fractal Fern",
  "Golden Spiral",
  "Hologram Rings",
  "Indigo Rain",
  "Jade Ripple",
  "Kaleidoscope Bloom",
  "Lunar Orbit",
  "Midnight Silk",
  "Neon Ribbon",
  "Obsidian Shard",
  "Plasma Horizon",
  "Prism Vortex",
  "Rose Nebula",
  "Solar Flare",
  "Starfield Drift",
  "Velvet Wave",
  "Idle",
];

/** A MilkDrop preset shown in the visualizer browser. */
export interface MilkdropPreset {
  id: string;
  name: string;
  origin: "bundled" | "user";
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

/** A preview spectrum for the fixture transport: smooth waves, louder in the bass. */
function preview(count: number, t: number) {
  return Array.from({ length: count }, (_, i) => {
    const x = i / count;
    const beat = Math.max(0, Math.sin(t * Math.PI * 2 * 1.9)) ** 6 * (1 - x) * 0.35;
    const v = 0.38 + 0.22 * Math.sin(t * 1.7 + i * 0.41) * Math.sin(t * 0.83 + i * 0.13) + beat;
    return Math.max(0, Math.min(1, v * (1 - x * 0.45)));
  });
}

const zeros = (n: number) => new Array<number>(n).fill(0);

/**
 * Spectrum bands (0 to 1) and, with `points`, the newest samples, updated
 * on each display frame while music plays (every 250 ms with reduced
 * motion). The loop stops once the levels fell silent.
 */
export function audioFrames(bands = BANDS, points = 0) {
  const levels = signal(zeros(bands));
  const wave = signal(zeros(Math.max(points, 2)));
  let frame = 0;
  let timer: number | undefined;
  const step = () => {
    const live = untracked(nativeActive);
    const p = untracked(playing);
    let quiet: boolean;
    if (live) {
      const next = Audio.spectrum(bands);
      levels.set(next);
      if (points) wave.set(Audio.scope(points));
      quiet = untracked(paused) && next.every((v) => v < 0.01);
    } else if (isMusic(p) && !untracked(paused)) {
      const t = Date.now() / 1000;
      levels.set(preview(bands, t));
      if (points)
        wave.set(
          Array.from({ length: points }, (_, i) => 0.3 * Math.sin(i * 0.19 + t * 9) * Math.sin(i * 0.031 + t)),
        );
      quiet = false;
    } else {
      levels.set(zeros(bands));
      if (points) wave.set(zeros(points));
      quiet = true;
    }
    return quiet;
  };
  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    if (timer !== undefined) clearInterval(timer);
    frame = 0;
    timer = undefined;
  };
  effect(() => {
    // Restart when playback resumes, the item changes or motion settings change.
    paused();
    playing();
    nativeActive();
    const slow = reduceMotion();
    stop();
    if (slow) {
      step();
      timer = setInterval(() => {
        if (step()) stop();
      }, 250);
      return;
    }
    const loop = () => {
      frame = 0;
      if (!step()) frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
  });
  cleanup(stop);
  return { levels, wave };
}

/** Four values per `vec4f`, as the shaders' uniform arrays take them. */
function packed(values: number[], count: number) {
  const out: number[][] = [];
  for (let i = 0; i < count; i += 4)
    out.push([values[i] ?? 0, values[i + 1] ?? 0, values[i + 2] ?? 0, values[i + 3] ?? 0]);
  return out;
}

const barsShader = /* wgsl */ `
struct Uniforms {
  levels: array<vec4f, 16>,
  low: vec4f,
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
  let color = mix(uniforms.low, uniforms.high, clamp(y, 0.0, 1.0));
  return vec4f(color.rgb, color.a * inside * lit);
}
`;

const scopeShader = /* wgsl */ `
struct Uniforms {
  wave: array<vec4f, 64>,
  color: vec4f,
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
  return vec4f(uniforms.color.rgb, uniforms.color.a * max(line, glow));
}
`;

/** Spectrum bars for the playing music, low to high; `mirror` draws them from the middle. */
export function SpectrumBars(p: {
  bands?: number;
  mirror?: boolean;
  style?: StyleProp<ViewStyle>;
  label?: string;
}) {
  const count = Math.min(64, Math.max(4, p.bands ?? 48));
  const { levels } = audioFrames(count);
  const label = p.label ?? "Spectrum visualizer";
  if (shadersAvailable()) {
    return (
      <Shader
        source={barsShader}
        accessible
        accessibilityLabel={label}
        uniforms={{
          levels: packed(levels(), 64),
          low: ink.primary,
          high: ink.accent,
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
        const w = size.width / count;
        for (let i = 0; i < count; i++) {
          const h = Math.max(0.015, values[i]) * (p.mirror ? size.height / 2 : size.height);
          const y = p.mirror ? size.height / 2 - h : size.height - h;
          cx.fillStyle = ink.accent;
          cx.fillRect(i * w + w * 0.12, y, w * 0.76, p.mirror ? h * 2 : h);
        }
      }}
    />
  );
}

/** An oscilloscope of the newest samples. */
export function Scope(p: { style?: StyleProp<ViewStyle> }) {
  const { wave } = audioFrames(8, POINTS);
  if (shadersAvailable()) {
    return (
      <Shader
        source={scopeShader}
        accessible
        accessibilityLabel="Waveform visualizer"
        uniforms={{ wave: packed(wave(), POINTS), color: ink.accent }}
        style={[{ pointerEvents: "none" }, p.style]}
      />
    );
  }
  return (
    <Canvas
      accessible
      accessibilityLabel="Waveform visualizer"
      style={[{ pointerEvents: "none" }, p.style]}
      draw={(cx, size) => {
        const values = wave();
        cx.strokeStyle = ink.accent;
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
function useWaveform(points: number) {
  const loaded = signal<{ id: string; levels: number[] }>({ id: "", levels: [] });
  const item = computed(() => (nativeActive() ? playing()?.id : undefined));
  effect(() => {
    const id = item();
    if (!id) return;
    let live = true;
    const track = untracked(playing)?.serverAudio;
    const levels = track ? analysis(track.id).then((a) => a.waveform) : Audio.waveform(sampleFor(id), points);
    levels.then(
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
export function WaveformSeek(p: { style?: StyleProp<ViewStyle>; height?: number }) {
  const height = p.height ?? 40;
  const peaks = useWaveform(160);
  const fraction = () => (length() > 0 ? Math.min(1, position() / length()) : 0);
  return (
    <View style={[row, { gap: 9, flexGrow: 1, flexShrink: 1, minWidth: 0, height: height + 2 }, p.style]}>
      <Text style={type.time}>{time(position())}</Text>
      <View style={{ flex: 1, height }}>
        <Canvas
          style={[fill, { pointerEvents: "none" }]}
          draw={(cx, size) => {
            const values = peaks();
            const played = fraction() * size.width;
            if (!values.length) {
              const y = size.height / 2 - 2;
              cx.fillStyle = ink.track;
              cx.fillRect(0, y, size.width, 4);
              cx.fillStyle = ink.accent;
              cx.fillRect(0, y, played, 4);
              return;
            }
            const bars = Math.max(8, Math.min(values.length, Math.floor(size.width / 5)));
            const w = size.width / bars;
            for (let i = 0; i < bars; i++) {
              const v = values[Math.min(values.length - 1, Math.floor((i / bars) * values.length))];
              const h = Math.max(2, v * size.height * 0.92);
              cx.fillStyle = i * w < played ? ink.accent : ink.track;
              cx.fillRect(i * w + w * 0.18, (size.height - h) / 2, w * 0.64, h);
            }
          }}
        />
        <Slider
          accessibilityLabel="Playback position"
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
          thumbStyle={{ width: 3, height: height * 0.8, backgroundColor: ink.text, borderRadius: 2 }}
        />
      </View>
      <Text style={type.time}>{time(length())}</Text>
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
  if (!names.length) names = BUNDLED_PRESET_NAMES;
  cachedPresetNames = names;
  return names;
};

type Mode = "bars" | "mirror" | "scope" | "milkdrop";
const allModes: { id: Mode; label: string }[] = [
  { id: "bars", label: "Bars" },
  { id: "mirror", label: "Mirror" },
  { id: "scope", label: "Scope" },
  { id: "milkdrop", label: "MilkDrop" },
];
const mode = signal<Mode>("bars");

/** Opens the full-screen visualizer; for the now playing view. */
export function VisualizerButton() {
  return (
    <Button
      small
      id="open-visualizer"
      icon="headphones"
      label="Visualizer"
      selected={visualizerOpen()}
      press={() => visualizerOpen.set(true)}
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
async function readPickedPresets(entries: PickedFile[], fallbackFolder: string): Promise<StoredUserPresets> {
  const milk = entries.filter(
    (entry) => entry.name.toLowerCase().endsWith(".milk") && entry.status === "read" && entry.file != null,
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
 * spectrum, waveform, or MilkDrop shader pipeline, and the waveform timeline.
 * Escape closes the preset browser first, then the visualizer.
 */
export function VisualizerView() {
  const p = () => playing();
  const win = isAvailable ? currentWindow() : null;
  const visible = computed(
    () => lifecycle() !== "background" && !win?.state()?.minimized && win?.state()?.visible !== false,
  );

  // Per-device MilkDrop state persisted via Storage.
  const favorites = signal<string[]>([]);
  const userFolder = signal("");
  const userPresets = signal<MilkdropPreset[]>([]);
  const cycleSeconds = signal<CycleSeconds>(0);
  const selectedId = signal("");

  const browserOpen = signal(false);
  const searchQuery = signal("");
  const filter = signal<PresetFilter>("all");
  const banner = signal<string | null>(null);
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;
  let browserToggleNode: ViewRef | undefined;

  let dirtyFavs = false;
  let dirtyUser = false;
  let dirtyCycle = false;
  let dirtyPreset = false;

  const bundledList: MilkdropPreset[] = milkdropPresets().map((name, index) => ({
    id: "bundled-" + slug(name),
    name,
    origin: "bundled",
    bundledIndex: index,
  }));

  const allPresets = computed<MilkdropPreset[]>(() => [...bundledList, ...userPresets()]);
  const modes = computed(() =>
    allModes.filter((m) => m.id !== "milkdrop" || allPresets().length > 0),
  );
  const shown = computed<Mode>(() =>
    modes().some((m) => m.id === mode()) ? mode() : "bars",
  );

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
    const favs = favorites();
    return allPresets().filter((item) => {
      if (f === "favorites" && !favs.includes(item.id)) return false;
      if (f === "user" && item.origin !== "user") return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  const clearBannerTimer = () => {
    if (bannerTimer !== undefined) {
      clearTimeout(bannerTimer);
      bannerTimer = undefined;
    }
  };

  const showBanner = (name: string) => {
    clearBannerTimer();
    banner.set(name);
    bannerTimer = setTimeout(() => {
      banner.set(null);
      bannerTimer = undefined;
    }, BANNER_MS);
  };

  const selectPreset = (item: MilkdropPreset, announce = true) => {
    dirtyPreset = true;
    selectedId.set(item.id);
    void Storage.setItem(STORAGE_PRESET, item.id).catch(() => {});
    if (announce) showBanner(item.name);
  };

  const stepPreset = (delta: number) => {
    const list = allPresets();
    if (list.length < 2) return;
    const next = list[(activeIndex() + delta + list.length) % list.length];
    selectPreset(next, true);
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
        source: entry.source,
      })),
    );
    if (!data.presets.length && filter() === "user") filter.set("all");
    if (!data.presets.some((entry) => entry.id === selectedId()) && selectedId().startsWith("user-")) {
      const first = bundledList[0];
      if (first) selectPreset(first, false);
    }
    void Storage.setItem(STORAGE_USER_PRESETS, JSON.stringify(data)).catch(() => {
      notify("Could not save custom presets on this device.", { tone: "poor" });
    });
  };

  const importFiles = async () => {
    try {
      const picked = await Picker.pickFiles({
        multiple: true,
        limit: MAX_USER_PRESET_COUNT,
        maxSize: MAX_USER_PRESET_BYTES,
        filters: [{ name: "MilkDrop presets", extensions: ["milk"] }],
      });
      if (!picked.length) return;
      const result = await readPickedPresets(picked, "Selected files");
      if (!result.presets.length) {
        notify("No .milk presets found in that selection.", { tone: "fair" });
        return;
      }
      persistUserPresets(result);
      notify(`Added ${result.presets.length} custom ${result.presets.length === 1 ? "preset" : "presets"}.`, {
        tone: "good",
      });
    } catch {
      notify("Could not read those preset files.", { tone: "poor" });
    }
  };

  const addFolder = async () => {
    try {
      const picked = await Picker.pickFolder({
        limit: MAX_USER_PRESET_COUNT,
        maxSize: MAX_USER_PRESET_BYTES,
      });
      if (!picked.length) return;
      const result = await readPickedPresets(picked, "Custom folder");
      if (!result.presets.length) {
        notify("No .milk presets found in that folder.", { tone: "fair" });
        return;
      }
      persistUserPresets(result);
      notify(`Loaded ${result.presets.length} ${result.presets.length === 1 ? "preset" : "presets"} from ${result.folder}.`, {
        tone: "good",
      });
    } catch (error) {
      if (error instanceof RangeError) {
        notify("Folder has more than 100 files. Pick preset files instead.", {
          tone: "fair",
          action: { label: "Pick files", run: () => void importFiles() },
        });
        return;
      }
      notify("Could not open that folder.", { tone: "poor" });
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

  // Hydrate per-device MilkDrop settings without overwriting choices made during this mount.
  let mounted = true;
  void Promise.all([
    Storage.getItem(STORAGE_FAVORITES).catch(() => null),
    Storage.getItem(STORAGE_USER_PRESETS).catch(() => null),
    Storage.getItem(STORAGE_CYCLE).catch(() => null),
    Storage.getItem(STORAGE_PRESET).catch(() => null),
  ]).then(([favRaw, userRaw, cycleRaw, presetRaw]) => {
    if (!mounted) return;
    if (!dirtyFavs && favRaw) favorites.set(parseFavorites(favRaw));
    if (!dirtyUser && userRaw) {
      const saved = parseUserPresets(userRaw);
      userFolder.set(saved.folder);
      userPresets.set(
        saved.presets.map((entry) => ({
          id: entry.id,
          name: entry.name,
          origin: "user",
          source: entry.source,
        })),
      );
    }
    if (!dirtyCycle && cycleRaw !== null) cycleSeconds.set(parseCycle(cycleRaw));
    if (!dirtyPreset && presetRaw) selectedId.set(presetRaw);
  });

  // Escape order: register visualizer first, preset browser second so browser closes first.
  onEscape(() => visualizerOpen.set(false));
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
  });

  keymap.bind(
    {
      v: () => {
        const list = modes();
        mode.set(list[(list.findIndex((x) => x.id === shown()) + 1) % list.length].id);
      },
      left: () => {
        if (shown() === "milkdrop") stepPreset(-1);
      },
      right: () => {
        if (shown() === "milkdrop") stepPreset(1);
      },
      f: () => {
        if (shown() === "milkdrop" && active()) toggleFavorite(active().id);
      },
    },
    { when: "notEditing" },
  );

  const milkdropControls = () => (
    <View style={[row, { gap: 4 }]}>
      <Circle
        id="prev-preset"
        label="Previous preset"
        icon="prev"
        size={18}
        filled
        press={() => stepPreset(-1)}
      />
      <Tap
        id="preset-browser-toggle"
        label="Presets"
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
            borderRadius: radius.button,
            backgroundColor: browserOpen() ? ink.selected : ink.glass,
          },
        ]}
      >
        <Icon name="grid" size={16} color={browserOpen() ? ink.accent : ink.text} />
        <Text style={[type.label, { fontSize: 13, color: browserOpen() ? ink.accent : ink.text }]}>
          Presets
        </Text>
        <Text style={[type.mono, { fontSize: 10.5, letterSpacing: 1, color: ink.muted, opacity: 0.8 }]}>
          {String(allPresets().length)}
        </Text>
      </Tap>
      <Circle
        id="next-preset"
        label="Next preset"
        icon="next"
        size={18}
        filled
        press={() => stepPreset(1)}
      />
      <Circle
        id="favorite-preset"
        label={active() && isFavorite(active().id) ? "Remove preset from favorites" : "Favorite preset"}
        icon={active() && isFavorite(active().id) ? "heartFilled" : "heart"}
        size={18}
        selected={!!active() && isFavorite(active().id)}
        filled
        press={() => active() && toggleFavorite(active().id)}
      />
    </View>
  );

  const browserPanel = () => (
    <View
      testID="preset-browser"
      accessibilityLabel="Preset browser"
      style={{
        position: "absolute",
        top: 0,
        bottom: 0,
        right: 0,
        width: compact() ? "100%" : 380,
        backgroundColor: ink.surface,
        borderWidth: 1,
        borderColor: ink.rule,
        borderRadius: radius.card,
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
        <Text style={[type.mono, { color: ink.accent }]}>PRESETS</Text>
        <Text style={[type.mono, { color: ink.muted, flex: 1 }]}>
          {`${filteredPresets().length} OF ${allPresets().length}`}
        </Text>
        <Circle id="close-preset-browser" label="Close preset browser" icon="close" size={18} press={closeBrowser} />
      </View>

      <View style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10, gap: 10, borderBottomWidth: 1, borderColor: ink.rule }}>
        <View
          style={[
            row,
            {
              gap: 8,
              paddingHorizontal: 12,
              minHeight: 42,
              borderRadius: radius.button,
              backgroundColor: ink.raised,
            },
          ]}
          focusWithinStyle={ring()}
        >
          <Icon name="search" size={16} color={ink.muted} />
          <Input
            testID="preset-search"
            accessibilityLabel="Search presets"
            value={searchQuery()}
            onChange={(e) => searchQuery.set(e.value)}
            placeholder="Search presets…"
            style={{
              flex: 1,
              height: 38,
              fontSize: 14,
              color: ink.text,
              caretColor: ink.accent,
              placeholderColor: ink.muted,
            }}
          />
          {searchQuery() ? (
            <Circle id="clear-preset-search" label="Clear preset search" icon="close" size={15} press={() => searchQuery.set("")} />
          ) : null}
        </View>

        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Button
            small
            id="preset-filter-all"
            label="All"
            selected={filter() === "all"}
            press={() => filter.set("all")}
          />
          <Button
            small
            id="preset-filter-favorites"
            label="Favorites"
            detail={favorites().length ? String(favorites().length) : undefined}
            selected={filter() === "favorites"}
            press={() => filter.set("favorites")}
          />
          {userPresets().length ? (
            <Button
              small
              id="preset-filter-user"
              label="My folder"
              detail={String(userPresets().length)}
              selected={filter() === "user"}
              press={() => filter.set("user")}
            />
          ) : null}
        </View>

        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Text style={[type.mono, { color: ink.muted, marginRight: 2 }]}>AUTO-CYCLE</Text>
          <Each of={[...CYCLE_CHOICES]} key={(s) => String(s)}>
            {(s) => (
              <Tap
                id={"cycle-" + s()}
                label={s() === 0 ? "Auto-cycle off" : `Auto-cycle every ${s()} seconds`}
                selected={cycleSeconds() === s()}
                press={() => setCycle(s())}
                style={[
                  center,
                  {
                    paddingHorizontal: 10,
                    minHeight: 32,
                    borderRadius: radius.button,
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
                  {s() === 0 ? "OFF" : `${s()}S`}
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
            label={userFolder() ? "Change folder" : "Add folder"}
            press={() => void addFolder()}
          />
          {userFolder() ? (
            <>
              <Text style={[type.meta, { flex: 1, numberOfLines: 1 }]}>
                {`${userFolder()} · ${userPresets().length}`}
              </Text>
              <Circle
                id="milkdrop-clear-folder"
                label="Remove custom folder"
                icon="close"
                size={15}
                press={clearFolder}
              />
            </>
          ) : (
            <Text style={[type.meta, { flex: 1, numberOfLines: 1 }]}>Kept on this device</Text>
          )}
        </View>
      </View>

      <Scroll style={{ flex: 1, minHeight: 0 }}>
        <View style={{ padding: 8, gap: 2 }}>
        {filteredPresets().length ? (
          <Each of={filteredPresets()} key={(item) => item.id}>
            {(item) => {
              const selected = () => active()?.id === item().id;
              const fav = () => isFavorite(item().id);
              return (
                <View style={[row, { gap: 4 }]}>
                  <Tap
                    id={"preset-item-" + item().id}
                    label={item().name + (item().origin === "user" ? ", custom preset" : "")}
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
                        borderRadius: radius.button,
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
                    {item().origin === "user" ? (
                      <Text style={[type.mono, { fontSize: 10, color: ink.muted }]}>CUSTOM</Text>
                    ) : null}
                  </Tap>
                  <Circle
                    id={"preset-fav-" + item().id}
                    label={fav() ? `Remove ${item().name} from favorites` : `Favorite ${item().name}`}
                    icon={fav() ? "heartFilled" : "heart"}
                    size={16}
                    selected={fav()}
                    press={() => toggleFavorite(item().id)}
                  />
                </View>
              );
            }}
          </Each>
        ) : (
          <View style={[center, { paddingVertical: 40, paddingHorizontal: 20, gap: 12 }]}>
            <Text style={[type.label, { textAlign: "center" }]}>No matching presets</Text>
            <Text style={[type.meta, { textAlign: "center" }]}>
              {filter() === "favorites" && !searchQuery().trim()
                ? "Favorite presets with the heart icon or press F."
                : "Try another search or clear your active filters."}
            </Text>
            <Button
              small
              id="preset-clear-filters"
              label="Clear filters"
              press={() => {
                searchQuery.set("");
                filter.set("all");
              }}
            />
          </View>
        )}
        </View>
      </Scroll>
    </View>
  );

  return (
    <View style={[fill, { zIndex: 6, backgroundColor: ink.stage }]}>
      {p()?.image ? (
        <View style={[fill, { opacity: 0.35 }]}>
          <ArtView src={p()!.image} radius={0} />
        </View>
      ) : null}
      <View style={[fill, { backgroundImage: ink.wash }]} />

      <View style={{ paddingHorizontal: inset(), paddingTop: 14, gap: 8 }}>
        <View style={[row, { gap: 10 }]}>
          <Circle
            id="close-visualizer"
            label="Close visualizer"
            icon="left"
            filled
            press={() => visualizerOpen.set(false)}
          />
          <Text style={[type.mono, { color: ink.accent, flex: 1, numberOfLines: 1 }]}>
            {compact()
              ? ""
              : nativeActive()
                ? "VISUALIZER"
                : "VISUALIZER  ·  PREVIEW"}
          </Text>
          <View style={[row, { gap: 6 }]}>
            {!compact() && shown() === "milkdrop" ? milkdropControls() : null}
            <Each of={modes()} key={(m) => m.id}>
              {(m) => (
                <Button
                  small
                  id={"visualizer-" + m().id}
                  label={m().label}
                  selected={shown() === m().id}
                  press={() => mode.set(m().id)}
                />
              )}
            </Each>
          </View>
        </View>
        {compact() && (shown() === "milkdrop" || !nativeActive()) ? (
          <View style={[row, { gap: 8 }]}>
            <Text style={[type.mono, { color: ink.accent, flex: 1, numberOfLines: 1 }]}>
              {nativeActive() ? "" : "PREVIEW"}
            </Text>
            {shown() === "milkdrop" ? milkdropControls() : null}
          </View>
        ) : null}
      </View>

      <View style={{ flex: 1, minHeight: 0, marginHorizontal: inset(), marginVertical: compact() ? 14 : 24 }}>
        {shown() === "milkdrop" ? (
          nativeActive() ? (
            <MilkDrop
              preset={active()?.bundledIndex ?? 0}
              presetName={active()?.name ?? ""}
              presetSource={active()?.origin === "user" ? (active()?.source ?? "") : ""}
              blendSeconds={reduceMotion() ? 0 : 2}
              paused={!visible()}
              accessible
              accessibilityLabel="MilkDrop visualizer"
              style={{ flex: 1, borderRadius: radius.card, overflow: "hidden" }}
            />
          ) : (
            <View
              accessible
              accessibilityLabel="MilkDrop visualizer"
              style={[
                center,
                {
                  flex: 1,
                  borderRadius: radius.card,
                  overflow: "hidden",
                  backgroundColor: ink.stage,
                  borderWidth: 1,
                  borderColor: ink.rule,
                },
              ]}
            >
              <View style={[fill, { opacity: 0.24 }]}>
                <SpectrumBars bands={compact() ? 32 : 64} mirror style={fill} />
              </View>
              <View
                style={[
                  center,
                  {
                    gap: 8,
                    paddingHorizontal: 24,
                    paddingVertical: 18,
                    borderRadius: radius.card,
                    backgroundColor: ink.darkGlass,
                    borderWidth: 1,
                    borderColor: ink.rule,
                  },
                ]}
              >
                <Text style={[type.mono, { color: ink.accent }]}>
                  {active()?.origin === "user" ? "CUSTOM PRESET" : "MILKDROP PRESET"}
                </Text>
                <Text style={[type.section, { textAlign: "center" }]}>{active()?.name ?? "Heya Aurora"}</Text>
                <Text style={[type.meta, { textAlign: "center" }]}>
                  MilkDrop renders live with desktop audio.
                </Text>
              </View>
            </View>
          )
        ) : shown() === "scope" ? (
          <Scope style={{ flex: 1 }} />
        ) : (
          <SpectrumBars bands={compact() ? 32 : 64} mirror={shown() === "mirror"} style={{ flex: 1 }} />
        )}

        {shown() === "milkdrop" && banner() ? (
          <View
            testID="preset-banner"
            accessibilityLiveRegion="polite"
            style={[
              row,
              {
                pointerEvents: "none",
                position: "absolute",
                top: 14,
                alignSelf: "center",
                gap: 8,
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: radius.round,
                backgroundColor: ink.raised,
                borderWidth: 1,
                borderColor: ink.rule,
                opacity: 0.96,
              },
            ]}
          >
            <Text style={[type.mono, { color: ink.accent }]}>PRESET</Text>
            <Text style={[type.label, { fontSize: 13 }]}>{banner()}</Text>
          </View>
        ) : null}

        {shown() === "milkdrop" && browserOpen() ? browserPanel() : null}
      </View>

      <View style={[row, { gap: 16, paddingHorizontal: inset(), paddingBottom: 12 }]}>
        <View style={{ width: compact() ? 48 : 64, aspectRatio: 1 }}>
          <ArtView src={p()?.image} radius={radius.art} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={[type.section, { numberOfLines: 1 }]}>{p()?.title ?? ""}</Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {[p()?.artist?.title ?? p()?.subtitle, p()?.album?.title].filter(Boolean).join("  ·  ")}
          </Text>
        </View>
        {nativeActive() && engineFormat() ? (
          <Text style={[type.mono, { color: ink.secondary }]}>
            {"SAMPLE AUDIO  ·  " + engineFormat()!.toUpperCase()}
          </Text>
        ) : null}
      </View>
      <View style={[center, { paddingHorizontal: inset(), paddingBottom: 22 }]}>
        <WaveformSeek style={{ width: "100%", maxWidth: 980 }} />
      </View>
    </View>
  );
}

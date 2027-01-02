import jetBrainsMono from "./assets/fonts/JetBrainsMono.ttf";
import {
  computed,
  fontScale,
  type MacOSProps,
  platform,
  reduceMotion as systemReduceMotion,
  signal,
  type TextStyle,
  untracked,
  type ViewStyle,
  windowSize,
} from "nsh";

export const accentPresets = {
  violet: {
    accent: "#c3aeff",
    primary: "#a888ff",
    onPrimary: "#18102e",
    selected: "#b599ff22",
    avatar: "#ecc7ff, #aa90f5",
  },
  blue: {
    accent: "#8fc7ff",
    primary: "#69afff",
    onPrimary: "#071b31",
    selected: "#69afff22",
    avatar: "#d0e7ff, #6aa9f1",
  },
  teal: {
    accent: "#8ce2d2",
    primary: "#56cbb7",
    onPrimary: "#062820",
    selected: "#56cbb722",
    avatar: "#b7f4e3, #57c8b3",
  },
  green: {
    accent: "#afe59d",
    primary: "#83cf70",
    onPrimary: "#10250d",
    selected: "#83cf7022",
    avatar: "#d0f4bd, #86cc72",
  },
  amber: {
    accent: "#ffd387",
    primary: "#f1b859",
    onPrimary: "#322000",
    selected: "#f1b85922",
    avatar: "#ffe6b7, #eab759",
  },
  rose: {
    accent: "#ffb6d2",
    primary: "#f48fb7",
    onPrimary: "#341224",
    selected: "#f48fb722",
    avatar: "#ffdaea, #ed90b7",
  },
  red: {
    accent: "#ffb4ad",
    primary: "#f58b82",
    onPrimary: "#34130f",
    selected: "#f58b8222",
    avatar: "#ffdbd3, #f58880",
  },
};

const surfaces = {
  dark: {
    page: "#0d0e13",
    nav: "#101116",
    surface: "#191b23",
    raised: "#22242d",
    text: "#faf9ff",
    secondary: "#cacbd5",
    muted: "#a1a2b1",
    track: "#ffffff36",
    glass: "#25252e",
    darkGlass: "#09090d",
    mutedGlass: "#161620",
    sidebar: "#101117",
    bar: "#101117",
  },
  midnight: {
    page: "#000000",
    nav: "#08090d",
    surface: "#111219",
    raised: "#1d1e27",
    text: "#f9f8ff",
    secondary: "#d0d1db",
    muted: "#a6a8bb",
    track: "#ffffff36",
    glass: "#1c1e27",
    darkGlass: "#000000",
    mutedGlass: "#0b0c13",
    sidebar: "#07080c",
    bar: "#08090d",
  },
  dim: {
    page: "#22232a",
    nav: "#282930",
    surface: "#2e3039",
    raised: "#393c46",
    text: "#fbfaff",
    secondary: "#d9d9e3",
    muted: "#b8bac8",
    track: "#494b55",
    glass: "#3d3f49",
    darkGlass: "#24252c",
    mutedGlass: "#30313a",
    sidebar: "#282930",
    bar: "#292a32",
  },
  light: {
    page: "#f6f5f8",
    nav: "#ffffff",
    surface: "#ffffff",
    raised: "#eceaf1",
    text: "#1a1920",
    secondary: "#3f3e49",
    muted: "#64636f",
    track: "#00000026",
    glass: "#e9e7ee",
    darkGlass: "#ffffff",
    mutedGlass: "#efedf3",
    sidebar: "#ffffff",
    bar: "#ffffff",
  },
};

/** On paper, the accent colors go deeper, so text in them stays easy to read. */
/** Dark, middle and light tone of a mix's cover. The same in every theme, as artwork is. */
export const mixPalettes = [
  { deep: "#1b0b3a", main: "#ff4f7b", light: "#ffe3b0" },
  { deep: "#04203a", main: "#1fb8c9", light: "#eafff2" },
  { deep: "#2a0c12", main: "#ff7a2f", light: "#fff0c9" },
  { deep: "#0c1445", main: "#6a5cff", light: "#ffd1ec" },
  { deep: "#08261c", main: "#2fc27a", light: "#f3ffb8" },
  { deep: "#2b0a33", main: "#d549d8", light: "#ffe1f7" },
  { deep: "#241404", main: "#eeb01f", light: "#fff7dc" },
  { deep: "#101820", main: "#5f8fb4", light: "#f1f6fa" },
];

const lightAccents: Record<keyof typeof accentPresets, { accent: string; primary: string }> = {
  violet: { accent: "#6240c8", primary: "#7650e0" },
  blue: { accent: "#1c62ae", primary: "#2674cb" },
  teal: { accent: "#0c6d5f", primary: "#0f7f6f" },
  green: { accent: "#347022", primary: "#3f8129" },
  amber: { accent: "#8a5a00", primary: "#986400" },
  rose: { accent: "#ad2f65", primary: "#c23a75" },
  red: { accent: "#b23a30", primary: "#c4463b" },
};

const cornersByStyle = {
  // An eased corner looks smaller than a round one of the same radius.
  squircle: { art: 13, card: 18, button: 12, round: 100 },
  rounded: { art: 10, card: 14, button: 10, round: 100 },
  square: { art: 2, card: 4, button: 3, round: 4 },
};

export type AccentPreset = keyof typeof accentPresets;
/** A preset, or any other color as `#rrggbb`. */
export type AccentName = AccentPreset | `#${string}`;
export const isAccent = (value: unknown): value is AccentName =>
  typeof value === "string" &&
  (Object.hasOwn(accentPresets, value) || /^#[0-9a-f]{6}$/.test(value));

const hex = (h: number, s: number, l: number) =>
  "#" + [0, 8, 4].map((n) => {
    const k = (n + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  }).join("");
/** The accent color for a hue in degrees. */
export const accentOfHue = (hue: number) => hex(hue, 0.8, 0.7) as AccentName;
/** The hue of a color as `#rrggbb`, in degrees. */
export function hueOf(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  const high = Math.max(r, g, b);
  const span = high - Math.min(r, g, b);
  if (!span) return 0;
  const sixth = high === r ? (g - b) / span : high === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return Math.round((sixth * 60 + 360) % 360);
}
/** How bright a hue looks. Blue looks darker than yellow at the same lightness. */
const glare = (hue: number) => {
  const color = hex(hue, 0.8, 0.5);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  return 0.3 * r + 0.59 * g + 0.11 * b;
};
/** How much color there is in `#rrggbb`, from 0 (grey) to 1. */
const vividness = (color: string) => {
  const parts = channels(color);
  const high = Math.max(...parts);
  return high ? 1 - Math.min(...parts) / high : 0;
};
/** The main colors of a picture that are colors, and no grey or near black. */
export const vividOf = (colors: readonly string[]) =>
  colors.filter((color) => vividness(color) >= 0.22 && Math.max(...channels(color)) >= 48);
/**
 * The colors of an accent, on dark and on light surfaces. Only the hue counts, so that text
 * stays readable. `strength` below 1 makes them paler.
 */
export function accentColors(name: AccentName, strength = 1) {
  if (!name.startsWith("#")) {
    return { dark: accentPresets[name as AccentPreset], paper: lightAccents[name as AccentPreset] };
  }
  const hue = hueOf(name);
  const bright = glare(hue);
  const primary = hex(hue, 0.82 * strength, 0.74 - bright * 0.12);
  return {
    dark: {
      accent: hex(hue, 0.9 * strength, 0.84 - bright * 0.08),
      primary,
      onPrimary: hex(hue, 0.5, 0.11),
      selected: primary + "22",
      avatar: hex(hue, 0.9, 0.86) + ", " + primary,
    },
    paper: {
      accent: hex(hue, 0.65 * strength, 0.44 - bright * 0.24),
      primary: hex(hue, 0.65 * strength, 0.49 - bright * 0.26),
    },
  };
}
export type SurfaceName = keyof typeof surfaces;
export type CornerShape = keyof typeof cornersByStyle;
export const cornerShapes = Object.keys(cornersByStyle) as CornerShape[];
/** What the account keeps. `squircles` tells the two rounded shapes apart. */
export type CornerName = Exclude<CornerShape, "squircle">;
export const appearanceChoices = {
  accent: Object.keys(accentPresets) as AccentPreset[],
  surface: Object.keys(surfaces) as SurfaceName[],
  corners: ["rounded", "square"] as CornerName[],
  motion: ["system", "reduced"] as const,
};

export const accent = signal<AccentName>("violet");
export const surface = signal<SurfaceName>("dark");
/** How much of the page shows through menus, dialogs and panes on this device, from 0
 * (solid) to 100. Undefined until someone chose. */
export const transparency = signal<number | undefined>(undefined);
export const defaultTransparency = 50;
/** The system asks for solid surfaces, which wins over the choice here. */
export const systemSolid = signal(false);
const clearness = computed(() => systemSolid() ? 0 : transparency() ?? defaultTransparency);
export const reduceTransparency = computed(() => clearness() === 0);
/** The player covers the window. Video and artwork there need the dark colors. */
const stage = signal<{ on: () => boolean }>({ on: () => false });
export const stageWhile = (on: () => boolean) => stage.set({ on });
/** The light surface is on screen. */
export const light = computed(() => surface() === "light" && !stage().on());
export const corners = signal<CornerName>("rounded");
/** Rounded corners ease into their edges, as on app icons. Kept on this device: apps before
 * 0.1.5 refuse all settings of an account that hold a corner they do not know. */
export const squircles = signal(true);
export const cornerShape = computed<CornerShape>(() =>
  corners() === "square" ? "square" : squircles() ? "squircle" : "rounded"
);
export function shapeCorners(shape: CornerShape) {
  corners.set(shape === "square" ? "square" : "rounded");
  if (shape !== "square") squircles.set(shape === "squircle");
}
/** The curve of a corner. A pill or a circle has no room to ease, and stays one. */
export const curve = () =>
  cornerShape() === "squircle" ? "continuous" as const : "circular" as const;
export const motion = signal<(typeof appearanceChoices.motion)[number]>("system");
export const reduceMotion = computed(() => motion() === "reduced" || systemReduceMotion());

/** Keep the token object stable. Read the current value when a binding uses a property. */
function live<T extends object>(read: () => T): T {
  const tokens = {} as T;
  for (const key of Object.keys(untracked(read)) as (keyof T)[]) {
    Object.defineProperty(tokens, key, { enumerable: true, get: () => read()[key] });
  }
  return tokens;
}

/** The three parts of `#rrggbb`, 0 to 255. */
export const channels = (color: string) =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
/** Quieter text gains contrast as panes get clearer, so that it can still be read there. */
function mutedOf(tone: { muted: string; secondary: string }) {
  const to = channels(tone.secondary);
  const share = clearness() / 200 + Math.max(0, clearness() - defaultTransparency) / 125;
  return "#" +
    channels(tone.muted).map((from, i) =>
      Math.round(from + (to[i] - from) * share).toString(16).padStart(2, "0")
    ).join("");
}
const palette = computed(() => {
  const paper = light();
  const toneName = surface() === "light" && !paper ? "dark" : surface();
  const tone = surfaces[toneName];
  const { dark, paper: deep } = accentColors(accent());
  const tint = paper
    ? {
      ...dark,
      ...deep,
      onPrimary: "#ffffff",
      selected: deep.primary + "1f",
    }
    : dark;
  const solid = reduceTransparency();
  const { page, nav } = tone;
  const muted = mutedOf(tone);
  const opacity = (color: string, alpha: string) => solid ? color : color + alpha;
  return {
    ...tone,
    muted,
    ...tint,
    onArtAccent: dark.accent,
    avatar: `linear-gradient(145deg, ${tint.avatar})`,
    // Text runs to about 60%. It stays readable there on a white picture too.
    shade:
      `linear-gradient(to right, ${page} 16%, ${page}e0 34%, ${page}b8 56%, ${page}40 78%, ${page}00 94%)`,
    fade: `linear-gradient(to bottom, ${page}00 45%, ${page}52 70%, ${page} 100%)`,
    narrowFade:
      `linear-gradient(to bottom, ${page}00 10%, ${page}9c 35%, ${page}de 54%, ${page} 78%)`,
    wash: `linear-gradient(to bottom, ${page}a3, ${page}e0 66%, ${page}f7)`,
    mix: toneName === "dark"
      ? "linear-gradient(155deg,#15112412 8%,#13121f66 50%,#101019c7)"
      : `linear-gradient(155deg,${page}12 8%,${page}66 50%,${nav}c7)`,
    ambientDim:
      `linear-gradient(to bottom, ${page}a3 0%, ${page}00 22%, ${page}26 39%, ${page}85 55%, ${page}a8 72%, ${page}c4 100%)`,
    ambientSide:
      `linear-gradient(to right, ${page}eb 0%, ${page}c9 32%, ${page}a1 48%, ${page}20 68%, ${page}00 80%)`,
    logoContrast: paper
      ? "drop-shadow(0px 0px 1px #00000099) drop-shadow(0px 1px 3px #00000066)"
      : "drop-shadow(0px 0px 1.3px #ffffffaa) drop-shadow(0px 2px 6px #000000a0)",
    /** The bars and side panels, over the window's blurred artwork. */
    frame: solid ? nav : page + "66",
    /** On the blurred artwork itself: a white cover must not turn a dark page gray. */
    backdropTone: paper ? "none" : "brightness(0.6) saturate(1.25)",
    /** In place of artwork: a trace of the accent color from two corners. */
    glow:
      `linear-gradient(135deg, ${tint.primary}2b 0%, ${page}00 42%, ${page}00 64%, ${tint.primary}1c 100%)`,
    /** Behind the chosen link of the side menu: the accent color, strongest at its bar. */
    chosen:
      `linear-gradient(to right, ${tint.accent}3d 0%, ${tint.accent}1a 55%, ${tint.accent}08 100%)`,
    /** Around the bar of the chosen link. */
    chosenGlow: `0 0 10px ${tint.accent}99`,
    /** The tile behind an icon of the side menu, plain and chosen. */
    tile: paper
      ? "linear-gradient(145deg, #00000012, #00000008)"
      : "linear-gradient(145deg, #ffffff1f, #ffffff0a)",
    tileChosen: `linear-gradient(145deg, ${tint.accent}52, ${tint.accent}1f)`,
    /** A line that runs out to the right. */
    ruleFade: paper
      ? "linear-gradient(to right, #00000026, #00000000)"
      : "linear-gradient(to right, #ffffff26, #ffffff00)",
    /** One lamp hangs above the app. What can be pressed catches it at its top edge. */
    sheen: paper
      ? "linear-gradient(to bottom, #ffffff99, #ffffff00)"
      : "linear-gradient(to bottom, #ffffff12, #ffffff00)",
    sheenPrimary: "linear-gradient(to bottom, #ffffff33, #ffffff00 60%, #0000000f)",
    raisedShadow: paper
      ? "inset 0 1px 0 #ffffffe6, 0 0 0 0.5px #1c1a331f, 0 1px 2px #1c1a3326, 0 2px 6px #1c1a3314"
      : "inset 0 1px 0 #ffffff21, 0 1px 2px #00000073, 0 3px 8px #0000003d",
    risenShadow: paper
      ? "inset 0 1px 0 #ffffff, 0 0 0 0.5px #1c1a332b, 0 2px 4px #1c1a3326, 0 6px 14px #1c1a3324"
      : "inset 0 1px 0 #ffffff33, 0 2px 4px #00000073, 0 7px 16px #00000059",
    pressedShadow: paper
      ? "inset 0 1px 3px #1c1a3333, 0 0 0 0.5px #1c1a331f, 0 0 0 #1c1a3300"
      : "inset 0 1px 3px #0000008c, 0 0 0 #00000000, 0 0 0 #00000000",
    /** Panels lie on the page as thin slabs. They are no buttons, so they hardly rise. */
    slabShadow: paper
      ? "inset 0 1px 0 #ffffffcc, 0 1px 2px #1c1a3314, 0 4px 14px #1c1a330d"
      : "inset 0 1px 0 #ffffff0d, 0 1px 2px #0000004d, 0 6px 18px #0000002e",
    /** Covers and posters, and the same under the pointer. */
    coverShadow: paper
      ? "0 1px 2px #1c1a3333, 0 4px 12px #1c1a3329"
      : "0 1px 3px #00000066, 0 5px 14px #0000004d",
    coverRisen: paper
      ? "0 3px 6px #1c1a3333, 0 14px 28px #1c1a3340"
      : "0 3px 8px #00000080, 0 16px 32px #00000099",
    /** The light at the edge of a picture. */
    coverEdge: "inset 0 1px 0 #ffffff2e, inset 0 0 0 0.5px #ffffff1a",
    /** The tiles behind the icons of the side menu. */
    tileShadow: paper
      ? "inset 0 1px 0 #ffffffb3, 0 1px 2px #1c1a3326"
      : "inset 0 1px 0 #ffffff1f, 0 1px 2px #00000066",
    tileGlow: `inset 0 1px 0 #ffffff40, 0 1px 3px #00000066, 0 2px 10px ${tint.primary}4d`,
    /** Fields and grooves lie a little below the page. */
    sunkenShadow: paper
      ? "inset 0 1px 2px #1c1a3326, inset 0 0 0 0.5px #1c1a3314"
      : "inset 0 1px 3px #0000008c, 0 1px 0 #ffffff0d",
    thumbShadow: paper ? "0 1px 3px #1c1a334d" : "0 1px 3px #00000099",
    /** Menus, dialogs and panels float above everything. */
    floatShadow: paper
      ? "inset 0 1px 0 #ffffffcc, 0 2px 8px #1c1a331f, 0 16px 44px #1c1a3333"
      : "inset 0 1px 0 #ffffff1f, 0 2px 8px #00000059, 0 18px 48px #0000008c",
    /** The same in a window of its own, which the system gives its shadow. */
    floatEdge: paper ? "inset 0 1px 0 #ffffffcc" : "inset 0 1px 0 #ffffff1f",
    rule: paper ? "#0000001a" : "#ffffff15",
    hover: paper ? "#0000000f" : "#ffffff16",
    ghost: paper ? "#0000000d" : "#ffffff14",
    gold: paper ? "#8a5f00" : "#ffd58d",
    good: paper ? "#1c7a3f" : "#7ddf9f",
    fair: paper ? "#8a5f00" : "#ffd58d",
    poor: paper ? "#b3322f" : "#f19494",
    /** Tinted backgrounds behind status badges and notices: good, fair, poor. */
    goodWash: paper ? "#1c7a3f1a" : "#7ddf9f1c",
    fairWash: paper ? "#c48a001f" : "#ffd58d1c",
    poorWash: paper ? "#b3322f17" : "#f194941f",
    artFallback: paper
      ? "linear-gradient(145deg, #ddd5f0, #e6e2ee 48%, #eceaf1)"
      : "linear-gradient(145deg, #39304d, #252336 48%, #181924)",
    glass: opacity(tone.glass, "da"),
    darkGlass: opacity(tone.darkGlass, "99"),
    mutedGlass: opacity(tone.mutedGlass, "a1"),
    sidebar: opacity(tone.sidebar, "c4"),
    bar: opacity(tone.bar, "f8"),
  };
});

// Menus, dialogs and panes let the page behind them show, blurred. The blur also
// narrows the page's range of brightness: its dark parts take about the pane's own
// tone, and its bright ones stop where the quietest text still has 4.5:1, down to 3:1
// at the clearest end. In the light theme the dark parts stop there instead.
type Pane = "menu" | "panel" | "dialog" | "bar";
const paneTone = { menu: "raised", panel: "raised", dialog: "surface", bar: "bar" } as const;
/** How much of its own tone a pane keeps: by default, and at its clearest. */
const paneTint: Record<Pane, { dark: [number, number]; paper: [number, number] }> = {
  menu: { dark: [0.46, 0.06], paper: [0.6, 0.08] },
  panel: { dark: [0.46, 0.06], paper: [0.6, 0.08] },
  dialog: { dark: [0.46, 0.06], paper: [0.52, 0.08] },
  bar: { dark: [0.46, 0.06], paper: [0.6, 0.08] },
};
/** Only macOS and the browser blur what lies behind. Elsewhere a pane is solid. */
const seesThrough = computed(() =>
  !reduceTransparency() && (platform.os === "macos" || platform.os === "web")
);
const luminance = (color: string) => {
  const [r, g, b] = channels(color).map((c) =>
    c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const gray = (light: number) =>
  255 * (light <= 0.0031 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055);
/** The pane's share of its own tone, and what the blur does to the page behind. */
export const paneGlass = computed(() => {
  const clear = clearness();
  const paper = light();
  const ground = palette();
  const quiet = luminance(ground.muted);
  // Beyond the default someone chose to see more, and quiet text may go down to 3:1.
  const beyond = Math.max(0, clear - defaultTransparency) / (100 - defaultTransparency);
  const ratio = 4.5 - 1.5 * beyond;
  // The gray that the quietest text still stands on.
  const limit = gray(paper ? (quiet + 0.05) * ratio - 0.05 : (quiet + 0.05) / ratio - 0.05);
  const blur = `blur(${Math.round(18 - 6 * beyond)}px)`;
  const of = (kind: Pane) => {
    const [normal, least] = paneTint[kind][paper ? "paper" : "dark"];
    const tint = clear <= 50
      ? 1 - (1 - normal) * clear / 50
      : normal + (least - normal) * (clear - 50) / 50;
    const own = channels(ground[paneTone[kind]]);
    const tone = paper ? Math.min(...own) : Math.max(...own);
    const behind = (limit - tone * tint) / (1 - tint);
    // What the page behind can be, from 0 to 1: under a dialog it is dimmed already.
    const [from, to] = paper ? [kind === "dialog" ? 0.6 : 0, 1] : [0, kind === "dialog" ? 0.43 : 1];
    const low = paper
      ? Math.max(0.5, Math.min(0.96, behind / 255))
      : tone * (0.65 - 0.3 * beyond) / 255;
    const high = paper ? 1 : Math.max(low, Math.min(to, behind / 255));
    // `contrast` turns around the middle gray, and `brightness` puts the ends in place.
    const slope = (high - low) / (to - from);
    const brightness = slope + 2 * (low - slope * from);
    const contrast = slope / brightness;
    return {
      tint: Math.round(tint * 255).toString(16).padStart(2, "0"),
      // The color comes back last: it leaves the brightness as it is.
      filter: `${blur} contrast(${contrast.toFixed(3)}) brightness(${
        brightness.toFixed(3)
      }) saturate(${(2 + clear / 50).toFixed(2)})`,
    };
  };
  return { menu: of("menu"), panel: of("panel"), dialog: of("dialog"), bar: of("bar") };
});
/** The surface of something over the page. `popup` is one that opens in a window
 * of its own on macOS: there `popupGlass` blurs instead. */
export function pane(kind: Pane, popup = false): ViewStyle {
  const tone = palette()[paneTone[kind]].slice(0, 7);
  const boxShadow = kind === "bar"
    ? undefined
    : popup && platform.os === "macos"
    ? palette().floatEdge
    : palette().floatShadow;
  if (!seesThrough()) return { backgroundColor: tone, backdropFilter: "none", boxShadow };
  const { tint, filter } = paneGlass()[kind];
  return {
    backgroundColor: tone + tint,
    boxShadow,
    backdropFilter: popup && platform.os === "macos" ? "none" : filter,
  };
}
/**
 * The surface of a sheet on a phone. It stands on a darkened page, which would turn clear glass
 * gray in the light theme and let the labels of the tabs show through.
 */
export function sheetPane(): ViewStyle {
  const glass = pane("dialog");
  const tone = String(glass.backgroundColor);
  if (tone.length <= 7) return glass;
  return { ...glass, backgroundColor: tone.slice(0, 7) + (light() ? "f7" : "e0") };
}
/** The system's blur for a popup's own window. */
export const popupGlass = (): MacOSProps | undefined =>
  seesThrough() && platform.os === "macos"
    ? { backdrop: { material: "menu", blending: "behindWindow", state: "active" } }
    : undefined;

export const ink = Object.assign(live(palette), {
  onArt: "#ffffff",
  /** Quieter text and a mark on artwork, the same in every theme. */
  onArtSoft: "#dcdce6",
  onArtGood: "#7ddf9f",
  /** Behind small marks on artwork. */
  artPill: "#09090d99",
  stage: "#07070a",
  clear: "#00000000",
  bottom: "linear-gradient(to bottom, #08080b00 34%, #08080bc9 100%)",
  /** Under a card's caption: darker where the title sits, so light covers and
   * printed cover text stay behind it. */
  caption: "linear-gradient(to bottom, #08080b00 36%, #08080b99 64%, #08080bf2 100%)",
  /** Behind a label on a card's art, such as "3 new": nearly solid, so the
   * cover's own printed title doesn't read through it. */
  badge: "#08080be0",
  /** Behind the controls of a playing video. Subtitles stand above it and stay white. */
  videoScrim: "linear-gradient(to bottom, #08080b00 0%, #08080b8c 22%, #08080bd9 100%)",
  bookFoil: "#ffe8b1",
  bookCloth: [
    "linear-gradient(150deg,#284860,#12233e)",
    "linear-gradient(150deg,#934138,#4d2032)",
    "linear-gradient(150deg,#644881,#241e40)",
    "linear-gradient(150deg,#335669,#12232b)",
    "linear-gradient(150deg,#b06a40,#602633)",
    "linear-gradient(150deg,#56496f,#2d1d39)",
    "linear-gradient(150deg,#445693,#232e54)",
  ],
  bookSpine: "linear-gradient(to right,#00000065,#ffffff25 35%,#00000040 80%,#00000000)",
});

/** The reader's page themes: the page, its text, quieter text, rules and links. */
export const paper = {
  dark: {
    page: "#0d0e13",
    text: "#e8e6ef",
    muted: "#a1a2b1",
    rule: "#ffffff15",
    // The page stays dark when the app is light, and so does the accent for it.
    get link() {
      return accentColors(accent()).dark.accent;
    },
    hover: "#ffffff10",
  },
  sepia: {
    page: "#f3e9d4",
    text: "#3a2e1f",
    muted: "#7a6a52",
    rule: "#3a2e1f22",
    link: "#8a4b14",
    hover: "#3a2e1f12",
  },
  light: {
    page: "#fbfaf7",
    text: "#1c1b21",
    muted: "#66656e",
    rule: "#1c1b211c",
    link: "#5b3fc4",
    hover: "#1c1b210f",
  },
};
export type PaperName = keyof typeof paper;
/** The reading typefaces: a book serif and the interface's sans. */
export const bookFonts = {
  serif: "'Iowan Old Style', 'New York', Georgia, serif",
  sans: "-apple-system, 'SF Pro Text', system-ui, sans-serif",
};

// One color per kind of library and of background work, the same in the
// sidebar, lists, cards and charts. Green, amber and red stay free for states.
const tints = {
  // These seven stand side by side in charts. In this order neighbors stay apart
  // for color-blind people too, so check the whole row before changing one.
  movies: ["#6c43c8", "#7661e2"],
  tv: ["#2e9af6", "#15609f"],
  anime: ["#c0538c", "#a21b64"],
  music: ["#22b499", "#099179"],
  music_videos: ["#e6d84f", "#5f5600"],
  books: ["#e9790f", "#bd7005"],
  audiobooks: ["#9536b6", "#9030ae"],
  scans: ["#62c2ee", "#17708f"],
  files: ["#93a7d6", "#4c6196"],
  matching: ["#a98dff", "#6841c4"],
  artwork: ["#ff93a8", "#b03a58"],
  waveform: ["#f3e673", "#817500"],
  loudness: ["#3fd0bf", "#0b7568"],
  analysis: ["#57d3e6", "#0d7285"],
  previews: ["#7aa0ff", "#3257b8"],
  markers: ["#d48bff", "#8a3ab5"],
  upkeep: ["#a3adc2", "#596579"],
  // What the server's computer does.
  processor: ["#62a8ff", "#1f62b5"],
  memory: ["#c58bff", "#7c3bb0"],
  reading: ["#35d0c0", "#0b7568"],
  streams: ["#ff8ab8", "#a83268"],
  answers: ["#f0a868", "#955012"],
  network: ["#8f9bff", "#4550b8"],
} satisfies Record<string, [dark: string, paper: string]>;
export type TintName = keyof typeof tints;
export const tint = (name: TintName) => tints[name][light() ? 1 : 0];
/** The soft background behind an icon in its color. */
export const tintWash = (name: TintName) => tint(name) + (light() ? "1c" : "26");

/** The font of headings and technical facts. macOS and iOS have the one that Heya is drawn with.
 * Windows and Linux have none that looks like it, so the app brings JetBrains Mono. */
const monoFont = platform.os === "windows" || platform.os === "linux"
  ? `'${jetBrainsMono}', 'Cascadia Mono', Consolas, 'DejaVu Sans Mono', monospace`
  : "'SF Mono', ui-monospace, Menlo, monospace";
export const type = live(computed(() => ({
  display: { fontSize: 46, fontWeight: 790, letterSpacing: -1.6, color: ink.text },
  page: { fontSize: 32, fontWeight: 740, letterSpacing: -0.8, color: ink.text },
  section: { fontSize: 22, fontWeight: 700, letterSpacing: -0.55, color: ink.text },
  title: { fontSize: 15, fontWeight: 620, letterSpacing: -0.2, color: ink.text },
  body: { fontSize: 15, lineHeight: 22, color: ink.secondary },
  label: { fontSize: 14, fontWeight: 600, color: ink.text },
  meta: { fontSize: 13, fontWeight: 480, color: ink.muted },
  eyebrow: { fontSize: 11, letterSpacing: 1.65, fontWeight: 720, color: ink.accent },
  time: { fontSize: 12, fontWeight: 590, color: ink.text, fontVariant: ["tabular-nums"] },
  mono: {
    fontFamily: monoFont,
    fontSize: 11,
    fontWeight: 560,
    letterSpacing: 1.3,
    color: ink.muted,
  },
  figure: {
    fontSize: 19,
    fontWeight: 700,
    letterSpacing: -0.4,
    color: ink.text,
    fontVariant: ["tabular-nums"],
  },
} satisfies Record<string, TextStyle>)));

export const radius = Object.assign(live(() => cornersByStyle[cornerShape()]), { swatch: 100 });
/** The radius of a corner with its shape: `style={{ ...rounding.card }}`. */
export const rounding = live(() => {
  const { art, card, button } = cornersByStyle[cornerShape()];
  const shaped = (borderRadius: number) => ({ borderRadius, borderCurve: curve() });
  return { art: shaped(art), card: shaped(card), button: shaped(button) };
});
/** How high something stands: a button, or the one main button of a page. */
export type Depth = "raised" | "primary";
const toned = (color: string) =>
  accentColors(color as AccentName, Math.min(1, Math.max(0.5, vividness(color) / 0.65)));
/** The colors of buttons: those of the theme, or those of a picture whose vivid colors are given. */
export function buttonTone(vivid: readonly string[] = []) {
  const paper = light();
  const color = vivid.at(0);
  const colors = color ? toned(color) : undefined;
  const own = paper ? colors?.paper : colors?.dark;
  const accent = own?.accent ?? ink.accent;
  const glow = own?.primary ?? ink.primary;
  // Colors that look alike count once, and a picture with fewer flows through the neighbors.
  const hue = hueOf(glow);
  const flow = [glow];
  for (
    const other of [
      ...vivid.slice(1),
      ...[42, -46, 84].map((by) => accentOfHue((hue + by + 360) % 360)),
    ]
  ) {
    const turn = hueOf(other);
    const apart = flow.every((one) => Math.abs((hueOf(one) - turn + 540) % 360 - 180) >= 28);
    if (flow.length < 3 && apart) flow.push(toned(other)[paper ? "paper" : "dark"].primary);
  }
  return paintedTone(
    accent,
    paper || !colors ? ink.onPrimary : colors.dark.onPrimary,
    flow,
    paper,
    !!own,
  );
}

/** Paint gradients and shadows from the same colors as the controls, including during a fade. */
export function paintedTone(
  accent: string,
  onPrimary: string,
  flow: string[],
  paper: boolean,
  tinted = true,
  fading = false,
) {
  const glow = flow[0];
  return {
    fading,
    /** The main button, and the text of a quiet or chosen one. */
    accent,
    onPrimary,
    selected: tinted ? glow + (paper ? "1f" : "22") : ink.selected,
    /** Three colors that run into each other. The sign of the main button is readable on each. */
    flow,
    /** The same under the pointer. */
    lit: glow + (paper ? "26" : "2b"),
    /** The light that a raised button gets under the pointer. */
    light: tinted ? glow + (paper ? "26" : "2b") : ink.hover,
    /** The text of a button without a surface. */
    quiet: tinted ? accent : ink.text,
    /** The light on a second button, with a breath of the color. */
    sheen: tinted
      ? `linear-gradient(to bottom, ${glow}${paper ? "2b" : "47"}, ${glow}${paper ? "17" : "24"})`
      : ink.sheen,
    shadow: `inset 0 1px 0 #ffffff70, 0 1px 2px #00000059, 0 4px 14px ${glow}4d`,
    /** What a big cover casts on the page: light of its own color, below a small shadow. */
    cast: tinted
      ? `0 2px 6px ${paper ? "#1c1a3333" : "#00000073"}, 0 22px 60px ${glow}${paper ? "59" : "66"}`
      : ink.coverRisen,
    risen: `inset 0 1px 0 #ffffff80, 0 2px 4px #00000059, 0 7px 22px ${glow}73`,
  };
}
export type ButtonTone = ReturnType<typeof buttonTone>;
/** For what can be pressed, and only for that: height says "press me". */
export const raised = (kind: Depth = "raised", tone: ButtonTone = buttonTone()): ViewStyle => ({
  backgroundImage: kind === "primary" ? ink.sheenPrimary : tone.sheen,
  boxShadow: kind === "primary" ? tone.shadow : ink.raisedShadow,
  // Shared OKLCH samples already have easing. A second transition would trail the cover.
  transitionProperty: tone.fading ? "transform" : "transform, box-shadow, background-color",
  transitionDuration: reduceMotion() ? 0 : 200,
});
/** For what has no surface of its own: its light fades in and out under the pointer. */
export const eases = (): ViewStyle => ({
  transitionProperty: "background-color, opacity, transform",
  transitionDuration: reduceMotion() ? 0 : 160,
});
/** Under the pointer. */
export const risen = (kind: Depth = "raised", tone: ButtonTone = buttonTone()): ViewStyle => ({
  boxShadow: kind === "primary" ? tone.risen : ink.risenShadow,
  ...(reduceMotion() ? {} : { transform: "translateY(-1px)" }),
});
/** While it is pressed. */
export const pressed = (): ViewStyle => ({
  boxShadow: ink.pressedShadow,
  opacity: 0.9,
  ...(reduceMotion() ? {} : { transform: "translateY(1px)" }),
});
/**
 * A row that scrolls sideways cuts off what stands out of it. This gives it room for the shadows
 * of its cards, and takes the same room back from the space around it.
 */
export const spill = {
  row: { marginTop: -14, marginBottom: -42 },
  content: { paddingTop: 14, paddingBottom: 42 },
} satisfies Record<string, ViewStyle>;
/** For panels, which lie on the page. */
export const slab = (): ViewStyle => ({ boxShadow: ink.slabShadow });
/** For fields and grooves, which lie a little below the page. */
export const sunken = (): ViewStyle => ({ boxShadow: ink.sunkenShadow });
export const row: ViewStyle = { flexDirection: "row", alignItems: "center" };
export const center: ViewStyle = { justifyContent: "center", alignItems: "center" };
export const fill: ViewStyle = { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 };
export const ring = computed<ViewStyle>(() => ({
  outlineColor: ink.accent,
  outlineWidth: 3,
  outlineOffset: 2,
  outlineStyle: "solid",
}));
/** The keyboard focus of a slider, on its thumb. */
export const thumbRing = () => "focus-visible:ring-3 focus-visible:ring-[" + ink.accent + "]";
export const width = () => windowSize().width;
/** A width in points that grows with enlarged text. */
const scaled = (points: number) => points * Math.max(1, fontScale());
export const compact = computed(() => width() < scaled(710));
/** A window so low that a banner has to give up room for its buttons to show. */
export const low = computed(() => windowSize().height < scaled(560));
/** A phone-width window: the main sections move to a tab bar at the bottom. */
export const phone = computed(() => width() < scaled(600));
/**
 * The one rule for the phone layout: a phone, upright or on its side, or a browser as narrow as one. A narrow window of
 * the desktop apps keeps their own bars, which hold the window's buttons.
 */
export const handheld = computed(() =>
  ["web", "ios", "android"].includes(platform.os) &&
  (phone() || (platform.idiom === "phone" && low()))
);
/** The size of the text in a field. An iPhone zooms into a page whose fields have less than 16. */
export const fieldText = (size: number) => handheld() ? 16 : size;
/** How wide a cover stands in the middle of its page on a phone, upright or on its side. */
export const phoneCover = () =>
  Math.round(Math.min(280, windowSize().width * 0.62, windowSize().height * 0.5));
/** The slim bar above the pages on a phone. */
export const phoneBarHeight = 52;
/** Between a phone and a desktop window. The sidebar is narrower here. */
export const tablet = computed(() => !phone() && width() < scaled(1100));
/** The ten-foot layout that someone chose. A TV device always uses it. */
export const tvLayout = signal(false);
/** Larger text and targets, wider margins, and arrow keys that move the focus. */
export const tv = computed(() => platform.idiom === "tv" || tvLayout());
/** The text size the ten-foot layout multiplies the chosen size by. */
export const tvTextScale = 1.4;
/** Windows and Linux have the application menu behind a button in the window's own bar. */
export const menuInBar = platform.os === "windows" || platform.os === "linux";
/** Someone hid the sidebar (View › Hide Sidebar or the bar's sidebar button). */
export const sidebarHidden = signal(false);
export const inset = computed(() =>
  tv()
    ? Math.max(48, Math.round(width() * 0.05))
    : Math.min(76, Math.max(18, Math.round(width() * 0.039)))
);
export const gap = computed(() => (tv() ? 26 : compact() ? 13 : 18));
export const barHeight = 62;
/** The section tabs leave the top row for a row of their own. */
export const splitBar = computed(() => width() < scaled(menuInBar ? 1150 : 1210));
/** The widths someone gave the side menu and the panel beside the pages, on this device. */
export const widths = signal<{ side?: number; panel?: number }>({});
export const usualPanel = 360;
/** Names stay readable, and the page keeps the larger part. */
export const limitWidth = {
  side: (chosen: number) => Math.round(Math.max(170, Math.min(420, width() * 0.35, chosen))),
  panel: (chosen: number) => {
    const room = width() - 710 * Math.max(1, fontScale());
    return Math.round(Math.max(280, Math.min(720, Math.max(usualPanel, room), chosen)));
  },
};
export const sideWidth = () => {
  if (compact() || handheld() || sidebarHidden()) return 0;
  if (tv()) return 290;
  const chosen = widths().side;
  return chosen ? limitWidth.side(chosen) : width() > 1100 ? 224 : 185;
};
/** The panel with the queue or the lyrics. */
export const panelWidth = () => limitWidth.panel(widths().panel ?? usualPanel);
/**
 * The edge that is being dragged. Only the column itself follows each step. The pages count
 * their columns and cards from `widths`, which changes when the pointer lets go.
 */
export const dragged = signal<{ of: "side" | "panel"; width: number } | undefined>(undefined);
const shown = (of: "side" | "panel", settled: () => number) => () => {
  const now = dragged();
  return now?.of === of ? now.width : settled();
};
export const shownSide = shown("side", sideWidth);
export const shownPanel = shown("panel", panelWidth);
let beside = () => 0;
/** Names the width of the panel that stands beside every page, such as the queue. */
export const standsBeside = (panel: () => number) => {
  beside = panel;
};
/** The window without the panel beside the page. */
export const roomWidth = () => width() - beside();
/** The room of a page beside the sidebar. */
export const mainWidth = () => roomWidth() - sideWidth();
/** The width of the facts column at the right of a title's page. */
export const factsWidth = () => (width() >= 1280 ? 380 : 330);
/** The heading of a page named by its content. A long name steps down in size, so it stays on a few lines. */
/** Keeps a text inside its column, also when one word is longer than the line. */
export const within = { maxWidth: "100%" } as const;
export const headline = (name: string, narrow: TextStyle = type.section): TextStyle[] => {
  const wide = !compact();
  const base = wide ? type.display : narrow;
  if (name.length <= 50) return [base, within];
  return [base, within, {
    fontSize: name.length <= 90 ? (wide ? 34 : 20) : wide ? 26 : 18,
    letterSpacing: -0.6,
  }];
};
/** Cards and grid tiles grow in the TV layout, so a row holds fewer. */
const tileScale = () => (tv() ? 1.45 : 1);
export const cardWidth = (size: number, square = false) =>
  tileWidth(
    size - inset() * 2,
    compact() ? 2.45 : Math.max(3, Math.round(size / ((square ? 205 : 184) * tileScale()))),
  );
export function columns(size: number, ideal: number) {
  return Math.max(2, Math.floor((size + gap()) / (ideal * tileScale() + gap())));
}
export function tileWidth(size: number, count: number) {
  return Math.floor((size - (count - 1) * gap()) / count);
}

/** Room at the sides, clear of the notch and round corners of a phone that lies on its side. */
export const sideInsets = (room = 0): ViewStyle =>
  handheld()
    ? {
      paddingLeft: `calc(env(safe-area-inset-left) + ${room}px)`,
      paddingRight: `calc(env(safe-area-inset-right) + ${room}px)`,
    }
    : { paddingHorizontal: room };

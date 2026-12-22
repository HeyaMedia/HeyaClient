import {
  computed,
  fontScale,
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
};

const cornersByStyle = {
  rounded: { art: 10, card: 14, button: 10, round: 100 },
  square: { art: 2, card: 4, button: 3, round: 4 },
};

export type AccentName = keyof typeof accentPresets;
export type SurfaceName = keyof typeof surfaces;
export type CornerName = keyof typeof cornersByStyle;
export const appearanceChoices = {
  accent: Object.keys(accentPresets) as AccentName[],
  surface: Object.keys(surfaces) as SurfaceName[],
  corners: Object.keys(cornersByStyle) as CornerName[],
  motion: ["system", "reduced"] as const,
};

export const accent = signal<AccentName>("violet");
export const surface = signal<SurfaceName>("dark");
export const reduceTransparency = signal(false);
export const corners = signal<CornerName>("rounded");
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

const palette = computed(() => {
  const toneName = surface();
  const tone = surfaces[toneName];
  const tint = accentPresets[accent()];
  const solid = reduceTransparency();
  const { page, nav } = tone;
  const opacity = (color: string, alpha: string) => solid ? color : color + alpha;
  return {
    ...tone,
    ...tint,
    avatar: `linear-gradient(145deg, ${tint.avatar})`,
    shade: `linear-gradient(to right, ${page} 16%, ${page}bf 30%, ${page}40 53%, ${page}00 78%)`,
    fade: `linear-gradient(to bottom, ${page}00 45%, ${page}52 70%, ${page} 100%)`,
    narrowFade:
      `linear-gradient(to bottom, ${page}00 10%, ${page}9c 35%, ${page}de 54%, ${page} 78%)`,
    wash: `linear-gradient(to bottom, ${page}a3, ${page}e0 66%, ${page}f7)`,
    mix: toneName === "dark"
      ? "linear-gradient(155deg,#15112412 8%,#13121f66 50%,#101019c7)"
      : `linear-gradient(155deg,${page}12 8%,${page}66 50%,${nav}c7)`,
    ambientDim:
      `linear-gradient(to bottom, ${page}a3 0%, ${page}00 22%, ${page}26 39%, ${page}99 55%, ${page}c9 72%, ${page}e8 100%)`,
    ambientSide:
      `linear-gradient(to right, ${page}eb 0%, ${page}c9 32%, ${page}a1 48%, ${page}20 68%, ${page}00 80%)`,
    logoContrast: "drop-shadow(0px 0px 1.3px #ffffffaa) drop-shadow(0px 2px 6px #000000a0)",
    /** The bars and side panels, over the window's blurred artwork. */
    frame: solid ? nav : page + "66",
    /** Over the blurred artwork, so text on it stays easy to read. */
    backdrop: page + "b4",
    /** In place of artwork: a trace of the accent color from two corners. */
    glow:
      `linear-gradient(135deg, ${tint.primary}2b 0%, ${page}00 42%, ${page}00 64%, ${tint.primary}1c 100%)`,
    glass: opacity(tone.glass, "da"),
    darkGlass: opacity(tone.darkGlass, "99"),
    mutedGlass: opacity(tone.mutedGlass, "a1"),
    sidebar: opacity(tone.sidebar, "c4"),
    bar: opacity(tone.bar, "f8"),
  };
});

export const ink = Object.assign(live(palette), {
  rule: "#ffffff15",
  hover: "#ffffff16",
  onArt: "#ffffff",
  stage: "#07070a",
  clear: "#00000000",
  bottom: "linear-gradient(to bottom, #08080b00 34%, #08080bc9 100%)",
  /** Under a card's caption: darker where the title sits, so light covers and
   * printed cover text stay behind it. */
  caption: "linear-gradient(to bottom, #08080b00 36%, #08080b99 64%, #08080bf2 100%)",
  /** Behind a label on a card's art, such as "3 new": nearly solid, so the
   * cover's own printed title doesn't read through it. */
  badge: "#08080be0",
  /** Over playing video: dark only behind the controls, so subtitles stay clear. */
  videoScrim: "linear-gradient(to bottom, #08080b00 74%, #08080ba8 100%)",
  gold: "#ffd58d",
  good: "#7ddf9f",
  fair: "#ffd58d",
  poor: "#f19494",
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
  artFallback: "linear-gradient(145deg, #39304d, #252336 48%, #181924)",
  ambientMask: "linear-gradient(to bottom, #000000 0%, #000000 38%, #00000000 60%)",
  ghost: "#ffffff14",
  /** Tinted backgrounds behind status badges and notices: good, fair, poor. */
  goodWash: "#7ddf9f1c",
  fairWash: "#ffd58d1c",
  poorWash: "#f194941f",
});

/** The reader's page themes: the page, its text, quieter text, rules and links. */
export const paper = {
  dark: {
    page: "#0d0e13",
    text: "#e8e6ef",
    muted: "#a1a2b1",
    rule: "#ffffff15",
    get link() {
      return ink.accent;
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
    fontFamily: "'SF Mono', ui-monospace, Menlo, monospace",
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

export const radius = Object.assign(live(() => cornersByStyle[corners()]), { swatch: 100 });
export const row: ViewStyle = { flexDirection: "row", alignItems: "center" };
export const center: ViewStyle = { justifyContent: "center", alignItems: "center" };
export const fill: ViewStyle = { position: "absolute", top: 0, bottom: 0, left: 0, right: 0 };
export const ring = computed<ViewStyle>(() => ({
  outlineColor: ink.accent,
  outlineWidth: 3,
  outlineOffset: 2,
  outlineStyle: "solid",
}));
export const width = () => windowSize().width;
/** A width in points that grows with enlarged text. */
const scaled = (points: number) => points * Math.max(1, fontScale());
export const compact = computed(() => width() < scaled(710));
/** A phone-width window: the main sections move to a tab bar at the bottom. */
export const phone = computed(() => width() < scaled(600));
/** Between a phone and a desktop window. The sidebar is narrower here. */
export const tablet = computed(() => !phone() && width() < scaled(1100));
/** The ten-foot layout that someone chose. A TV device always uses it. */
export const tvLayout = signal(false);
/** Larger text and targets, wider margins, and arrow keys that move the focus. */
export const tv = computed(() => platform.idiom === "tv" || tvLayout());
/** The text size the ten-foot layout multiplies the chosen size by. */
export const tvTextScale = 1.4;
/** Windows and Linux show the application menu in the window's own bar. */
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
/** The section tabs leave the top row for a row of their own. On Windows and Linux the menus fold into one button beside the tabs (shell/Bar.tsx). */
export const splitBar = computed(() => width() < scaled(menuInBar ? 1150 : 1210));
export const sideWidth =
  () => (compact() || sidebarHidden() ? 0 : tv() ? 290 : width() > 1100 ? 224 : 185);
export const mainWidth = () => width() - sideWidth();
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

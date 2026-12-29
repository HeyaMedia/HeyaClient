// The settings pages for this app: appearance, Home rows, playback and
// music, reading defaults, keyboard shortcuts, and this device. Each one
// changes a signal the app reads; `prefs.ts` keeps them across launches.
import {
  batch,
  cleanup,
  computed,
  platform,
  type Signal,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { Slider } from "nsh/base";
import { BookFile, SongStore, Video } from "heya-native";
import { Audio, inBrowser } from "../../player/audio";
import { type HomeBanner, homeBanners, isSubtitleStyle, subtitleStyles } from "../../api/profile";
import {
  ambient,
  audioLanguage,
  autoplay,
  backdropBlur,
  backdropDarkest,
  backdropDefaults,
  backdropLightest,
  backdropShown,
  bannerHeight,
  bannerHeights,
  bannerTrailer,
  choosePlaybackLanguage,
  compactGrid,
  skipIntros,
  skipPreviews,
  subtitleFormat,
  type SubtitleKind,
  subtitles,
  subtitlesForeignOnly,
} from "../../store";
import {
  homeBanner,
  homeRows,
  musicBitrates,
  musicQuality,
  pictureLimit,
  pictureLimits,
  shownSubtitleStyle,
  songNotices,
  songsAhead,
  songSpace,
  subtitleSize,
  subtitleStyle,
  textScale,
} from "../../preferences";
import {
  fit,
  flow,
  leading,
  leadings,
  paperName,
  spread,
  textSize,
  textSizes,
  typeface,
} from "../../components/reader/settings";
import {
  accent,
  accentColors,
  accentOfHue,
  type AccentPreset,
  accentPresets,
  appearanceChoices,
  bookFonts,
  compact,
  cornerShape,
  cornerShapes,
  curve,
  defaultTransparency,
  hueOf,
  ink,
  inset,
  light,
  motion,
  pane,
  paper,
  type PaperName,
  radius,
  ring,
  rounding,
  row,
  shapeCorners,
  surface,
  systemSolid,
  thumbRing,
  transparency,
  tvLayout,
  type,
} from "../../theme";
import { Button, Circle, Progress } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { Compare, SoundControls } from "../../components/Sound";
import { describe, server, sessionVersion } from "../../api/client";
import { preferenceCode } from "../../api/play";
import {
  languageRules,
  loadLanguageRules,
  type RuleTarget,
  setLanguageRule,
  videoLibraries,
} from "../../api/languages";
import { confirmation, Pick } from "../admin/parts";
import { LanguagePicks, useLanguageChoices } from "../../components/LanguagePicks";
import {
  Choice,
  divided,
  Group,
  Keys,
  Knob,
  Label,
  Row,
  Setting,
  Swatches,
  SwitchChoice,
  Value,
} from "./controls";
import { DiscordGroup } from "./DiscordSettings";
import { resetSettings, songsAheadChoices, songSpaceChoices } from "./prefs";
import { bytes } from "../admin/format";
import { isAvailable } from "nsh/desktop";
import { capitals, later, plural, said, shownLanguage, t, tx } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { chooseLanguage, chosenLanguage } from "../../i18n/choice";
import { type Language, languages } from "../../i18n/rules";
import { allowSongNotices } from "../../player/SongNotices";
import { VersionRows } from "./Updates";
import { podcastNotices } from "../../api/podcastNotices";
import { notify } from "../../components/Toast";

function Column(p: { children: import("nsh").JSX.Element }) {
  return (
    <View style={{ paddingHorizontal: inset() }}>
      <View style={{ gap: 28, maxWidth: 760 }}>{p.children}</View>
    </View>
  );
}
/** "native audio needs the desktop app" reads as a sentence in a row. */
/** The choices that are stored by a word of their own. */
const choiceNames: Record<string, string> = {
  violet: later("Violet"),
  blue: later("Blue"),
  teal: later("Teal"),
  green: later("Green"),
  amber: later("Amber"),
  rose: later("Rose"),
  red: later("Red"),
  dark: later("Dark"),
  midnight: later("Midnight"),
  dim: later("Dim"),
  light: later("Light"),
  squircle: later("Squircle"),
  rounded: later("Rounded"),
  square: later("Square"),
  low: later("Low"),
  normal: later("Normal"),
  tall: later("Tall"),
};
/** The name of a choice. It is a key, and `said` shows it in the chosen language. */
const sentence = (text: string) =>
  choiceNames[text] ?? text.charAt(0).toUpperCase() + text.slice(1);

const scales: [string, number][] = [
  [later("System"), 0],
  ["90%", 0.9],
  ["100%", 1],
  ["115%", 1.15],
  ["130%", 1.3],
];

const swatches = () =>
  appearanceChoices.accent.map((id) => ({
    id,
    label: said(sentence(id)),
    color: accentPresets[id].accent,
    check: accentPresets[id].onPrimary,
  }));

function AppearancePreview() {
  const progress = signal(42);
  return (
    <View
      testID="appearance-preview"
      style={[
        row,
        {
          gap: compact() ? 14 : 22,
          padding: compact() ? 14 : 18,
          ...rounding.card,
          borderWidth: 1,
          borderColor: ink.rule,
          backgroundColor: ink.page,
        },
      ]}
    >
      <View style={{ width: compact() ? 68 : 100, height: compact() ? 102 : 150, flexShrink: 0 }}>
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            ...rounding.art,
            backgroundImage: "linear-gradient(160deg, #f0a34a 0%, #a4483f 55%, #2c1a33 100%)",
          }}
        >
          <Icon name="movie" size={compact() ? 24 : 34} color="#ffffff" />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 9 }}>
        <Text style={type.eyebrow}>{capitals(t("Live preview"))}</Text>
        <Text style={compact() ? type.title : type.section}>{t("Harbor Lights")}</Text>
        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Text
            style={[type.meta, {
              color: ink.accent,
              backgroundColor: ink.selected,
              borderRadius: radius.round,
              padding: 5,
            }]}
          >
            {t("Movie")}
          </Text>
          <Text
            style={[type.meta, {
              backgroundColor: ink.glass,
              borderRadius: radius.round,
              padding: 5,
            }]}
          >
            4K
          </Text>
        </View>
        <View style={[row, { gap: 10, maxWidth: 300 }]}>
          <View style={{ flex: 1 }}>
            <Progress fraction={progress() / 100} />
          </View>
          <Text style={type.time}>{progress()}%</Text>
        </View>
        <View style={{ alignSelf: "flex-start" }}>
          <Button
            small
            primary
            id="appearance-preview-action"
            icon={progress() === 100 ? "restart" : "next"}
            label={progress() === 100 ? t("Restart preview") : t("Skip ahead")}
            press={() => progress.update((value) => value === 100 ? 0 : Math.min(100, value + 25))}
          />
        </View>
      </View>
    </View>
  );
}

const customAccent = computed(() => accent().startsWith("#"));
/** The hue of the listener's own color, or of the preset it would start from. */
const hue = computed(() => {
  const name = accent();
  return hueOf(name.startsWith("#") ? name : accentPresets[name as AccentPreset].primary);
});
const ownAccent = computed(() => accentColors(accentOfHue(hue())).dark);
const spectrum = "linear-gradient(to right, " +
  Array.from({ length: 13 }, (_, i) => accentOfHue((i * 30) % 360)).join(", ") + ")";

function HuePicker() {
  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 16 }}>
      <Slider
        testID="accent-hue"
        accessibilityLabel={t("Accent color hue")}
        style={{ height: 36, maxWidth: 460 }}
        min={0}
        max={359}
        step={1}
        value={hue()}
        onChange={(e) => {
          if (typeof e.value === "number") accent.set(accentOfHue(Math.round(e.value)));
        }}
        trackStyle={{ height: 36, justifyContent: "center" }}
        indicatorStyle={{
          height: 12,
          borderRadius: 6,
          borderCurve: curve(),
          backgroundImage: spectrum,
        }}
        rangeStyle={{ backgroundColor: ink.clear }}
        thumbStyle={{
          boxShadow: ink.thumbShadow,
          width: 22,
          height: 22,
          borderRadius: 11,
          borderCurve: curve(),
          borderWidth: 3,
          borderColor: "#ffffff",
          backgroundColor: ink.primary,
        }}
        thumbClass={thumbRing()}
      />
    </View>
  );
}

const transparencySteps = (): [string, number][] => [
  [t("Solid"), 0],
  [t("Default"), defaultTransparency],
  [t("Clearest"), 100],
];
/** A pane over a colorful picture, and how much of the picture shows through it. */
function TransparencyPicker() {
  const value = () => systemSolid() ? 0 : transparency() ?? defaultTransparency;
  let pressedAt = 0;
  let changed = false;
  return (
    <View
      style={[divided, {
        paddingHorizontal: 18,
        paddingVertical: 16,
        gap: 18,
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
      }]}
    >
      <View style={{ flexGrow: 1, flexBasis: 260, gap: 10 }}>
        <Label
          name={t("Transparency")}
          description={systemSolid()
            ? t("Reduce transparency is on in macOS, so menus and panes are solid.")
            : t(
              "How much of the page shows through menus, dialogs and panes on this device. Solid also removes it from bars and sidebars.",
            )}
        />
        <Slider
          testID="transparency"
          accessibilityLabel={t("Transparency")}
          disabled={systemSolid()}
          style={{ height: 32, maxWidth: 460 }}
          min={0}
          max={100}
          step={5}
          value={value()}
          onChange={(e) => {
            if (typeof e.value !== "number") return;
            changed = true;
            transparency.set(e.value);
          }}
          onChangeEnd={() => {
            // The second click of a double click stays where the first one was.
            const now = Date.now();
            if (!changed && now - pressedAt < 400) transparency.set(defaultTransparency);
            changed = false;
            pressedAt = now;
          }}
          trackStyle={{ height: 32, justifyContent: "center" }}
          indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: ink.track }}
          rangeStyle={{ backgroundColor: ink.primary, borderRadius: 3 }}
          thumbStyle={{
            boxShadow: ink.thumbShadow,
            width: 18,
            height: 18,
            borderRadius: 9,
            borderCurve: curve(),
            backgroundColor: ink.text,
          }}
          thumbClass={thumbRing()}
        />
        <View style={[row, { maxWidth: 460, justifyContent: "space-between" }]}>
          <Each of={transparencySteps()}>
            {(step) => (
              <Button
                small
                quiet
                id={"transparency-" + step()[1]}
                label={step()[0]}
                selected={value() === step()[1]}
                disabled={systemSolid()}
                press={() => transparency.set(step()[1])}
              />
            )}
          </Each>
        </View>
      </View>
      <View
        testID="transparency-sample"
        style={{
          width: 230,
          height: 132,
          ...rounding.card,
          overflow: "hidden",
          backgroundImage:
            "linear-gradient(120deg, #ffffff 0%, #ffcf5c 22%, #ff5d6c 45%, #7a4bff 68%, #17c3b2 100%)",
          justifyContent: "center",
          paddingHorizontal: 24,
        }}
      >
        <View
          style={{
            ...pane("menu"),
            ...rounding.card,
            borderWidth: 1,
            borderColor: ink.rule,
            padding: 14,
            gap: 5,
          }}
        >
          <Text style={type.label}>{t("Add to queue")}</Text>
          <Text style={type.meta}>{t("12 songs, 48 min")}</Text>
        </View>
      </View>
    </View>
  );
}

/** One property of the picture behind the pages. The page shows the change at once. */
function BackdropSlider(p: {
  id: string;
  name: string;
  description: string;
  /** What the two ends of the slider mean. */
  ends: [string, string];
  state: Signal<number>;
  usual: number;
  /** The other limit, which moves along when this one passes it. */
  pushes?: { state: Signal<number>; up: boolean };
}) {
  const set = (value: number) =>
    batch(() => {
      p.state.set(value);
      const other = p.pushes;
      if (other && (other.up ? other.state() < value : other.state() > value)) {
        other.state.set(value);
      }
    });
  return (
    <View style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 10 }]}>
      <View style={[row, { gap: 12, maxWidth: 560 }]}>
        <View style={{ flex: 1 }}>
          <Label name={p.name} description={p.description} />
        </View>
        {p.state() !== p.usual
          ? (
            <Button
              small
              quiet
              id={p.id + "-reset"}
              label={t("Reset")}
              about={p.name}
              press={() => set(p.usual)}
            />
          )
          : null}
      </View>
      <Slider
        testID={p.id}
        accessibilityLabel={p.name}
        style={{ height: 32, maxWidth: 460 }}
        min={0}
        max={100}
        step={5}
        value={p.state()}
        onChange={(e) => {
          if (typeof e.value === "number") set(e.value);
        }}
        trackStyle={{ height: 32, justifyContent: "center" }}
        indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: ink.track }}
        rangeStyle={{ backgroundColor: ink.primary, borderRadius: 3 }}
        thumbStyle={{
          boxShadow: ink.thumbShadow,
          width: 18,
          height: 18,
          borderRadius: 9,
          borderCurve: curve(),
          backgroundColor: ink.text,
        }}
        thumbClass={thumbRing()}
      />
      <View style={[row, { maxWidth: 460, justifyContent: "space-between" }]}>
        <Text style={type.meta}>{p.ends[0]}</Text>
        <Text style={type.meta}>{p.ends[1]}</Text>
      </View>
    </View>
  );
}

/** Each language under its own name, so a person finds it in any language. */
function LanguageSetting() {
  const names = () => [
    { id: "system", label: t("Same as this device") },
    { id: "en", label: "English" },
    ...Object.entries(languages).map(([id, { name }]) => ({ id, label: name })),
  ];
  const chosen = () => chosenLanguage() ?? "system";
  return (
    <Group title={t("Language")}>
      <Row
        name={t("Language")}
        description={t(
          "The language of menus and messages on this device. Each library has its own language for titles and descriptions.",
        )}
      >
        {/* For someone who lands in a language they cannot read. */}
        {shownLanguage() === "en" ? null : (
          <Button
            small
            id="language-english"
            label="English"
            press={() => void chooseLanguage("en")}
          />
        )}
        <Pick
          id="program-language"
          label={t("Language")}
          value={names().find((l) => l.id === chosen())?.label ?? chosen()}
          items={names().map((l) => ({ ...l, checked: l.id === chosen() }))}
          choose={(id) => void chooseLanguage(id === "system" ? undefined : id as Language | "en")}
        />
      </Row>
    </Group>
  );
}

export function AppearanceSettings() {
  return (
    <Column>
      <AppearancePreview />
      <LanguageSetting />
      <Group title={t("Theme")}>
        <Swatches
          name={t("Accent color")}
          options={[
            ...swatches(),
            {
              id: "custom" as const,
              label: t("Your own"),
              color: ownAccent().accent,
              check: ownAccent().onPrimary,
            },
          ]}
          value={customAccent() ? "custom" : accent() as AccentPreset}
          choose={(id) => accent.set(id === "custom" ? accentOfHue(untracked(hue)) : id)}
        />
        {customAccent() ? <HuePicker /> : null}
        <Choice
          id="surface"
          name={t("Color theme")}
          description={t(
            "Midnight uses pure black, Dim a softer gray. Light puts dark text on white.",
          )}
          options={appearanceChoices.surface.map(sentence)}
          value={sentence(surface())}
          choose={(label) =>
            surface.set(
              appearanceChoices.surface.find((value) => sentence(value) === label) ?? "dark",
            )}
        />
        <Choice
          id="corners"
          name={t("Corners")}
          description={t(
            "Applies to cards and controls. Squircle corners ease into the edges, as on app icons.",
          )}
          options={cornerShapes.map(sentence)}
          value={sentence(cornerShape())}
          choose={(label) =>
            shapeCorners(cornerShapes.find((value) => sentence(value) === label) ?? "squircle")}
        />
        <TransparencyPicker />
        <SwitchChoice
          id="reduce-motion"
          name={t("Reduce motion")}
          description={t("Always reduce motion. When off, follow the system setting.")}
          checked={motion() === "reduced"}
          change={(checked) => motion.set(checked ? "reduced" : "system")}
        />
      </Group>
      <Group title={t("Display")}>
        <Setting
          id="Background picture"
          name={t("Background picture")}
          description={t(
            "A picture behind every page. It is sharp behind a header, and blurred below it.",
          )}
          state={ambient}
        />
        {ambient()
          ? (
            <>
              <BackdropSlider
                id="backdrop-blur"
                name={t("Background blur")}
                description={t("At 0 the picture stays sharp behind every page.")}
                ends={[t("Off"), t("Soft")]}
                state={backdropBlur}
                usual={backdropDefaults.blur}
              />
              <BackdropSlider
                id="backdrop-shown"
                name={t("Background strength")}
                description={t(
                  "How much of the picture shows behind the pages and after you scroll.",
                )}
                ends={[t("Hidden"), t("Strong")]}
                state={backdropShown}
                usual={backdropDefaults.shown}
              />
              {light() ? null : (
                <>
                  <BackdropSlider
                    id="backdrop-lightest"
                    name={t("Lightest background")}
                    description={t(
                      "No part of the background gets lighter than this, however bright the picture is.",
                    )}
                    ends={[
                      tx("the darkest background", "Black"),
                      tx("the lightest background", "White"),
                    ]}
                    state={backdropLightest}
                    usual={backdropDefaults.lightest}
                    pushes={{ state: backdropDarkest, up: false }}
                  />
                  <BackdropSlider
                    id="backdrop-darkest"
                    name={t("Darkest background")}
                    description={t(
                      "Lifts dark pictures, so that they do not disappear into the page.",
                    )}
                    ends={[
                      tx("the darkest background", "Black"),
                      tx("the lightest background", "White"),
                    ]}
                    state={backdropDarkest}
                    usual={backdropDefaults.darkest}
                    pushes={{ state: backdropLightest, up: true }}
                  />
                </>
              )}
            </>
          )
          : null}
        <Setting
          id="Compact grid"
          name={t("Compact grid")}
          description={t("Fit more titles in each row.")}
          state={compactGrid}
        />
        <Setting
          id="tv-layout"
          name={t("TV layout")}
          description={t(
            "Larger text and controls for a screen across the room. The arrow keys move between items.",
          )}
          state={tvLayout}
        />
        <Choice
          id="text-size"
          name={t("Text size")}
          description={t("Scale all text in the app. System follows the size set on this device.")}
          options={scales.map((s) => s[0])}
          value={scales.find((s) => s[1] === textScale())?.[0] ?? "System"}
          choose={(v) => textScale.set(scales.find((s) => s[0] === v)?.[1] ?? 0)}
        />
      </Group>
    </Column>
  );
}

const rowNames: Record<string, string> = {
  watching: later("Continue watching"),
  "for-you": later("For you"),
  movies: later("Recently added movies"),
  "top-rated": later("Top rated in your library"),
  series: later("TV shows"),
  albums: later("Recently added albums"),
  artists: later("Recently added artists"),
  anime: later("Anime"),
  books: later("On the bookshelf"),
};

const bannerNames: Record<HomeBanner, string> = {
  mixed: later("In progress, then top rated"),
  new: later("Recently added"),
  "for-you": later("For you"),
  tonight: later("Tonight"),
  music: later("Music"),
  off: later("No banner"),
};
export function HomeSettings() {
  const move = (index: number, by: number) =>
    homeRows.update((all) => {
      const next = [...all];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  const toggle = (id: string) =>
    homeRows.update((all) => all.map((r) => (r.id === id ? { ...r, shown: !r.shown } : r)));
  return (
    <Column>
      <Group title={t("Banner")}>
        <Choice
          id="home-banner"
          name={t("Large banner")}
          description={t("The titles that Home shows large at the top.")}
          options={Object.values(bannerNames)}
          value={bannerNames[homeBanner()]}
          choose={(label) =>
            homeBanner.set(homeBanners.find((id) => bannerNames[id] === label) ?? "mixed")}
        />
        {homeBanner() === "off" ? null : (
          <Choice
            id="banner-height"
            name={t("Banner height")}
            description={t("A low banner leaves more room for the rows.")}
            options={bannerHeights.map(sentence)}
            value={sentence(bannerHeight())}
            choose={(label) =>
              bannerHeight.set(
                bannerHeights.find((value) => sentence(value) === label) ?? "normal",
              )}
          />
        )}
        {homeBanner() === "off" || homeBanner() === "music" ? null : (
          <Setting
            id="banner-trailer"
            name={t("Play trailers")}
            description={t(
              "A title with a trailer on the server plays it in the banner, without sound until you turn it on.",
            )}
            state={bannerTrailer}
          />
        )}
      </Group>
      <Group
        title={tx("the sections on Home", "Rows")}
        footer={t("Home shows these rows under the banner, in this order.")}
      >
        <Each of={homeRows()} key={(r) => r.id}>
          {(r, i) => (
            <View
              testID={"home-row-" + r().id}
              style={[row, {
                gap: 6,
                paddingLeft: 8,
                paddingRight: 18,
                minHeight: 58,
                borderTopWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              <View style={{ transform: [{ rotate: "90deg" }] }}>
                <Circle
                  id={"home-up-" + r().id}
                  label={t("Move {rowNames} up", { rowNames: said(rowNames[r().id]) })}
                  icon="left"
                  size={16}
                  disabled={i() === 0}
                  press={() => move(i(), -1)}
                />
              </View>
              <View style={{ transform: [{ rotate: "90deg" }] }}>
                <Circle
                  id={"home-down-" + r().id}
                  label={t("Move {rowNames} down", { rowNames: said(rowNames[r().id]) })}
                  icon="right"
                  size={16}
                  disabled={i() === homeRows().length - 1}
                  press={() => move(i(), 1)}
                />
              </View>
              <Text
                style={[type.title, {
                  flex: 1,
                  marginLeft: 6,
                  color: r().shown ? ink.text : ink.muted,
                }]}
              >
                {said(rowNames[r().id]) ?? r().id}
              </Text>
              <View
                role="switch"
                testID={"home-show-" + r().id}
                focusable
                accessibilityLabel={t("Show {rowNames}", {
                  rowNames: said(rowNames[r().id]) ?? r().id,
                })}
                accessibilityState={{ selected: r().shown, checked: r().shown }}
                onPress={() => toggle(r().id)}
                focusVisibleStyle={ring()}
                style={{ borderRadius: 14, borderCurve: curve(), cursor: "pointer" }}
              >
                <Knob on={r().shown} />
              </View>
            </View>
          )}
        </Each>
      </Group>
      <View style={[row, { marginTop: -12 }]}>
        <Button
          small
          quiet
          icon="restart"
          id="home-reset"
          label={t("Restore the default rows")}
          press={() => homeRows.set(Object.keys(rowNames).map((id) => ({ id, shown: true })))}
        />
      </View>
    </Column>
  );
}

const musicQualities: [string, number][] = [
  [later("Original"), 0],
  ...musicBitrates.map((k): [string, number] => [k + " kbit/s", k]),
];
const subtitleKinds: Record<SubtitleKind, string> = {
  text: later("Plain text"),
  styled: later("Styled"),
  image: later("Image"),
};
/** The chosen kinds, best first. */
const subtitleOrder = () =>
  subtitleFormat() === "any" ? [] : subtitleFormat().split(",") as SubtitleKind[];
function preferSubtitles(place: number, label: string) {
  const kind = (Object.keys(subtitleKinds) as SubtitleKind[])
    .find((key) => subtitleKinds[key] === label);
  const order = subtitleOrder().slice(0, 2);
  if (kind) order[place] = kind;
  else order.length = place;
  subtitleFormat.set([...new Set(order)].join(",") || "any");
}

/** Languages that differ by library or by series. */
function OwnLanguages() {
  void loadLanguageRules();
  const titles = computed(() => (languageRules() ?? []).filter((r) => r.kind !== "library"));
  const open = signal(false);
  const busy = signal(false);
  const error = signal("");
  const confirm = confirmation();
  const title = () => t("Titles with their own choice");
  const reset = (rule: RuleTarget) =>
    setLanguageRule(rule, {
      audio: null,
      subtitles: null,
      subtitles_foreign_only: null,
      commentary: null,
    });
  async function one(rule: RuleTarget) {
    busy.set(true);
    error.set("");
    try {
      await reset(rule);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  function all() {
    const session = untracked(sessionVersion);
    confirm.ask({
      title: t("Use each library's choice for all titles?"),
      text: t(
        "This clears the audio and subtitle choices you made for individual films and series.",
      ),
      action: t("Use library choices"),
      run: async () => {
        error.set("");
        // Each save rolls back its own snapshot on failure. Save in order.
        for (const rule of untracked(titles)) {
          if (session !== untracked(sessionVersion)) return;
          await reset(rule);
        }
      },
    });
  }
  return (
    <>
      {languageRules() && (videoLibraries().length || titles().length)
        ? (
          <Group
            title={t("Languages by library")}
            footer={t(
              "Films and series remember the tracks you choose in the player. You can also change the choice on the title's page.",
            )}
          >
            <Each of={videoLibraries()} key={(l) => l.id}>
              {(l) => (
                <Row name={l().name}>
                  <LanguagePicks
                    target={{ id: l().id, kind: "library", title: l().name }}
                    wider={t("As above")}
                  />
                </Row>
              )}
            </Each>
            <Row name={title()}>
              <Button
                small
                quiet
                id="title-languages"
                icon="right"
                label={plural(titles().length, "{n} title", "{n} titles")}
                press={() => open.set(true)}
              />
            </Row>
          </Group>
        )
        : null}
      {open()
        ? (
          <Modal
            label={title()}
            title={title()}
            closeId="title-languages-close"
            close={() => open.set(false)}
            width={760}
          >
            <View style={{ gap: 16 }}>
              {error() ? <Text style={[type.meta, { color: ink.poor }]}>{error()}</Text> : null}
              {titles().length
                ? (
                  <View style={row}>
                    <Button
                      small
                      id="title-reset-all"
                      label={t("Use the library's choice for all titles")}
                      disabled={busy()}
                      press={all}
                    />
                  </View>
                )
                : <Text style={type.meta}>{t("All titles use their library's choice.")}</Text>}
              <Each of={titles()} key={(r) => r.id}>
                {(r) => (
                  <View style={[divided, { gap: 12, paddingTop: 16 }]}>
                    <View style={[row, { flexWrap: "wrap", gap: 10 }]}>
                      <Label
                        name={r().title}
                        description={r().kind === "movie" ? t("Film") : t("Series")}
                      />
                      <Button
                        small
                        quiet
                        id={"title-reset-" + r().id}
                        label={t("Use the library's choice")}
                        disabled={busy()}
                        press={() => void one(r())}
                      />
                    </View>
                    <LanguagePicks target={r()} wider={t("As the library")} />
                  </View>
                )}
              </Each>
              {confirm.view()}
            </View>
          </Modal>
        )
        : null}
    </>
  );
}

export function PlaybackSettings() {
  const engine = Audio.unavailableReason();
  const languageList = useLanguageChoices();
  return (
    <Column>
      <Group title={t("Video")}>
        <Row
          name={t("Audio language")}
          description={t("Choose this audio track when a file has it.")}
        >
          <Pick
            id="language-audio"
            label={t("Language")}
            value={preferenceCode(audioLanguage())}
            items={languageList().audio.map((l) => ({ id: l.code, label: fromServer(l.label) }))}
            choose={(code) => choosePlaybackLanguage("audio", code)}
          />
        </Row>
        <Row name={t("Subtitles")} description={t("Show these subtitles when a file has them.")}>
          <Pick
            id="language-subtitles"
            label={t("Language")}
            value={preferenceCode(subtitles())}
            items={languageList().subtitles.map((l) => ({
              id: l.code,
              label: fromServer(l.label),
            }))}
            choose={(code) => choosePlaybackLanguage("subtitles", code)}
          />
        </Row>
        <Setting
          id="subtitles-foreign-only"
          name={t("Hide subtitles for audio in the same language")}
          description={t(
            "Only the foreign parts keep their subtitles. Other audio shows them in full.",
          )}
          state={subtitlesForeignOnly}
        />
        <Choice
          id="subtitle-format"
          name={t("Preferred subtitle type")}
          description={t(
            "Used when a file has several subtitles in your language. Image subtitles can need a conversion.",
          )}
          options={[later("Any"), ...Object.values(subtitleKinds)]}
          value={subtitleKinds[subtitleOrder()[0]] ?? "Any"}
          choose={(v) => preferSubtitles(0, v)}
        />
        {subtitleFormat() === "any" ? null : (
          <Choice
            id="subtitle-format-second"
            name={t("Second choice")}
            description={t("Used when a file has no subtitles of the preferred type.")}
            options={[
              later("Any"),
              ...Object.values(subtitleKinds).filter((label) =>
                label !== subtitleKinds[subtitleOrder()[0]]
              ),
            ]}
            value={subtitleKinds[subtitleOrder()[1]] ?? "Any"}
            choose={(v) => preferSubtitles(1, v)}
          />
        )}
        <Choice
          id="subtitle-size"
          name={t("Subtitle size")}
          description={t(
            "The size of subtitles in the player. The player's subtitle menu changes it too.",
          )}
          options={[later("Small"), later("Medium"), later("Large")]}
          value={subtitleSize()}
          choose={(v) => subtitleSize.set(v as "Small" | "Medium" | "Large")}
        />
        <Choice
          id="subtitle-style"
          name={t("Subtitle style")}
          description={t(
            "Choose plain text, a dark outline or a translucent box. Image subtitles (PGS and VobSub) and styled ASS subtitles keep their appearance.",
          )}
          options={[...subtitleStyles]}
          value={shownSubtitleStyle()}
          choose={(v) => {
            if (isSubtitleStyle(v)) subtitleStyle.set(v);
          }}
        />
        <Setting
          id="Play the next episode"
          name={t("Play the next episode")}
          description={t("Start the following episode when one ends.")}
          state={autoplay}
        />
        <Setting
          id="Skip intros and recaps"
          name={t("Skip intros and recaps")}
          description={t(
            "Jump over them once Heya knows where they are. The player offers a way back.",
          )}
          state={skipIntros}
        />
        <Setting
          id="Skip previews of the next episode"
          name={t("Skip previews of the next episode")}
          description={t("Jump over them after the credits, where the file marks them.")}
          state={skipPreviews}
        />
      </Group>
      <OwnLanguages />
      <Group
        title={t("Music")}
        note={engine ? capitals(t("Desktop app")) : undefined}
        footer={engine
          ? t("{engine}. These settings apply where the app plays music natively.", {
            engine: sentence(engine),
          })
          : undefined}
      >
        <View style={{ padding: 12, gap: 10 }}>
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text style={[type.meta, { flex: 1, minWidth: 200 }]}>
              {t("The player's sound button opens the same controls while you listen.")}
            </Text>
            <Compare />
          </View>
          <SoundControls prefix="settings-" all />
        </View>
      </Group>
      <ShortcutGroup title={t("Playback shortcuts")} rows={playbackShortcuts()} />
    </Column>
  );
}

const papers: [string, PaperName][] = [
  [later("Dark"), "dark"],
  [later("Sepia"), "sepia"],
  [later("Light"), "light"],
];

export function ReadingSettings() {
  const page = () => paper[paperName()];
  return (
    <Column>
      <View style={{ gap: 10 }}>
        <Text style={type.body}>
          {t("The reader opens books with these settings. Changes in the reader also show here.")}
        </Text>
        <View
          testID="reading-preview"
          accessible
          accessibilityLabel={t("Reading preview")}
          style={{
            padding: 26,
            ...rounding.card,
            backgroundColor: page().page,
            borderWidth: 1,
            borderColor: page().rule,
          }}
        >
          <Text
            style={{
              fontFamily: bookFonts[typeface()],
              fontSize: textSize(),
              lineHeight: Math.round(textSize() * leading()),
              color: page().text,
            }}
          >
            {t(
              "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.",
            )}
          </Text>
        </View>
      </View>
      <Group title={t("Page")}>
        <Choice
          id="paper"
          name={t("Page color")}
          description={t("The page and text colors of books.")}
          options={papers.map((p) => p[0])}
          value={papers.find((p) => p[1] === paperName())?.[0] ?? "Dark"}
          choose={(v) => paperName.set(papers.find((p) => p[0] === v)?.[1] ?? "dark")}
        />
        <Choice
          id="flow"
          name={t("Book layout")}
          description={t("Turn a screen at a time, or scroll each chapter.")}
          options={[later("Pages"), later("Scroll")]}
          value={flow() === "paged" ? "Pages" : "Scroll"}
          choose={(v) => flow.set(v === "Pages" ? "paged" : "scroll")}
        />
      </Group>
      <Group title={t("Text")} footer={t("Text settings apply to EPUB books.")}>
        <Choice
          id="typeface"
          name={t("Typeface")}
          description={t("The typeface of book text.")}
          options={[later("Serif"), later("Sans")]}
          value={typeface() === "serif" ? "Serif" : "Sans"}
          choose={(v) => typeface.set(v === "Serif" ? "serif" : "sans")}
        />
        <Row name={t("Text size")} description={t("The size of book text, in points.")}>
          <View style={[row, { gap: 6 }]}>
            <Button
              small
              id="reading-smaller"
              label={t("Smaller")}
              disabled={textSize() <= textSizes.min}
              press={() => textSize.set(Math.max(textSizes.min, textSize() - 1))}
            />
            <Text
              testID="reading-size"
              style={[type.figure, { fontSize: 17, width: 58, textAlign: "center" }]}
            >
              {plural(textSize(), "{n} pt", "{n} pt")}
            </Text>
            <Button
              small
              id="reading-larger"
              label={t("Larger")}
              disabled={textSize() >= textSizes.max}
              press={() => textSize.set(Math.min(textSizes.max, textSize() + 1))}
            />
          </View>
        </Row>
        <Choice
          id="leading"
          name={t("Line spacing")}
          description={t("The space between lines of book text.")}
          options={leadings.map((l) => l.label)}
          value={leadings.find((l) => l.value === leading())?.label ?? "Normal"}
          choose={(v) => leading.set(leadings.find((l) => l.label === v)?.value ?? 1.6)}
        />
      </Group>
      <Group title={t("Comics")}>
        <Choice
          id="comic-fit"
          name={t("Page fit")}
          description={t("Fit comic pages to the height or the width of the window.")}
          options={[later("Fit height"), later("Fit width")]}
          value={fit() === "height" ? "Fit height" : "Fit width"}
          choose={(v) => fit.set(v === "Fit height" ? "height" : "width")}
        />
        <Row name={t("Pages at a time")} description={t("One page, or a two-page spread.")}>
          <View style={[row, { gap: 6 }]}>
            <Button
              small
              id="comic-single"
              label={t("Single page")}
              selected={spread() === "single"}
              press={() => spread.set("single")}
            />
            <Button
              small
              id="comic-double"
              label={t("Two-page spread")}
              selected={spread() === "double"}
              press={() => spread.set("double")}
            />
          </View>
        </Row>
      </Group>
    </Column>
  );
}

const mod = platform.os === "macos" || platform.os === "ios" ? "⌘" : "Ctrl";
const playbackShortcuts = (): [string, string][] => [
  ["Space", t("Play or pause music and spoken audio")],
  ["← / →", t("Seek back or forward 10 seconds")],
  [mod + " ← / " + mod + " →", t("Previous or next song")],
  ["↑ / ↓", t("Volume up or down")],
  ["L", t("Toggle love for the playing song")],
  ["Q", t("Open the queue")],
  ["S", t("Shuffle on or off")],
  ["R", t("Repeat all, one or off")],
  ["V", t("Open the visualizer")],
  ["M", t("Mute or unmute")],
];
const shortcuts = (): { title: string; rows: [string, string][] }[] => [
  {
    title: t("Anywhere"),
    rows: [
      [mod + " K", t("Open the command palette")],
      ["/ / " + mod + " F", t("Find")],
      [mod + " ,", t("Open Settings")],
      ["?", t("Keyboard shortcuts")],
      ["Home / End", t("First or last item of a library list")],
      ["Esc", t("Close the dialog or view on top, or go back")],
      ["F6", t("Go to the action of the latest message, such as Undo")],
      ...(platform.os === "web" ? [] : ([
        [mod + " [", t("Back")],
        [mod + " ]", t("Forward")],
        ["Alt ← / Alt →", t("Back and forward")],
        [mod + " 1–7", t("Home, Movies, TV, Music, Books, Podcasts, Radio")],
        [mod + " ↑ / " + mod + " ↓", t("Volume up or down")],
        ["Shift " + mod + " ↓", t("Mute or unmute")],
        [mod + " + / " + mod + " - / " + mod + " 0", t("Bigger, smaller, or actual text size")],
        [platform.os === "macos" ? "⌃ ⌘ S" : "Ctrl B", t("Show or hide the sidebar")],
        [platform.os === "macos" ? "⌃ ⌘ F" : "F11", t("Full screen")],
      ] as [string, string][])),
      ["← ↑ → ↓", t("Move between items in the TV layout")],
    ],
  },
  { title: t("Audio playback"), rows: playbackShortcuts() },
  {
    title: t("Video player"),
    rows: [
      ["Space / K", t("Play or pause")],
      ["← / J", t("Back 10 seconds")],
      ["→ / L", t("Forward 10 seconds")],
      ["Home / End", t("Go to the start or the end")],
      ["M", t("Mute or unmute")],
      ["F", t("Full screen (desktop app)")],
      ["N", t("Play the next episode when it is offered")],
      ["I", t("Statistics for nerds")],
      ["Esc", t("Close a menu, leave full screen, or close the player")],
    ],
  },
  {
    title: t("Now playing"),
    rows: [
      ["← / →", t("Previous or next visualizer")],
      ["V", t("Choose a visualizer")],
      ["L", t("Show or hide the lyrics")],
      ["Q", t("Show or hide the queue")],
      ...(inBrowser ? [] : [
        ["⇧ ← / →", t("Previous or next MilkDrop preset")],
        ["R", t("A random MilkDrop preset")],
        ["F", t("Add the MilkDrop preset to favorites, or remove it")],
      ] as [string, string][]),
      ["Esc", t("Close the visualizer or the now playing view")],
    ],
  },
  {
    title: tx("the pages that show books and comics", "Reader"),
    rows: [
      ["← / →", t("Turn the page the way the arrow points")],
      ["Space / Page Down", t("Next page")],
      ["Shift Space / Page Up", t("Previous page")],
      ["Home / End", t("First or last page")],
      ["+ / − / 0", t("Zoom in, out, or to the whole page (PDF)")],
    ],
  },
];

function ShortcutGroup(p: { title: string; rows: [string, string][] }) {
  return (
    <Group title={p.title}>
      <Each of={p.rows} key={(r) => r[1]}>
        {(r) => (
          <View
            testID={"shortcut-" + r()[1]}
            accessible
            accessibilityLabel={r()[1] + ": " + r()[0].split(" / ").join(" " + t("or") + " ")}
            style={[row, {
              gap: 16,
              paddingHorizontal: 18,
              paddingVertical: 10,
              minHeight: 50,
              borderTopWidth: 1,
              borderColor: ink.rule,
            }]}
          >
            <Text style={[type.label, { flex: 1, fontWeight: 520, color: ink.secondary }]}>
              {r()[1]}
            </Text>
            <Keys combo={r()[0]} />
          </View>
        )}
      </Each>
    </Group>
  );
}

export function KeyboardSettings() {
  return (
    <Column>
      <Each of={shortcuts()} key={(g) => g.title}>
        {(g) => <ShortcutGroup title={g().title} rows={g().rows} />}
      </Each>
    </Column>
  );
}

const platforms: Record<string, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  web: later("Web browser"),
  ios: "iOS",
  android: later("Android"),
};

/** Quality and stored songs. These belong to this device, not to the account. */
function DevicePlayback() {
  return (
    <>
      <Group title={t("Quality")}>
        <Choice
          id="picture-limit"
          name={t("Automatic video quality")}
          description={t(
            "The largest picture Automatic picks. You can still choose a higher quality in the player.",
          )}
          options={[later("No limit"), ...pictureLimits.map((n) => n + "p")]}
          value={pictureLimit() ? pictureLimit() + "p" : "No limit"}
          choose={(v) => pictureLimit.set(v === "No limit" ? 0 : parseInt(v))}
        />
        {platform.os === "web" ? null : (
          <Choice
            id="music-quality"
            name={t("Music quality")}
            description={t(
              "Original sends the file as it is. A lower bitrate uses less data: the server sends an AAC copy, and never a larger one than the file.",
            )}
            options={musicQualities.map((q) => q[0])}
            value={musicQualities.find((q) => q[1] === musicQuality())![0]}
            choose={(v) => musicQuality.set(musicQualities.find((q) => q[0] === v)?.[1] ?? 0)}
          />
        )}
      </Group>
      {platform.os === "web" ? null : <StoredMusic />}
      {isAvailable
        ? (
          <Group title={t("Notifications")}>
            <SwitchChoice
              id="song-notices"
              name={t("New song")}
              description={t("Shows the song's name when it starts while another app is in front.")}
              checked={songNotices()}
              change={(on) => {
                if (!on) return songNotices.set(false);
                void allowSongNotices().then((problem) => {
                  if (problem) notify(problem, { tone: "fair" });
                  else songNotices.set(true);
                });
              }}
            />
            <SwitchChoice
              id="podcast-notices"
              name={t("New podcast episode")}
              description={t(
                "For shows you follow, while another app is in front. A show's page can turn it off for that show.",
              )}
              checked={podcastNotices()}
              change={(on) => {
                if (!on) return podcastNotices.set(false);
                void allowSongNotices().then((problem) => {
                  if (problem) notify(problem, { tone: "fair" });
                  else podcastNotices.set(true);
                });
              }}
            />
          </Group>
        )
        : null}
      <DiscordGroup />
    </>
  );
}

function StoredMusic() {
  const space = signal(SongStore.space());
  const timer = setInterval(() => space.set(SongStore.space()), 10_000);
  cleanup(() => clearInterval(timer));
  const gigabytes = (value: number) => value ? value + " GB" : later("Off");
  const used = () =>
    space().bytes
      ? plural(space().songs, "{n} song  ·  {bytes}", "{n} songs  ·  {bytes}", {
        bytes: bytes(space().bytes),
      })
      : t("No songs");
  return (
    <Group
      title={t("Music on this device")}
      footer={t(
        "Heya keeps the playing song and the next ones on this device, so music plays on when the server is away. Signing out deletes them.",
      )}
    >
      <Choice
        id="song-space"
        name={t("Space for music")}
        description={t("When it is full, the songs you played longest ago make room.")}
        options={songSpaceChoices.map(gigabytes)}
        value={gigabytes(songSpace())}
        choose={(v) => songSpace.set(parseInt(v) || 0)}
      />
      {songSpace()
        ? (
          <Choice
            id="songs-ahead"
            name={t("Songs to load ahead")}
            description={t("The songs after the playing one in the queue.")}
            options={songsAheadChoices.map(String)}
            value={String(songsAhead())}
            choose={(v) => songsAhead.set(parseInt(v))}
          />
        )
        : null}
      <Row name={t("Stored now")} description={used()}>
        <Button
          small
          id="clear-songs"
          label={t("Clear stored music")}
          disabled={!space().bytes}
          press={() => {
            SongStore.clear();
            space.set(SongStore.space());
            notify(t("Deleted the stored music."), { tone: "good" });
          }}
        />
      </Row>
    </Group>
  );
}

export function DeviceSettings() {
  const resetting = signal(false);
  const music = Audio.unavailableReason();
  const video = Video.unavailableReason();
  return (
    <Column>
      <Group title={t("App")}>
        <VersionRows />
        <Row name={t("Platform")}>
          <Value text={said(platforms[platform.os]) ?? platform.os} />
        </Row>
        <Row name={t("Shell")}>
          <Value text={"Native Shell 0.10.1"} />
        </Row>
      </Group>
      <DevicePlayback />
      <Group title={t("Playback and reading")}>
        <Row name={t("Music")}>
          <Value
            text={music
              ? sentence(music)
              : inBrowser
              ? t("This browser")
              : t("Native audio engine")}
            tone={music ? "fair" : "good"}
          />
        </Row>
        <Row name={t("Video")}>
          <Value
            text={video ? sentence(video) : t("Native video (libmpv)")}
            tone={video ? "fair" : "good"}
          />
        </Row>
        <Row name={t("PDF pages")}>
          <Value
            text={BookFile.drawsPdf() ? t("Drawn natively") : t("Excerpt only on this platform")}
            tone={BookFile.drawsPdf() ? "good" : "fair"}
          />
        </Row>
      </Group>
      <Group title={t("Data")}>
        <Row name={t("Server")}>
          <Value text={server() || t("No connection")} />
        </Row>
        <Row
          name={t("Settings")}
          description={t("Appearance, Home rows, playback, music and reading settings.")}
        >
          <Value text={t("Kept on this device")} />
        </Row>
        <Row
          name={t("Reset settings")}
          description={t(
            "Put this app's settings back to their defaults. The server connection stays.",
          )}
        >
          <Button
            small
            id="reset-settings"
            icon="restart"
            label={t("Reset")}
            press={() => resetting.set(true)}
          />
        </Row>
      </Group>
      {resetting()
        ? (
          <Modal
            label={t("Reset settings")}
            title={t("Reset settings")}
            eyebrow={t("This device")}
            closeId="close-reset-settings"
            close={() => resetting.set(false)}
            width={460}
          >
            <View style={{ gap: 16 }}>
              <Text style={[type.body, { color: ink.text }]}>
                {t(
                  "Put appearance, Home rows, playback, music and reading settings back to their defaults on this device? The server connection stays.",
                )}
              </Text>
              <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
                <Button quiet label={t("Keep")} press={() => resetting.set(false)} />
                <Button
                  id="reset-settings-confirm"
                  primary
                  label={t("Reset settings")}
                  press={() => {
                    resetSettings();
                    resetting.set(false);
                  }}
                />
              </View>
            </View>
          </Modal>
        )
        : null}
    </Column>
  );
}

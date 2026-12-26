// The settings pages for this app: appearance, Home rows, playback and
// music, reading defaults, keyboard shortcuts, and this device. Each one
// changes a signal the app reads; `prefs.ts` keeps them across launches.
import { cleanup, computed, platform, type Signal, signal, Text, untracked, View } from "nsh";
import { Slider } from "nsh/base";
import { BookFile, SongStore, Video } from "heya-native";
import { Audio, inBrowser } from "../../player/audio";
import { type HomeBanner, homeBanners, isSubtitleStyle, subtitleStyles } from "../../api/profile";
import {
  ambient,
  audioLanguage,
  autoplay,
  backdropBlur,
  backdropDefaults,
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
  corners,
  defaultTransparency,
  hueOf,
  ink,
  inset,
  motion,
  pane,
  paper,
  type PaperName,
  radius,
  ring,
  row,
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
import { server } from "../../api/client";
import { preferenceCode } from "../../api/play";
import { languageRules, loadLanguageRules, videoLibraries } from "../../api/languages";
import { Pick } from "../admin/parts";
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
import { bytes, plural } from "../admin/format";
import { isAvailable } from "nsh/desktop";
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
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const scales: [string, number][] = [
  ["System", 0],
  ["90%", 0.9],
  ["100%", 1],
  ["115%", 1.15],
  ["130%", 1.3],
];

const swatches = appearanceChoices.accent.map((id) => ({
  id,
  label: sentence(id),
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
          borderRadius: radius.card,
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
            borderRadius: radius.art,
            backgroundImage: "linear-gradient(160deg, #f0a34a 0%, #a4483f 55%, #2c1a33 100%)",
          }}
        >
          <Icon name="movie" size={compact() ? 24 : 34} color="#ffffff" />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 9 }}>
        <Text style={type.eyebrow}>LIVE PREVIEW</Text>
        <Text style={compact() ? type.title : type.section}>Harbor Lights</Text>
        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Text
            style={[type.meta, {
              color: ink.accent,
              backgroundColor: ink.selected,
              borderRadius: radius.round,
              padding: 5,
            }]}
          >
            Movie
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
            label={progress() === 100 ? "Restart preview" : "Skip ahead"}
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
        accessibilityLabel="Accent color hue"
        style={{ height: 36, maxWidth: 460 }}
        min={0}
        max={359}
        step={1}
        value={hue()}
        onChange={(e) => {
          if (typeof e.value === "number") accent.set(accentOfHue(Math.round(e.value)));
        }}
        trackStyle={{ height: 36, justifyContent: "center" }}
        indicatorStyle={{ height: 12, borderRadius: 6, backgroundImage: spectrum }}
        rangeStyle={{ backgroundColor: ink.clear }}
        thumbStyle={{
          width: 22,
          height: 22,
          borderRadius: 11,
          borderWidth: 3,
          borderColor: "#ffffff",
          backgroundColor: ink.primary,
        }}
        thumbClass={thumbRing()}
      />
    </View>
  );
}

const transparencySteps: [string, number][] = [
  ["Solid", 0],
  ["Default", defaultTransparency],
  ["Clearest", 100],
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
          name="Transparency"
          description={systemSolid()
            ? "Reduce transparency is on in macOS, so menus and panes are solid."
            : "How much of the page shows through menus, dialogs and panes on this device. Solid also removes it from bars and sidebars."}
        />
        <Slider
          testID="transparency"
          accessibilityLabel="Transparency"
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
          thumbStyle={{ width: 18, height: 18, borderRadius: 9, backgroundColor: ink.text }}
          thumbClass={thumbRing()}
        />
        <View style={[row, { maxWidth: 460, justifyContent: "space-between" }]}>
          <Each of={transparencySteps}>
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
          borderRadius: radius.card,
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
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: ink.rule,
            padding: 14,
            gap: 5,
          }}
        >
          <Text style={type.label}>Add to queue</Text>
          <Text style={type.meta}>12 songs, 48 min</Text>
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
}) {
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
              label="Reset"
              about={p.name}
              press={() => p.state.set(p.usual)}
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
          if (typeof e.value === "number") p.state.set(e.value);
        }}
        trackStyle={{ height: 32, justifyContent: "center" }}
        indicatorStyle={{ height: 5, borderRadius: 3, backgroundColor: ink.track }}
        rangeStyle={{ backgroundColor: ink.primary, borderRadius: 3 }}
        thumbStyle={{ width: 18, height: 18, borderRadius: 9, backgroundColor: ink.text }}
        thumbClass={thumbRing()}
      />
      <View style={[row, { maxWidth: 460, justifyContent: "space-between" }]}>
        <Text style={type.meta}>{p.ends[0]}</Text>
        <Text style={type.meta}>{p.ends[1]}</Text>
      </View>
    </View>
  );
}

export function AppearanceSettings() {
  return (
    <Column>
      <AppearancePreview />
      <Group title="Theme">
        <Swatches
          name="Accent color"
          options={[
            ...swatches,
            {
              id: "custom" as const,
              label: "Your own",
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
          name="Color theme"
          description="Midnight uses pure black, Dim a softer gray. Light puts dark text on white."
          options={appearanceChoices.surface.map(sentence)}
          value={sentence(surface())}
          choose={(label) =>
            surface.set(
              appearanceChoices.surface.find((value) => sentence(value) === label) ?? "dark",
            )}
        />
        <Choice
          id="corners"
          name="Corners"
          description="Applies to cards and controls."
          options={appearanceChoices.corners.map(sentence)}
          value={sentence(corners())}
          choose={(label) =>
            corners.set(
              appearanceChoices.corners.find((value) => sentence(value) === label) ?? "rounded",
            )}
        />
        <TransparencyPicker />
        <SwitchChoice
          id="reduce-motion"
          name="Reduce motion"
          description="Always reduce motion. When off, follow the system setting."
          checked={motion() === "reduced"}
          change={(checked) => motion.set(checked ? "reduced" : "system")}
        />
      </Group>
      <Group title="Display">
        <Setting
          name="Background picture"
          description="A picture behind every page. It is sharp behind a header, and blurred below it."
          state={ambient}
        />
        {ambient()
          ? (
            <>
              <BackdropSlider
                id="backdrop-blur"
                name="Background blur"
                description="At 0 the picture stays sharp behind every page."
                ends={["Off", "Soft"]}
                state={backdropBlur}
                usual={backdropDefaults.blur}
              />
              <BackdropSlider
                id="backdrop-shown"
                name="Background strength"
                description="How much of the picture shows behind the pages and after you scroll."
                ends={["Hidden", "Strong"]}
                state={backdropShown}
                usual={backdropDefaults.shown}
              />
            </>
          )
          : null}
        <Setting
          name="Compact grid"
          description="Fit more titles in each row."
          state={compactGrid}
        />
        <Setting
          id="tv-layout"
          name="TV layout"
          description="Larger text and controls for a screen across the room. The arrow keys move between items."
          state={tvLayout}
        />
        <Choice
          id="text-size"
          name="Text size"
          description="Scale all text in the app. System follows the size set on this device."
          options={scales.map((s) => s[0])}
          value={scales.find((s) => s[1] === textScale())?.[0] ?? "System"}
          choose={(v) => textScale.set(scales.find((s) => s[0] === v)?.[1] ?? 0)}
        />
      </Group>
    </Column>
  );
}

const rowNames: Record<string, string> = {
  watching: "Continue watching",
  "for-you": "For you",
  movies: "Recently added movies",
  "top-rated": "Top rated in your library",
  series: "TV shows",
  albums: "Recently added albums",
  artists: "Recently added artists",
  anime: "Anime",
  books: "On the bookshelf",
};

const bannerNames: Record<HomeBanner, string> = {
  mixed: "In progress, then top rated",
  new: "Recently added",
  "for-you": "For you",
  tonight: "Tonight",
  music: "Music",
  off: "No banner",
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
      <Group title="Banner">
        <Choice
          id="home-banner"
          name="Large banner"
          description="The titles that Home shows large at the top."
          options={Object.values(bannerNames)}
          value={bannerNames[homeBanner()]}
          choose={(label) =>
            homeBanner.set(homeBanners.find((id) => bannerNames[id] === label) ?? "mixed")}
        />
        {homeBanner() === "off" ? null : (
          <Choice
            id="banner-height"
            name="Banner height"
            description="A low banner leaves more room for the rows."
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
            name="Play trailers"
            description="A title with a trailer on the server plays it in the banner, without sound until you turn it on."
            state={bannerTrailer}
          />
        )}
      </Group>
      <Group title="Rows" footer="Home shows these rows under the banner, in this order.">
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
                  label={"Move " + rowNames[r().id] + " up"}
                  icon="left"
                  size={16}
                  disabled={i() === 0}
                  press={() => move(i(), -1)}
                />
              </View>
              <View style={{ transform: [{ rotate: "90deg" }] }}>
                <Circle
                  id={"home-down-" + r().id}
                  label={"Move " + rowNames[r().id] + " down"}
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
                {rowNames[r().id] ?? r().id}
              </Text>
              <View
                role="switch"
                testID={"home-show-" + r().id}
                focusable
                accessibilityLabel={"Show " + (rowNames[r().id] ?? r().id)}
                accessibilityState={{ selected: r().shown, checked: r().shown }}
                onPress={() => toggle(r().id)}
                focusVisibleStyle={ring()}
                style={{ borderRadius: 14, cursor: "pointer" }}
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
          label="Restore the default rows"
          press={() => homeRows.set(Object.keys(rowNames).map((id) => ({ id, shown: true })))}
        />
      </View>
    </Column>
  );
}

const musicQualities: [string, number][] = [
  ["Original", 0],
  ...musicBitrates.map((k): [string, number] => [k + " kbit/s", k]),
];
const subtitleKinds: Record<SubtitleKind, string> = {
  text: "Plain text",
  styled: "Styled",
  image: "Image",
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
  const titles = () => (languageRules() ?? []).filter((r) => r.kind !== "library");
  return (
    <>
      {languageRules() && videoLibraries().length
        ? (
          <Group
            title="Languages by library"
            footer="Series and films keep the tracks you choose in the player. They are listed here, and you can change them on their page too."
          >
            <Each of={videoLibraries()} key={(l) => l.id}>
              {(l) => (
                <Row name={l().name}>
                  <LanguagePicks
                    target={{ id: l().id, kind: "library", title: l().name }}
                    wider="As above"
                  />
                </Row>
              )}
            </Each>
            <Each of={titles()} key={(r) => r.id}>
              {(r) => (
                <Row name={r().title} description={r().kind === "movie" ? "Film" : "Series"}>
                  <LanguagePicks target={r()} wider="As the library" />
                </Row>
              )}
            </Each>
          </Group>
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
      <Group title="Video">
        <Row name="Audio language" description="Choose this audio track when a file has it.">
          <Pick
            id="language-audio"
            label="Language"
            value={preferenceCode(audioLanguage())}
            items={languageList().audio.map((l) => ({ id: l.code, label: l.label }))}
            choose={(code) => choosePlaybackLanguage("audio", code)}
          />
        </Row>
        <Row name="Subtitles" description="Show these subtitles when a file has them.">
          <Pick
            id="language-subtitles"
            label="Language"
            value={preferenceCode(subtitles())}
            items={languageList().subtitles.map((l) => ({ id: l.code, label: l.label }))}
            choose={(code) => choosePlaybackLanguage("subtitles", code)}
          />
        </Row>
        <Setting
          id="subtitles-foreign-only"
          name="Hide subtitles for audio in the same language"
          description="Only the foreign parts keep their subtitles. Other audio shows them in full."
          state={subtitlesForeignOnly}
        />
        <Choice
          id="subtitle-format"
          name="Preferred subtitle type"
          description="Used when a file has several subtitles in your language. Image subtitles can need a conversion."
          options={["Any", ...Object.values(subtitleKinds)]}
          value={subtitleKinds[subtitleOrder()[0]] ?? "Any"}
          choose={(v) => preferSubtitles(0, v)}
        />
        {subtitleFormat() === "any" ? null : (
          <Choice
            id="subtitle-format-second"
            name="Second choice"
            description="Used when a file has no subtitles of the preferred type."
            options={[
              "Any",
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
          name="Subtitle size"
          description="The size of subtitles in the player. The player's subtitle menu changes it too."
          options={["Small", "Medium", "Large"]}
          value={subtitleSize()}
          choose={(v) => subtitleSize.set(v as "Small" | "Medium" | "Large")}
        />
        <Choice
          id="subtitle-style"
          name="Subtitle style"
          description="Choose plain text, a dark outline or a translucent box. Image subtitles (PGS and VobSub) and styled ASS subtitles keep their appearance."
          options={[...subtitleStyles]}
          value={shownSubtitleStyle()}
          choose={(v) => {
            if (isSubtitleStyle(v)) subtitleStyle.set(v);
          }}
        />
        <Setting
          name="Play the next episode"
          description="Start the following episode when one ends."
          state={autoplay}
        />
        <Setting
          name="Skip intros and recaps"
          description="Jump over them once Heya knows where they are. The player offers a way back."
          state={skipIntros}
        />
        <Setting
          name="Skip previews of the next episode"
          description="Jump over them after the credits, where the file marks them."
          state={skipPreviews}
        />
      </Group>
      <OwnLanguages />
      <Group
        title="Music"
        note={engine ? "DESKTOP APP" : undefined}
        footer={engine
          ? sentence(engine) + ". These settings apply where the app plays music natively."
          : undefined}
      >
        <View style={{ padding: 12, gap: 10 }}>
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text style={[type.meta, { flex: 1, minWidth: 200 }]}>
              The player's sound button opens the same controls while you listen.
            </Text>
            <Compare />
          </View>
          <SoundControls prefix="settings-" />
        </View>
      </Group>
      <ShortcutGroup title="Playback shortcuts" rows={playbackShortcuts} />
    </Column>
  );
}

const papers: [string, PaperName][] = [
  ["Dark", "dark"],
  ["Sepia", "sepia"],
  ["Light", "light"],
];

export function ReadingSettings() {
  const page = () => paper[paperName()];
  return (
    <Column>
      <View style={{ gap: 10 }}>
        <Text style={type.body}>
          The reader opens books with these settings. Changes in the reader also show here.
        </Text>
        <View
          testID="reading-preview"
          accessible
          accessibilityLabel="Reading preview"
          style={{
            padding: 26,
            borderRadius: radius.card,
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
            Alice was beginning to get very tired of sitting by her sister on the bank, and of
            having nothing to do.
          </Text>
        </View>
      </View>
      <Group title="Page">
        <Choice
          id="paper"
          name="Page color"
          description="The page and text colors of books."
          options={papers.map((p) => p[0])}
          value={papers.find((p) => p[1] === paperName())?.[0] ?? "Dark"}
          choose={(v) => paperName.set(papers.find((p) => p[0] === v)?.[1] ?? "dark")}
        />
        <Choice
          id="flow"
          name="Book layout"
          description="Turn a screen at a time, or scroll each chapter."
          options={["Pages", "Scroll"]}
          value={flow() === "paged" ? "Pages" : "Scroll"}
          choose={(v) => flow.set(v === "Pages" ? "paged" : "scroll")}
        />
      </Group>
      <Group title="Text" footer="Text settings apply to EPUB books.">
        <Choice
          id="typeface"
          name="Typeface"
          description="The typeface of book text."
          options={["Serif", "Sans"]}
          value={typeface() === "serif" ? "Serif" : "Sans"}
          choose={(v) => typeface.set(v === "Serif" ? "serif" : "sans")}
        />
        <Row name="Text size" description="The size of book text, in points.">
          <View style={[row, { gap: 6 }]}>
            <Button
              small
              id="reading-smaller"
              label="Smaller"
              disabled={textSize() <= textSizes.min}
              press={() => textSize.set(Math.max(textSizes.min, textSize() - 1))}
            />
            <Text
              testID="reading-size"
              style={[type.figure, { fontSize: 17, width: 58, textAlign: "center" }]}
            >
              {textSize() + " pt"}
            </Text>
            <Button
              small
              id="reading-larger"
              label="Larger"
              disabled={textSize() >= textSizes.max}
              press={() => textSize.set(Math.min(textSizes.max, textSize() + 1))}
            />
          </View>
        </Row>
        <Choice
          id="leading"
          name="Line spacing"
          description="The space between lines of book text."
          options={leadings.map((l) => l.label)}
          value={leadings.find((l) => l.value === leading())?.label ?? "Normal"}
          choose={(v) => leading.set(leadings.find((l) => l.label === v)?.value ?? 1.6)}
        />
      </Group>
      <Group title="Comics">
        <Choice
          id="comic-fit"
          name="Page fit"
          description="Fit comic pages to the height or the width of the window."
          options={["Fit height", "Fit width"]}
          value={fit() === "height" ? "Fit height" : "Fit width"}
          choose={(v) => fit.set(v === "Fit height" ? "height" : "width")}
        />
        <Row name="Pages at a time" description="One page, or a two-page spread.">
          <View style={[row, { gap: 6 }]}>
            <Button
              small
              id="comic-single"
              label="Single page"
              selected={spread() === "single"}
              press={() => spread.set("single")}
            />
            <Button
              small
              id="comic-double"
              label="Two-page spread"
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
const playbackShortcuts: [string, string][] = [
  ["Space", "Play or pause music and spoken audio"],
  ["← / →", "Seek back or forward 10 seconds"],
  [mod + " ← / " + mod + " →", "Previous or next song"],
  ["↑ / ↓", "Volume up or down"],
  ["L", "Toggle love for the playing song"],
  ["Q", "Open the queue"],
  ["S", "Shuffle on or off"],
  ["R", "Repeat all, one or off"],
  ["V", "Open the visualizer"],
  ["M", "Mute or unmute"],
];
const shortcuts: { title: string; rows: [string, string][] }[] = [
  {
    title: "Anywhere",
    rows: [
      [mod + " K", "Open the command palette"],
      ["/ / " + mod + " F", "Find"],
      [mod + " ,", "Open Settings"],
      ["?", "Keyboard shortcuts"],
      ["Home / End", "First or last item of a library list"],
      ["Esc", "Close the dialog or view on top, or go back"],
      ["F6", "Go to the action of the latest message, such as Undo"],
      ...(platform.os === "web" ? [] : ([
        [mod + " [", "Back"],
        [mod + " ]", "Forward"],
        ["Alt ← / Alt →", "Back and forward"],
        [mod + " 1–7", "Home, Movies, TV, Music, Books, Podcasts, Radio"],
        [mod + " ↑ / " + mod + " ↓", "Volume up or down"],
        ["Shift " + mod + " ↓", "Mute or unmute"],
        [mod + " + / " + mod + " - / " + mod + " 0", "Bigger, smaller, or actual text size"],
        [platform.os === "macos" ? "⌃ ⌘ S" : "Ctrl B", "Show or hide the sidebar"],
        [platform.os === "macos" ? "⌃ ⌘ F" : "F11", "Full screen"],
      ] as [string, string][])),
      ["← ↑ → ↓", "Move between items in the TV layout"],
    ],
  },
  { title: "Audio playback", rows: playbackShortcuts },
  {
    title: "Video player",
    rows: [
      ["Space / K", "Play or pause"],
      ["← / J", "Back 10 seconds"],
      ["→ / L", "Forward 10 seconds"],
      ["Home / End", "Go to the start or the end"],
      ["M", "Mute or unmute"],
      ["F", "Full screen (desktop app)"],
      ["N", "Play the next episode when it is offered"],
      ["I", "Statistics for nerds"],
      ["Esc", "Close a menu, leave full screen, or close the player"],
    ],
  },
  {
    title: "Now playing",
    rows: [
      ["V", "Next visualizer mode"],
      ...(inBrowser ? [] : [
        ["← / →", "Previous or next MilkDrop preset"],
        ["R", "A random MilkDrop preset"],
        ["F", "Add the MilkDrop preset to favorites, or remove it"],
      ] as [string, string][]),
      ["Esc", "Close the visualizer or the now playing view"],
    ],
  },
  {
    title: "Reader",
    rows: [
      ["← / →", "Turn the page the way the arrow points"],
      ["Space / Page Down", "Next page"],
      ["Shift Space / Page Up", "Previous page"],
      ["Home / End", "First or last page"],
      ["+ / − / 0", "Zoom in, out, or to the whole page (PDF)"],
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
            accessibilityLabel={r()[1] + ": " + r()[0].split(" / ").join(" or ")}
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
      <Each of={shortcuts} key={(g) => g.title}>
        {(g) => <ShortcutGroup title={g().title} rows={g().rows} />}
      </Each>
    </Column>
  );
}

const platforms: Record<string, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
  web: "Web browser",
  ios: "iOS",
  android: "Android",
};

/** Quality and stored songs. These belong to this device, not to the account. */
function DevicePlayback() {
  return (
    <>
      <Group title="Quality">
        <Choice
          id="picture-limit"
          name="Automatic video quality"
          description="The largest picture Automatic picks. You can still choose a higher quality in the player."
          options={["No limit", ...pictureLimits.map((n) => n + "p")]}
          value={pictureLimit() ? pictureLimit() + "p" : "No limit"}
          choose={(v) => pictureLimit.set(v === "No limit" ? 0 : parseInt(v))}
        />
        {platform.os === "web" ? null : (
          <Choice
            id="music-quality"
            name="Music quality"
            description="Original sends the file as it is. A lower bitrate uses less data: the server sends an AAC copy, and never a larger one than the file."
            options={musicQualities.map((q) => q[0])}
            value={musicQualities.find((q) => q[1] === musicQuality())![0]}
            choose={(v) => musicQuality.set(musicQualities.find((q) => q[0] === v)?.[1] ?? 0)}
          />
        )}
      </Group>
      {platform.os === "web" ? null : <StoredMusic />}
      {isAvailable
        ? (
          <Group title="Notifications">
            <SwitchChoice
              id="song-notices"
              name="New song"
              description="Shows the song's name when it starts while another app is in front."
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
              name="New podcast episode"
              description="For shows you follow, while another app is in front. A show's page can turn it off for that show."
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
  const gigabytes = (value: number) => value ? value + " GB" : "Off";
  const used = () =>
    space().bytes ? plural(space().songs, "song") + "  ·  " + bytes(space().bytes) : "No songs";
  return (
    <Group
      title="Music on this device"
      footer="Heya keeps the playing song and the next ones on this device, so music plays on when the server is away. Signing out deletes them."
    >
      <Choice
        id="song-space"
        name="Space for music"
        description="When it is full, the songs you played longest ago make room."
        options={songSpaceChoices.map(gigabytes)}
        value={gigabytes(songSpace())}
        choose={(v) => songSpace.set(parseInt(v) || 0)}
      />
      {songSpace()
        ? (
          <Choice
            id="songs-ahead"
            name="Songs to load ahead"
            description="The songs after the playing one in the queue."
            options={songsAheadChoices.map(String)}
            value={String(songsAhead())}
            choose={(v) => songsAhead.set(parseInt(v))}
          />
        )
        : null}
      <Row name="Stored now" description={used()}>
        <Button
          small
          id="clear-songs"
          label="Clear stored music"
          disabled={!space().bytes}
          press={() => {
            SongStore.clear();
            space.set(SongStore.space());
            notify("Deleted the stored music.", { tone: "good" });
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
      <Group title="App">
        <VersionRows />
        <Row name="Platform">
          <Value text={platforms[platform.os] ?? platform.os} />
        </Row>
        <Row name="Shell">
          <Value text="Native Shell 0.10.1" />
        </Row>
      </Group>
      <DevicePlayback />
      <Group title="Playback and reading">
        <Row name="Music">
          <Value
            text={music ? sentence(music) : inBrowser ? "This browser" : "Native audio engine"}
            tone={music ? "fair" : "good"}
          />
        </Row>
        <Row name="Video">
          <Value
            text={video ? sentence(video) : "Native video (libmpv)"}
            tone={video ? "fair" : "good"}
          />
        </Row>
        <Row name="PDF pages">
          <Value
            text={BookFile.drawsPdf() ? "Drawn natively" : "Excerpt only on this platform"}
            tone={BookFile.drawsPdf() ? "good" : "fair"}
          />
        </Row>
      </Group>
      <Group title="Data">
        <Row name="Server">
          <Value text={server() || "No connection"} />
        </Row>
        <Row
          name="Settings"
          description="Appearance, Home rows, playback, music and reading settings."
        >
          <Value text="Kept on this device" />
        </Row>
        <Row
          name="Reset settings"
          description="Put this app's settings back to their defaults. The server connection stays."
        >
          <Button
            small
            id="reset-settings"
            icon="restart"
            label="Reset"
            press={() => resetting.set(true)}
          />
        </Row>
      </Group>
      {resetting()
        ? (
          <Modal
            label="Reset settings"
            title="Reset settings"
            eyebrow="This device"
            closeId="close-reset-settings"
            close={() => resetting.set(false)}
            width={460}
          >
            <View style={{ gap: 16 }}>
              <Text style={[type.body, { color: ink.text }]}>
                Put appearance, Home rows, playback, music and reading settings back to their
                defaults on this device? The server connection stays.
              </Text>
              <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
                <Button quiet label="Keep" press={() => resetting.set(false)} />
                <Button
                  id="reset-settings-confirm"
                  primary
                  label="Reset settings"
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

// What is known about the playing song: its format, analysis and path to the speakers.
import { computed, effect, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import { Popover } from "nsh/base";
import { number, t, tx } from "../i18n";
import { type Playable, trackQuality } from "../library";
import { type SongInfoTab, songInfoTab } from "../preferences";
import { queue, start } from "../store";
import { center, eases, handheld, ink, popupGlass, radius, row, type } from "../theme";
import { toneScope } from "../components/ArtTone";
import { Circle, menuRing, Tap } from "../components/Controls";
import { Facts, Section } from "../components/Details";
import { onEscape } from "../components/Escape";
import { hydrate } from "../api/catalog";
import { activeAudio, type Analysis, analysis, audioQuality, similar } from "../api/music";
import { Icon } from "../components/Icon";
import { PanelHead, panelSurface } from "../components/Panel";
import { PhoneSheet } from "../components/PhoneSheet";
import { FactOverlay } from "../components/FactLinks";
import { TrackFacts } from "../components/TrackDetails";
import { TrackRow } from "../components/Tracks";
import { engineFormat, nativeActive } from "./engine";
import { EngineDetails } from "./EngineDetails";
import { SignalPath } from "./SignalPath";
import { chipFits, now } from "./controls";

// Fetch analysis only while the matching song's details are visible.
export function SongAnalysis(p: { id: string }) {
  const profile = signal<Analysis | undefined>();
  const related = signal<Playable[]>([]);
  effect(() => {
    const id = p.id;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      profile.set(undefined);
      related.set([]);
    });
    void analysis(id).then(
      (value) => {
        if (active) profile.set(value);
      },
      () => {},
    );
    void similar(id).then(
      (rows) => {
        if (!active) return;
        if (rows.length) {
          void hydrate(rows.slice(0, 8).map((r) => r.id)).then(
            (page) => {
              if (active) related.set(page.tracksOn("results"));
            },
            () => {},
          );
        }
      },
      () => {},
    );
    return () => {
      active = false;
    };
  });
  return (
    <>
      {profile()
        ? (
          <Facts
            rows={[
              [t("Tempo"), profile()?.bpm ? Math.round(profile()!.bpm!) + " BPM" : ""],
              [t("Key"), profile()?.key ?? ""],
              [
                t("Styles"),
                profile()
                  ?.inference?.styles?.slice(0, 3)
                  .map((s) => s.name)
                  .join("  ·  ") ?? "",
              ],
            ]}
          />
        )
        : null}
      {related().length
        ? (
          <Section flush title={t("Similar songs")}>
            <Each of={related()} key={(s) => s.id}>
              {(song, index) => (
                <TrackRow
                  bare
                  item={song()}
                  showArt
                  number={index() + 1}
                  press={() => start(related(), index(), true)}
                />
              )}
            </Each>
          </Section>
        )
        : null}
    </>
  );
}

export function resolvedAudio(item: Playable) {
  const audio = activeAudio();
  return audio?.item.id === item.serverAudio?.id ? audio : null;
}

export function playingQuality(item: Playable) {
  return item.serverAudio ? audioQuality(resolvedAudio(item)?.quality) : trackQuality(item);
}

export function playbackSource(item: Playable) {
  const context = resolvedAudio(item)?.context;
  if (!context) return "";
  const album = item.album?.id ?? item.serverAudio?.parent_id;
  if (!album) return "";
  const name = item.album?.title ?? item.serverAudio?.parent_title ?? "";
  if (context.kind === "album" && context.id === album) return name;
  // The profile queue carries album playback intent without an album ID.
  if (
    context.purpose === "album_playback" &&
    queue().every((song) => (song.album?.id ?? song.serverAudio?.parent_id) === album)
  ) return name;
  return "";
}

function chipFormat(codec: string, khz: string, bits?: string | number | null) {
  const name = codec.startsWith("pcm_") ? "PCM" : codec.toUpperCase();
  if (bits && (name === "FLAC" || name === "ALAC" || name === "PCM")) {
    return `${name} ${bits}/${khz}`;
  }
  return `${name} ${khz} kHz`;
}

function barAudioFormat(item: Playable) {
  const stream = resolvedAudio(item)?.quality?.delivered;
  if (stream?.sample_rate) {
    return chipFormat(stream.codec, String(stream.sample_rate / 1000), stream.bit_depth);
  }
  // The native report starts with the decoded file's format, before the mixer and device.
  const decoded = nativeActive() ? engineFormat()?.split(" → ", 1)[0] : undefined;
  if (decoded) {
    const [codec, ...fields] = decoded.split(" · ");
    const rate = fields.find((field) => field.endsWith(" kHz"));
    const bits = fields.find((field) => field.endsWith("-bit"));
    if (rate) return chipFormat(codec, rate.slice(0, -4), bits?.slice(0, -4));
    if (codec) return codec.toUpperCase();
  }
  return stream?.label || trackQuality(item)?.toUpperCase() || "";
}

// The playing format as a chip. It opens track information above it, as Hibiki does.
export function AudioInfo() {
  const format = computed(() => barAudioFormat(now()));
  const chip = computed(() => chipFits() && !!format());
  const open = signal(false);
  const focus = menuRing();
  const tone = toneScope();
  const label = () => {
    const quality = resolvedAudio(now())?.quality;
    const source = quality && !quality.original_audio
      ? t("source {label}", { label: quality.source.label })
      : "";
    return [t("Song info"), format(), source].filter(Boolean).join(", ");
  };
  if (untracked(handheld)) {
    return (
      <>
        <Tap
          id="track-info"
          label={label()}
          press={() => open.set(true)}
          style={[center, { width: 48, height: 48, borderRadius: radius.round }]}
        >
          <Icon name="info" size={20} />
        </Tap>
        {open()
          ? (
            <PhoneSheet label={t("Song information")} close={() => open.set(false)} tall>
              <TrackInfo close={() => open.set(false)} />
            </PhoneSheet>
          )
          : null}
      </>
    );
  }
  return (
    <Popover
      testID="track-info"
      accessibilityLabel={label()}
      hoverStyle={{ backgroundColor: ink.raised }}
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      style={[eases(), { flexShrink: 0, borderRadius: radius.round }]}
      open={open()}
      onOpenChange={(event) => open.set(event.open)}
      placement="top"
      align="center"
      offset={10}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={panelSurface(BOX.width)}
      trigger={chip()
        ? (
          <View
            style={[center, {
              minHeight: 34,
              maxWidth: 140,
              paddingHorizontal: 9,
              borderWidth: 1,
              borderColor: open() ? tone().accent : ink.rule,
              borderRadius: radius.round,
            }, focus.style()]}
          >
            <Text
              style={[type.mono, {
                fontSize: 10,
                color: open() ? tone().accent : ink.secondary,
                numberOfLines: 1,
              }]}
            >
              {format()}
            </Text>
          </View>
        )
        : (
          <View
            style={[center, { width: 44, height: 44, borderRadius: radius.round }, focus.style()]}
          >
            <Icon name="info" size={18} color={open() ? tone().accent : ink.text} />
          </View>
        )}
    >
      <TrackInfo close={() => open.set(false)} />
    </Popover>
  );
}

/** One size for all tabs, so that nothing jumps. Only a small window makes it smaller. */
const BOX = { width: 960, height: 620 };

/** Song information: the song's tags, how its file plays here, and the figures of the engine. */
function TrackInfo(p: { close: () => void }) {
  const tone = toneScope();
  const room = () => windowSize().width - 24;
  const columns = () => (room() >= 860 ? 3 : room() >= 600 ? 2 : 1);
  onEscape(p.close);
  const choice = (id: SongInfoTab, label: () => string) => (
    <Tap
      id={"track-info-" + id}
      label={label()}
      selected={songInfoTab() === id}
      press={() => songInfoTab.set(id)}
      style={[center, {
        minHeight: 34,
        paddingHorizontal: 14,
        borderRadius: radius.round,
        backgroundColor: songInfoTab() === id ? tone().selected : ink.clear,
      }]}
    >
      <Text
        style={[type.label, {
          fontSize: 13,
          color: songInfoTab() === id ? tone().accent : ink.secondary,
        }]}
      >
        {label()}
      </Text>
    </Tap>
  );
  const part = computed(songInfoTab);
  return (
    <View
      testID="track-info-panel"
      style={handheld()
        ? { flex: 1, minHeight: 0 }
        : { height: Math.max(260, Math.min(BOX.height, windowSize().height - 130)) }}
    >
      <PanelHead title={t("Song information")}>
        <Circle
          id="track-info-close"
          label={t("Close song information")}
          icon="close"
          size={17}
          press={p.close}
        />
      </PanelHead>
      <View
        style={[row, {
          gap: 4,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        {choice("track", () => t("Song"))}
        {choice("playback", () => t("Playback"))}
        {choice("nerd", () => tx("details for people who like technology", "For nerds"))}
      </View>
      {/* It scrolls only where the window is too small for the box. */}
      <Scroll
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ paddingHorizontal: 18, paddingVertical: 16 }}
      >
        {part() === "track"
          ? (
            <FactOverlay close={p.close}>
              <TrackFacts item={now()} columns={columns()} />
            </FactOverlay>
          )
          : part() === "playback"
          ? <PlaybackFacts columns={columns()} />
          : (
            <EngineDetails
              item={now()}
              loudness={resolvedAudio(now())?.loudness}
              columns={columns()}
            />
          )}
      </Scroll>
    </View>
  );
}

/** How the playing file reaches the speakers, and the server's plan for it. */
function PlaybackFacts(p: { columns: number }) {
  const plan = () => planText(now());
  return (
    <SignalPath item={now()} columns={p.columns}>
      {plan() ? <Facts rows={[[t("Playback"), plan()]]} /> : null}
    </SignalPath>
  );
}

/** The loudness normalization applied, such as "Track gain · -6.2 dB". */
export function loudnessText(item: Playable) {
  const level = resolvedAudio(item)?.loudness;
  if (!level || level.gain_db == null) return "";
  const mode = level.mode === "album" ? t("Album gain") : t("Track gain");
  return mode + " · " + number(level.gain_db, 1) + " dB";
}

/** How the server plays the item: "Direct play", or a conversion and its reasons. */
export function planText(item: Playable) {
  const plan = resolvedAudio(item)?.playback.plan;
  if (!plan) return "";
  const actions = {
    direct: t("Direct play"),
    remux: t("Remux"),
    convert_audio: t("Convert audio"),
    transcode: t("Transcode"),
  };
  return [actions[plan.action], ...plan.reasons.map((reason) => reason.replaceAll("_", " "))]
    .join(" · ");
}

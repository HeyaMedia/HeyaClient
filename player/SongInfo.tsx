// What is known about the playing song: its format, analysis and path to the speakers.
import { computed, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Popover } from "nsh/base";
import { number, t } from "../i18n";
import { type Playable, trackQuality } from "../library";
import { queue, start } from "../store";
import { center, eases, ink, pane, popupGlass, radius, rounding, row, type } from "../theme";
import { Circle, menuRing, Tap } from "../components/Controls";
import { Facts, Section } from "../components/Details";
import { onEscape } from "../components/Escape";
import { hydrate } from "../api/catalog";
import { activeAudio, type Analysis, analysis, audioQuality, similar } from "../api/music";
import { Icon } from "../components/Icon";
import { TrackFacts } from "../components/TrackDetails";
import { TrackRow } from "../components/Tracks";
import { engineFormat, nativeActive } from "./engine";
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
  const label = () => {
    const quality = resolvedAudio(now())?.quality;
    const source = quality && !quality.original_audio
      ? t("source {label}", { label: quality.source.label })
      : "";
    return [t("Song info"), format(), source].filter(Boolean).join(", ");
  };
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
      popupStyle={{
        width: Math.min(400, windowSize().width - 24),
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        ...pane("panel", true),
      }}
      trigger={chip()
        ? (
          <View
            style={[center, {
              minHeight: 34,
              maxWidth: 140,
              paddingHorizontal: 9,
              borderWidth: 1,
              borderColor: open() ? ink.accent : ink.rule,
              borderRadius: radius.round,
            }, focus.style()]}
          >
            <Text
              style={[type.mono, {
                fontSize: 10,
                color: open() ? ink.accent : ink.secondary,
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
            <Icon name="info" size={18} color={open() ? ink.accent : ink.text} />
          </View>
        )}
    >
      <TrackInfo close={() => open.set(false)} />
    </Popover>
  );
}

/** Track information: the track's tags, or how its file plays here. */
function TrackInfo(p: { close: () => void }) {
  const tab = signal<"track" | "playback">("track");
  const onTrack = computed(() => tab() === "track");
  onEscape(p.close);
  const choice = (id: "track" | "playback", label: string) => (
    <Tap
      id={"track-info-" + id}
      label={label}
      selected={tab() === id}
      press={() => tab.set(id)}
      style={[center, {
        minHeight: 34,
        paddingHorizontal: 14,
        borderRadius: radius.round,
        backgroundColor: tab() === id ? ink.selected : ink.clear,
      }]}
    >
      <Text
        style={[type.label, { fontSize: 13, color: tab() === id ? ink.accent : ink.secondary }]}
      >
        {label}
      </Text>
    </Tap>
  );
  return (
    <View testID="track-info-panel">
      <View
        style={[row, {
          gap: 8,
          paddingLeft: 16,
          paddingRight: 7,
          paddingVertical: 4,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Text style={[type.title, { flex: 1, numberOfLines: 1 }]}>{t("Song information")}</Text>
        <Circle
          id="track-info-close"
          label={t("Close song information")}
          icon="close"
          size={17}
          press={p.close}
        />
      </View>
      <View style={[row, { gap: 4, paddingHorizontal: 12, paddingTop: 10 }]}>
        {choice("track", t("Song"))}
        {choice("playback", t("Playback"))}
      </View>
      <Scroll
        style={{ maxHeight: Math.max(160, windowSize().height - 280) }}
        contentStyle={{ padding: 16 }}
      >
        {onTrack() ? <TrackFacts item={now()} small /> : <PlaybackFacts />}
      </Scroll>
    </View>
  );
}

/** How the playing file reaches the speakers, and the server's plan for it. */
function PlaybackFacts() {
  const plan = () => planText(now());
  return (
    <View style={{ gap: 14 }}>
      <SignalPath item={now()} />
      {plan() ? <Facts rows={[[t("Playback"), plan()]]} /> : null}
    </View>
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

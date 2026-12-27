import { effect, Scroll, signal, type StyleProp, Text, type TextStyle, untracked, View } from "nsh";
import { t, tx } from "../i18n";
import { serverDetail } from "../api/library";
import { longDate, type Playable, time, trackQuality } from "../library";
import { ink, row, type } from "../theme";
import { toneScope } from "./ArtTone";
import { SongFiles } from "./SongFiles";
import { ArtView, Tip } from "./Controls";
import { FactColumns, Facts } from "./Details";
import { roleOrder, roles } from "./MusicCredits";
import { Modal } from "./Modal";

type Detail = Awaited<ReturnType<typeof serverDetail>>;

/** A track's tags and credits. The track details dialog and the player's track
 * information popover share it. No request until it shows. */
export function TrackFacts(p: { item: Playable; columns?: number }) {
  const tone = toneScope();
  const result = signal<{ id: string; detail?: Detail }>();
  const track = () => p.item.serverAudio;
  effect(() => {
    const id = track()?.id;
    if (!id) return;
    let active = true;
    void serverDetail(id).then(
      (detail) => {
        if (active) result.set({ id, detail });
      },
      () => {
        if (active) result.set({ id });
      },
    );
    return () => {
      active = false;
    };
  });
  const current = () => result()?.id === track()?.id ? result() : undefined;
  const item = () => current()?.detail?.item ?? track();
  const recording = () => current()?.detail?.recording;
  const music = () => {
    const id = track()?.id;
    return id ? current()?.detail?.music?.tracks[id] : undefined;
  };
  /** The roles that the recording's own tags below do not name. */
  const others = () =>
    roleOrder
      .filter((role) => !["composer", "lyricist", "performer"].includes(role))
      .map((role): [string, string] => {
        const names = [
          ...new Set(music()?.credits.filter((c) => c.role === role).map((c) => c.name)),
        ];
        return [roles()[role][names.length > 1 ? 1 : 0], names.join(", ")];
      });
  const movement = (
    work: { number?: number | null; total?: number | null; movement?: string | null },
  ) =>
    [
      work.number
        ? work.total
          ? t("{shown} of {all}", { shown: work.number, all: work.total })
          : String(work.number)
        : "",
      work.movement,
    ]
      .filter(Boolean).join(" · ");
  const artist = () => recording()?.artists.join(", ") || item()?.creator || p.item.subtitle;
  const release = () => recording()?.release_date || item()?.release_date;
  const rows = (): [string, string][] => {
    const tags = recording();
    const title = item();
    const original = tags?.original_date;
    const albumArtists = tags?.album_artists.join(", ");
    const performers = tags?.performers.join(", ");
    const date = release();
    return [
      [t("Album"), title?.parent_title || p.item.album?.title || ""],
      [t("Album artist"), albumArtists && albumArtists !== artist() ? albumArtists : ""],
      [
        t("Track"),
        title?.number
          ? (title.disc ? (t("Disc {disc}", { disc: title.disc }) + " · ") : "") + title.number
          : "",
      ],
      [
        tx("a composition", "Work"),
        music()?.works.map((w) => w.title).filter(Boolean).join(", ") ?? "",
      ],
      [t("Movement"), music()?.works.map(movement).filter(Boolean).join(", ") ?? ""],
      [t("Released"), date ? longDate(date) : String(title?.year ?? p.item.album?.year ?? "")],
      [t("Original"), original && original !== date ? longDate(original) : ""],
      [t("Genre"), title?.genres?.join(", ") || tags?.genres.join(", ") || ""],
      [t("Performers"), performers && performers !== artist() ? performers : ""],
      [t("Composers"), tags?.composers.join(", ") ?? ""],
      [t("Lyrics by"), tags?.lyricists.join(", ") ?? ""],
      ...others(),
      [t("Tempo"), tags?.bpm ? tags.bpm + " BPM" : ""],
      [t("Key"), tags?.musical_key ?? ""],
      [t("Label"), tags?.labels.join(", ") ?? ""],
      [t("Market"), tags?.country === "XW" ? t("Worldwide") : tags?.country ?? ""],
      [t("Catalog no."), tags?.catalog_number ?? ""],
      [t("Barcode"), tags?.barcode ?? ""],
      ["ISRC", tags?.isrcs.join(", ") ?? ""],
      [t("Rights"), tags?.copyright ?? ""],
    ];
  };
  const files = () => (
    <Each
      of={track()?.kind === "track" ? [track()!.id] : []}
      key={(id) => id}
    >
      {(id) => <SongFiles id={id()} />}
    </Each>
  );
  const length = () =>
    [time(p.item.duration), item()?.quality || trackQuality(p.item)].filter(Boolean).join(" · ");
  const waiting = () =>
    track() && !current()?.detail
      ? (
        <Text style={type.meta} accessibilityLiveRegion="polite">
          {current() ? t("Couldn’t load recording credits.") : t("Loading recording credits…")}
        </Text>
      )
      : null;
  if (untracked(() => p.columns)) {
    // The cover and the names on the left, the facts beside them.
    const cover = () => (p.columns! > 1 ? 230 : 120);
    const line = (text: string, style: StyleProp<TextStyle>) => (
      <View tooltip={text.length > 24 ? <Tip label={text} /> : undefined}>
        <Text style={[style, { numberOfLines: 2 }]}>{text}</Text>
      </View>
    );
    return (
      <View
        style={{
          flexDirection: p.columns! > 1 ? "row" : "column",
          alignItems: p.columns! > 1 ? "flex-start" : "stretch",
          gap: 28,
        }}
      >
        <View style={{ width: p.columns! > 1 ? 230 : undefined, gap: 14 }}>
          <View style={{ width: cover(), height: cover() }}>
            <ArtView src={p.item.image} radius={10} fallbackIcon="music" />
          </View>
          <View style={{ gap: 5 }}>
            {line(p.item.title, [type.section, { fontSize: 17 }])}
            {line(artist() ?? "", [type.label, { color: tone().accent }])}
            <Text style={type.meta}>{length()}</Text>
          </View>
          {files()}
        </View>
        <View style={{ flex: p.columns! > 1 ? 1 : undefined, minWidth: 0, gap: 14 }}>
          <FactColumns rows={rows()} columns={Math.max(1, p.columns! - 1)} />
          {waiting()}
        </View>
      </View>
    );
  }
  const art = 88;
  return (
    <View style={{ gap: 20 }}>
      <View style={[row, { gap: 16 }]}>
        <View style={{ width: art, height: art }}>
          <ArtView src={p.item.image} radius={8} fallbackIcon="music" />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={[type.section, { fontSize: 19 }]}>{p.item.title}</Text>
          <Text style={[type.label, { color: tone().accent }]}>{artist()}</Text>
          <Text style={type.meta}>{length()}</Text>
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: ink.rule }} />
      {files()}
      <Facts rows={rows()} />
      {waiting()}
    </View>
  );
}

// A track row's details dialog.
export function TrackDetails(p: { item: Playable; close: () => void }) {
  return (
    <Modal
      title={t("Song details")}
      label={t("Song details for {title}", { title: p.item.title })}
      closeId="track-details-close"
      close={p.close}
      width={560}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 22 }}>
        <TrackFacts item={p.item} />
      </Scroll>
    </Modal>
  );
}

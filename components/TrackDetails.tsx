import { effect, Scroll, signal, Text, View } from "nsh";
import { serverDetail } from "../api/library";
import { longDate, type Playable, time, trackQuality } from "../library";
import { ink, row, type } from "../theme";
import { ArtView } from "./Controls";
import { Facts } from "./Details";
import { Modal } from "./Modal";

type Detail = Awaited<ReturnType<typeof serverDetail>>;

/** A track's tags and credits. The track details dialog and the player's track
 * information popover share it. No request until it shows. */
export function TrackFacts(p: { item: Playable; small?: boolean }) {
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
      ["Album", title?.parent_title || p.item.album?.title || ""],
      ["Album artist", albumArtists && albumArtists !== artist() ? albumArtists : ""],
      ["Track", title?.number ? (title.disc ? `Disc ${title.disc} · ` : "") + title.number : ""],
      ["Released", date ? longDate(date) : String(title?.year ?? p.item.album?.year ?? "")],
      ["Original", original && original !== date ? longDate(original) : ""],
      ["Genre", title?.genres?.join(", ") || tags?.genres.join(", ") || ""],
      ["Performers", performers && performers !== artist() ? performers : ""],
      ["Composers", tags?.composers.join(", ") ?? ""],
      ["Lyrics by", tags?.lyricists.join(", ") ?? ""],
      ["Tempo", tags?.bpm ? tags.bpm + " BPM" : ""],
      ["Key", tags?.musical_key ?? ""],
      ["Label", tags?.labels.join(", ") ?? ""],
      ["Market", tags?.country === "XW" ? "Worldwide" : tags?.country ?? ""],
      ["Catalog no.", tags?.catalog_number ?? ""],
      ["Barcode", tags?.barcode ?? ""],
      ["ISRC", tags?.isrcs.join(", ") ?? ""],
      ["Rights", tags?.copyright ?? ""],
    ];
  };
  const art = p.small ? 56 : 88;
  return (
    <View style={{ gap: p.small ? 14 : 20 }}>
      <View style={[row, { gap: p.small ? 12 : 16 }]}>
        <View style={{ width: art, height: art }}>
          <ArtView src={p.item.image} radius={8} fallbackIcon="music" />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={[type.section, { fontSize: p.small ? 16 : 19 }]}>{p.item.title}</Text>
          <Text style={[type.label, { color: ink.accent }]}>{artist()}</Text>
          <Text style={type.meta}>
            {[time(p.item.duration), item()?.quality || trackQuality(p.item)].filter(Boolean).join(
              " · ",
            )}
          </Text>
        </View>
      </View>
      <View style={{ height: 1, backgroundColor: ink.rule }} />
      <Facts rows={rows()} />
      {track() && !current()?.detail
        ? (
          <Text style={type.meta} accessibilityLiveRegion="polite">
            {current() ? "Couldn’t load recording credits." : "Loading recording credits…"}
          </Text>
        )
        : null}
    </View>
  );
}

// A track row's details dialog.
export function TrackDetails(p: { item: Playable; close: () => void }) {
  return (
    <Modal
      title="Track details"
      label={"Track details for " + p.item.title}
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

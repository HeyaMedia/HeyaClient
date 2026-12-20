import { Text, View, type JSX } from "nsh";
import { count, longDate, time, trackQuality, type Playable } from "../library";
import { latest } from "../api/catalog";
import { isLoved, openAlbum, openTitle, playing, start, trackId } from "../store";
import { center, compact, ink, radius, row, type } from "../theme";
import { Action, Actions, Divider, MoreActions, PlaylistActions, addNext, addSongs, addToQueue, love, onPage } from "./Cards";
import { ArtView, Circle, Tap } from "./Controls";
import { Icon } from "./Icon";

// A small mono label for a file format, such as "FLAC 24/96".
export function QualityChip(p: { text: string }) {
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <Text style={[type.mono, { fontSize: 9.5, letterSpacing: 0.8 }]}>{p.text.toUpperCase()}</Text>
    </View>
  );
}

/** Column labels above a list of track rows. */
export function TrackHeader(p: { showArt?: boolean; columns?: boolean }) {
  const label = (text: string, style = {}) => <Text style={[type.mono, { fontSize: 10 }, style]}>{text}</Text>;
  return (
    <View
      style={[row, { gap: 14, paddingHorizontal: 12, height: 36, borderBottomWidth: 1, borderColor: ink.rule }]}
    >
      {label("#", { width: 23, textAlign: "center" })}
      {p.showArt ? <View style={{ width: 44 }} /> : null}
      {label("TITLE", { flex: 1.6 })}
      {p.columns && !compact() ? label("ALBUM", { flex: 1 }) : null}
      {p.columns && !compact() ? label("YEAR", { width: 44 }) : null}
      <View style={{ width: 44 }} />
      {label("TIME", { width: 44, textAlign: "right" })}
    </View>
  );
}

// One track or episode. The row plays it; the heart beside it loves a song.
// Its other actions open on a secondary click, a long press, or the More
// button.
export function TrackRow(p: {
  item: Playable;
  number: number;
  press: () => void;
  showArt?: boolean;
  description?: string;
  columns?: boolean;
  quality?: boolean;
  /** Leave out the heart and the actions, as in the queue panel. */
  bare?: boolean;
  /** More actions after the row's own, such as Remove from playlist. Called once for each menu. */
  more?: () => JSX.Element;
}) {
  const active = () => playing()?.id === p.item.id;
  const song = () => !!p.item.album;
  const loved = () => isLoved(trackId(p.item));
  const listening = () => {
    const record = latest(p.item.serverAudio);
    if (!record?.play_count) return "";
    const plays = count(record.play_count) + (record.play_count === 1 ? " play" : " plays");
    const last = record.last_played_at;
    return last ? plays + " · " + longDate(last.slice(0, 10)) : plays;
  };
  const actions = () => (
    <>
      <Action icon="play" label="Play" run={p.press} />
      <Action icon="playNext" label="Play next" run={() => addNext([p.item])} />
      <Action icon="queue" label="Add to queue" run={() => addToQueue([p.item])} />
      {song() ? <PlaylistActions add={(list) => void addSongs(list, [trackId(p.item)])} /> : null}
      {song() || p.item.artist ? <Divider /> : null}
      {song() ? (
        <Action
          icon={loved() ? "heartFilled" : "heart"}
          label={loved() ? "Remove from loved songs" : "Love"}
          run={() => love(p.item)}
        />
      ) : null}
      {p.item.artist && p.item.album && !onPage(p.item.album.id) ? (
        <Action icon="music" label="Go to album" run={() => openAlbum(p.item.artist!, p.item.album!)} />
      ) : null}
      {p.item.artist && !onPage(p.item.artist.id) ? (
        <Action icon="user" label="Go to artist" run={() => openTitle(p.item.artist!)} />
      ) : null}
      {p.more ? (
        <>
          <Divider />
          {p.more()}
        </>
      ) : null}
    </>
  );
  const line = (
    <View style={[row, { gap: 4, borderBottomWidth: 1, borderColor: ink.rule }]}>
      <Tap
        id={"track-" + p.item.id}
        press={p.press}
        label={"Play " + p.item.title}
        style={[
          row,
          {
            flex: 1,
            minWidth: 0,
            gap: 14,
            borderRadius: radius.button,
            paddingHorizontal: 12,
            minHeight: 52,
            paddingVertical: 8,
            backgroundColor: active() ? ink.selected : ink.clear,
          },
        ]}
      >
        <View style={[center, { width: 23 }]}>
          {active() ? (
            <Icon name="music" size={17} color={ink.accent} />
          ) : (
            <Text style={[type.meta, { fontVariant: ["tabular-nums"] }]}>{p.number}</Text>
          )}
        </View>
        {p.showArt ? (
          <View style={{ width: 44, height: 44 }}>
            <ArtView src={p.item.image} radius={6} />
          </View>
        ) : null}
        <View style={{ flex: 1.6, minWidth: 0, gap: 5 }}>
          <Text style={[type.title, { color: active() ? ink.accent : ink.text, numberOfLines: 1 }]}>
            {p.item.title}
          </Text>
          {p.quality && trackQuality(p.item) ? (
            <QualityChip text={trackQuality(p.item)!} />
          ) : p.description || p.showArt ? (
            <Text style={[type.meta, { numberOfLines: 2 }]}>{p.description ?? p.item.subtitle}</Text>
          ) : null}
          {!p.bare && listening() ? (
            <Text style={[type.meta, { numberOfLines: 1 }]}>{listening()}</Text>
          ) : null}
        </View>
        {p.columns && !compact() ? (
          <>
            <Text style={[type.meta, { flex: 1, minWidth: 0, color: ink.secondary, numberOfLines: 1 }]}>
              {p.item.album?.title ?? ""}
            </Text>
            <Text style={[type.meta, { width: 44, fontVariant: ["tabular-nums"] }]}>
              {p.item.album?.year ?? ""}
            </Text>
          </>
        ) : null}
      </Tap>
      {song() && !p.bare ? (
        <Circle
          id={"love-" + p.item.id}
          label={loved() ? "Remove " + p.item.title + " from loved songs" : "Love " + p.item.title}
          icon={loved() ? "heartFilled" : "heart"}
          size={16}
          selected={loved()}
          color={loved() ? ink.accent : ink.muted}
          press={() => love(p.item)}
        />
      ) : null}
      {!p.bare ? (
        <MoreActions id={"track-more-" + p.item.id} label={"More actions for " + p.item.title}>
          {actions()}
        </MoreActions>
      ) : null}
      <Text style={[type.time, { color: ink.muted, width: 48, textAlign: "right", paddingRight: 12 }]}>
        {time(p.item.duration)}
      </Text>
    </View>
  );
  return p.bare ? line : <Actions trigger={line}>{actions()}</Actions>;
}
export function Tracks(p: { items: Playable[]; showArt?: boolean; quality?: boolean; album?: string }) {
  return (
    <Each of={p.items} key={(v) => v.id}>
      {(t, i) => (
        <TrackRow
          item={t()}
          number={i() + 1}
          showArt={p.showArt}
          quality={p.quality}
          press={() => start(p.items, i(), !t().serverAudio, { album: p.album })}
        />
      )}
    </Each>
  );
}

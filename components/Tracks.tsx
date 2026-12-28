import {
  cleanup,
  computed,
  type JSX,
  keymap,
  platform,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
} from "nsh";
import { cancelStart, pressing, startingLabel, startsAt } from "../starting";
import { StartRing } from "./StartRing";
import { toneScope } from "./ArtTone";
import { capitals, later, plural, said, t, tx } from "../i18n";
import {
  count,
  leadArtist,
  longDate,
  type Playable,
  shortDate,
  time,
  trackQuality,
} from "../library";
import { latest, type MissingSong } from "../api/catalog";
import {
  canUnlearn,
  current,
  isLoved,
  isUnlearned,
  openAlbum,
  playing,
  react,
  reactions,
  rememberFocus,
  restoreFocus,
  start,
  trackId,
} from "../store";
import { focusTarget } from "../shell/focus";
import { center, compact, curve, fill, ink, raised, ring, rounding, row, tv, type } from "../theme";
import {
  Action,
  Actions,
  addNext,
  addSongs,
  addToQueue,
  Divider,
  learn,
  love,
  MoreActions,
  onPage,
  PlaylistActions,
} from "./Cards";
import { ArtView, Circle, Glow, Tap } from "./Controls";
import { openArtistOf } from "./KnownFor";
import { seedRadio } from "./PlayFrom";
import { columnWidth, showsColumn, type TrackColumn } from "./Columns";
import { Icon } from "./Icon";
import { ShareActions } from "./Share";
import { TrackDetails } from "./TrackDetails";
import { type TrackSelection, TrackSelectionBar, useTrackSelection } from "./TrackSelection";

/** What follows the pointer while a song is dragged to a new place. */
export function DragLabel(p: { text: string }) {
  return (
    <View
      style={{
        maxWidth: 280,
        paddingHorizontal: 12,
        paddingVertical: 8,
        ...rounding.button,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
    >
      <Text style={[type.label, { numberOfLines: 1 }]}>{p.text}</Text>
    </View>
  );
}

// A small mono label for a file format, such as "FLAC 24/96".
function QualityChip(p: { text: string }) {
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
      <Text style={[type.mono, { fontSize: 9.5, letterSpacing: 0.8 }]}>{capitals(p.text)}</Text>
    </View>
  );
}

const trackSortLabels = {
  title: later("title"),
  artist: later("artist"),
  album: later("album"),
  year: later("year"),
  duration: later("length"),
  added: later("recently added"),
};
export type TrackSortKey = keyof typeof trackSortLabels;
export type TrackSort = { key: TrackSortKey; order: "asc" | "desc" };
export type TrackSortControls = {
  picked: () => TrackSort | undefined;
  choose: (key: TrackSortKey) => void;
};

/** A cell of an optional column. */
function Cell(p: { id: TrackColumn; children: JSX.Element }) {
  return <View style={{ width: columnWidth(p.id), flexShrink: 0 }}>{p.children}</View>;
}

/** Column labels above a list of track rows. */
/** On a phone the spacing gives way to the title. */
const between = () => compact() ? 10 : 14;
const beside = () => compact() ? 0 : 4;
const edges = () => compact() ? { paddingLeft: 6, paddingRight: 4 } : { paddingHorizontal: 12 };

export function TrackHeader(p: { showArt?: boolean; columns?: boolean; sort?: TrackSortControls }) {
  const label = (text: string, style = {}) => (
    <Text style={[type.mono, { fontSize: 10 }, style]}>{text}</Text>
  );
  const sorting = () => p.columns ? p.sort : undefined;
  const direction = (key: TrackSortKey) => {
    const sort = sorting()?.picked();
    return sort?.key === key ? sort.order : undefined;
  };
  const buttons = new Map<TrackSortKey, ViewRef>();
  const column = (key: TrackSortKey, text: string, align: "left" | "right" | "center" = "left") => (
    <Tap
      id={"track-sort-" + key}
      label={t("Sort by {trackSortLabels}", { trackSortLabels: said(trackSortLabels[key]) })}
      tip={key === "added"}
      node={(node) => {
        buttons.set(key, node);
      }}
      press={() => {
        buttons.get(key)?.focus();
        sorting()?.choose(key);
      }}
      selected={direction(key) !== undefined}
      style={[row, {
        minHeight: compact() ? 22 : 36,
        alignSelf: "stretch",
        justifyContent: align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center",
        paddingRight: align === "right" ? 12 : 0,
        gap: 2,
        ...rounding.button,
      }]}
    >
      {label(text, { color: direction(key) ? ink.accent : ink.muted })}
      {direction(key) ? label(direction(key) === "asc" ? "↑" : "↓", { color: ink.accent }) : null}
    </Tap>
  );
  // Match the row's number, art, title, album, year, heart, More and time.
  return (
    <View
      style={[row, {
        gap: beside(),
        height: sorting() && compact() ? 46 : 36,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <View style={[row, { flex: 1, minWidth: 0, gap: between() }, edges()]}>
        {p.showArt && compact() ? null : label("#", { width: 23, textAlign: "center" })}
        {p.showArt ? <View style={{ width: 44 }} /> : null}
        {sorting()
          ? (
            <View
              style={compact()
                ? { flex: 1.6, minWidth: 0 }
                : [row, { flex: 1.6, minWidth: 0, gap: 12 }]}
            >
              {column("title", capitals(t("Title")))}
              {column("artist", capitals(t("Artist")))}
            </View>
          )
          : label(capitals(t("Title")), { flex: 1.6 })}
        {p.columns && !compact()
          ? (
            <>
              {showsColumn("album")
                ? (
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {sorting()
                      ? column("album", capitals(t("Album")))
                      : label(capitals(t("Album")))}
                  </View>
                )
                : null}
              {showsColumn("year")
                ? (
                  <Cell id="year">
                    {sorting() ? column("year", capitals(t("Year"))) : label(capitals(t("Year")))}
                  </Cell>
                )
                : null}
              {showsColumn("added")
                ? (
                  <Cell id="added">
                    {sorting()
                      ? column("added", capitals(tx("heading of a narrow column", "Date added")))
                      : label(capitals(tx("heading of a narrow column", "Date added")))}
                  </Cell>
                )
                : null}
              {showsColumn("plays")
                ? (
                  <Cell id="plays">
                    {label(capitals(tx("heading of a narrow column", "Plays")))}
                  </Cell>
                )
                : null}
              {showsColumn("played")
                ? (
                  <Cell id="played">
                    {label(capitals(tx("heading of a narrow column", "Last played")))}
                  </Cell>
                )
                : null}
            </>
          )
          : null}
      </View>
      {p.columns && showsColumn("rating")
        ? <Cell id="rating">{label(capitals(t("Rating")), { textAlign: "center" })}</Cell>
        : null}
      {sorting() && compact()
        ? (
          <>
            <View style={{ width: tv() ? 56 : 44 }}>
              {column("album", capitals(t("Album")), "center")}
              {column("year", capitals(t("Year")), "center")}
            </View>
            <View style={{ width: 92 }}>
              {column("added", capitals(tx("heading of a narrow column", "Added")), "right")}
              {column("duration", capitals(tx("heading of a narrow column", "Time")), "right")}
            </View>
          </>
        )
        : (
          <>
            {/* The heart has no heading, so a long word may stand over it. */}
            <View style={{ width: (tv() ? 56 : 44) + beside() + 44 }}>
              {sorting() && !showsColumn("added")
                ? column("added", capitals(tx("heading of a narrow column", "Added")), "right")
                : null}
            </View>
            <View style={{ width: 48 }}>
              {sorting()
                ? column("duration", capitals(tx("heading of a narrow column", "Time")), "right")
                : label(capitals(tx("heading of a narrow column", "Time")), {
                  textAlign: "right",
                  paddingRight: 12,
                })}
            </View>
          </>
        )}
    </View>
  );
}

/** What the menu of a song offers, on a row and on a card. */
export function SongEntries(p: {
  item: Playable;
  press: () => void;
  /** The song stands in the queue already, and `more` holds what moves it there. */
  queued?: boolean;
  /** Shows the song's details. The caller holds that dialog, since the menu closes. */
  details: () => void;
  more?: () => JSX.Element;
}) {
  const song = () => !!p.item.album || p.item.serverAudio?.kind === "track";
  const loved = () => isLoved(trackId(p.item));
  return (
    <>
      <Action icon="play" label={t("Play")} run={p.press} />
      {p.queued ? p.more?.() : (
        <>
          <Action icon="playNext" label={t("Play next")} run={() => addNext([p.item])} />
          <Action icon="queue" label={t("Add to queue")} run={() => addToQueue([p.item])} />
        </>
      )}
      {song()
        ? <Action icon="radio" label={t("Song radio")} run={() => seedRadio(trackId(p.item))} />
        : null}
      {song()
        ? (
          <>
            <Action
              icon="thumbUp"
              label={reactions()[trackId(p.item)] === 1 ? t("Remove like") : t("Like")}
              run={() => react(trackId(p.item), 1)}
            />
            <Action
              icon="thumbDown"
              label={reactions()[trackId(p.item)] === -1
                ? t("Allow in mixes again")
                : t("Not for me")}
              run={() => react(trackId(p.item), -1)}
            />
          </>
        )
        : null}
      {song() ? <PlaylistActions add={(list) => void addSongs(list, [trackId(p.item)])} /> : null}
      {song() || p.item.artist ? <Divider /> : null}
      {song()
        ? (
          <Action
            icon={loved() ? "heartFilled" : "heart"}
            label={loved() ? t("Remove from loved songs") : t("Love")}
            run={() => love(p.item)}
          />
        )
        : null}
      {song() && canUnlearn()
        ? (
          <Action
            icon="autopilot"
            label={isUnlearned(trackId(p.item))
              ? t("Learn from this again")
              : t("Do not learn from this")}
            run={() => learn(p.item)}
          />
        )
        : null}
      {p.item.artist && p.item.album && !onPage(p.item.album.id)
        ? (
          <Action
            icon="music"
            label={t("Go to album")}
            run={() => openAlbum(p.item.artist!, p.item.album!)}
          />
        )
        : null}
      {leadArtist(p.item) && !onPage(leadArtist(p.item)!.id)
        ? <Action icon="user" label={t("Go to artist")} run={() => openArtistOf(p.item)} />
        : null}
      {p.item.serverAudio?.kind === "track" ? <ShareActions id={trackId(p.item)} /> : null}
      {song() ? <Action icon="info" label={t("Song details")} run={() => p.details()} /> : null}
      {p.more && !p.queued
        ? (
          <>
            <Divider />
            {p.more()}
          </>
        )
        : null}
    </>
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
  /** Who is on this track besides the page's own artist. */
  note?: string;
  /** Why the song is in this list. It takes the place of the line about its plays. */
  reason?: string;
  columns?: boolean;
  quality?: boolean;
  selection?: TrackSelection;
  /** Leave out the heart and the actions, as in the queue panel. */
  bare?: boolean;
  /** The list around the row has its own way to drag it. */
  fixed?: boolean;
  /** More actions after the row's own, such as Remove from playlist. Called once for each menu. */
  more?: () => JSX.Element;
}) {
  const over = signal(false);
  const tone = toneScope();
  const active = () => playing()?.id === p.item.id;
  const song = () => !!p.item.album || p.item.serverAudio?.kind === "track";
  const details = signal(false);
  const page = untracked(current);
  const target = focusTarget(() => true, () => false);
  const id = () => "track-" + p.item.id;
  // This row started a song that has not begun yet.
  const waits = computed(() => startsAt(id()));
  const selected = () => p.selection?.has(p.item.id) ?? false;
  const selecting = () => p.selection?.mode() || selected();
  let main: ViewRef | undefined;
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  const bind = () => {
    release();
    const selection = p.selection;
    if (!selection) return;
    const selectAll = () => void selection.selectAll();
    unbind = keymap.bind({
      "mod+a": selectAll,
      ...(platform.os === "web" ? { "meta+a": selectAll, "ctrl+a": selectAll } : {}),
      escape: selection.clear,
    }, { forFocus: true });
  };
  const loved = () => isLoved(trackId(p.item));
  const cell = (id: TrackColumn, text: string | number) => (
    <Cell id={id}>
      <Text style={[type.meta, { numberOfLines: 1, fontVariant: ["tabular-nums"] }]}>{text}</Text>
    </Cell>
  );
  const date = (value?: string | null) => (value ? shortDate(value.slice(0, 10)) : "");
  const record = () => latest(p.item.serverAudio);
  const rate = (value: 1 | -1) => {
    const rated = () => reactions()[trackId(p.item)] === value;
    return (
      <Circle
        id={(value > 0 ? "rate-up-" : "rate-down-") + p.item.id}
        label={value > 0
          ? rated()
            ? t("Remove thumbs up: {title}", { title: p.item.title })
            : t("Thumbs up: {title}", { title: p.item.title })
          : rated()
          ? t("Remove thumbs down: {title}", { title: p.item.title })
          : t("Thumbs down: {title}", { title: p.item.title })}
        icon={value > 0 ? "thumbUp" : "thumbDown"}
        size={15}
        selected={rated()}
        color={rated() ? tone().accent : ink.muted}
        press={() => react(trackId(p.item), value)}
      />
    );
  };
  const listening = () => {
    // The columns show the same when they are on.
    if (p.columns && (showsColumn("plays") || showsColumn("played"))) return "";
    const record = latest(p.item.serverAudio);
    if (!record?.play_count) return "";
    const plays = plural([record.play_count, count(record.play_count)], "{n} play", "{n} plays");
    const last = record.last_played_at;
    return last ? plays + " · " + longDate(last.slice(0, 10)) : plays;
  };
  const actions = () => (
    <SongEntries
      item={p.item}
      press={p.press}
      details={() => details.set(true)}
      more={p.more}
    />
  );
  // A chosen row brings the other chosen songs along.
  const dragged = () => selected() ? untracked(() => p.selection!.selected().slice()) : [p.item];
  const check = () => (
    <View
      style={[center, {
        width: 18,
        height: 18,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: selected() ? tone().accent : ink.muted,
      }]}
    >
      {selected() ? <Icon name="check" size={14} color={tone().accent} /> : null}
    </View>
  );
  const line = (
    <View
      dragValue={p.fixed || !song() ? undefined : { songs: dragged().map(trackId) }}
      dragPreview={p.fixed || !song() ? undefined : (
        <DragLabel
          text={selected() ? plural(dragged().length, "{n} song", "{n} songs") : p.item.title}
        />
      )}
      onFocusIn={p.selection ? bind : undefined}
      onFocusOut={p.selection ? release : undefined}
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{ paddingBottom: 1 }}
    >
      {/* A faint line between songs, which gives way to the one that is pointed at. */}
      <View
        style={{
          position: "absolute",
          left: 12,
          right: 12,
          bottom: 0,
          height: 1,
          opacity: over() || active() ? 0 : 0.6,
          backgroundImage: ink.ruleFade,
        }}
      />
      {/* The highlight spans the buttons and the time as well. */}
      <View
        hoverStyle={active() ? {} : { backgroundColor: ink.hover }}
        style={[row, {
          gap: beside(),
          ...rounding.button,
          backgroundColor: selected() || active() ? tone().selected : ink.clear,
          ...(active() ? raised("raised", tone()) : {}),
        }]}
      >
        {active() ? <Glow on={over()} /> : null}
        {waits() ? <StartRing shape={rounding.button} inside /> : null}
        <View
          role="button"
          focusable
          testID={id()}
          accessibilityLabel={waits()
            ? startingLabel()
            : p.selection?.mode()
            ? selected()
              ? t("Deselect {title}", { title: p.item.title })
              : t("Select {title}", { title: p.item.title })
            : t("Play {title}", { title: p.item.title })}
          accessibilityState={{
            selected: p.selection ? selected() : undefined,
            busy: waits() || undefined,
          }}
          ref={(view) => {
            main = view;
            target.ref(view);
            restoreFocus(page, id(), view);
          }}
          onFocus={target.onFocus}
          onBlur={target.onBlur}
          onPress={(event) => {
            rememberFocus(id());
            if (p.selection?.press(p.item.id, event)) main?.focus();
            else if (untracked(waits)) cancelStart();
            else pressing(id(), p.press);
          }}
          focusVisibleStyle={ring()}
          activeStyle={{ opacity: 0.72 }}
          style={[
            row,
            {
              flex: 1,
              minWidth: 0,
              gap: between(),
              ...rounding.button,
              minHeight: 52,
              paddingVertical: 8,
              cursor: "pointer",
            },
            edges(),
          ]}
        >
          {p.showArt && compact() ? null : (
            <View style={[center, { width: 23 }]}>
              {selecting()
                ? check()
                : active()
                ? <Icon name="music" size={17} color={tone().accent} />
                : over() && !p.showArt
                ? <Icon name="play" size={15} color={tone().accent} />
                : (
                  <Text
                    style={[
                      type.meta,
                      { fontVariant: ["tabular-nums"], numberOfLines: 1 },
                      // Places in a list of all songs can have six digits.
                      p.number >= 1e4 ? { fontSize: p.number >= 1e5 ? 9 : 10 } : {},
                    ]}
                  >
                    {p.number}
                  </Text>
                )}
            </View>
          )}
          {p.showArt
            ? (
              <View style={[center, { width: 44, height: 44 }]}>
                {compact() && selecting() ? check() : (
                  <View style={{ width: 44, height: 44 }}>
                    <ArtView src={p.item.image} radius={6} stands />
                    {over() && !selecting() && !active()
                      ? (
                        <View
                          style={[fill, center, { borderRadius: 6, backgroundColor: ink.artPill }]}
                        >
                          <Icon name="play" size={17} color={ink.onArt} />
                        </View>
                      )
                      : null}
                  </View>
                )}
              </View>
            )
            : null}
          <View style={{ flex: 1.6, minWidth: 0, gap: 5 }}>
            <Text
              style={[type.title, { color: active() ? tone().accent : ink.text, numberOfLines: 1 }]}
            >
              {p.item.title}
              {/* On the same line, because rows of a long list all have one height. */}
              {p.item.serverAudio?.known_as
                ? (
                  <Text style={{ color: ink.muted, fontWeight: 400 }}>
                    {"   " + p.item.serverAudio.known_as}
                  </Text>
                )
                : null}
            </Text>
            {p.note ? <Text style={[type.meta, { numberOfLines: 1 }]}>{p.note}</Text> : null}
            {p.quality && trackQuality(p.item)
              ? <QualityChip text={trackQuality(p.item)!} />
              : p.description || p.showArt
              ? (
                <Text style={[type.meta, { numberOfLines: 2 }]}>
                  {p.description ?? p.item.subtitle}
                </Text>
              )
              : null}
            {p.reason
              ? (
                <Text
                  testID={"reason-" + p.item.id}
                  style={[type.meta, { color: ink.muted, fontSize: 12, numberOfLines: 1 }]}
                >
                  {p.reason}
                </Text>
              )
              : !p.bare && listening()
              ? <Text style={[type.meta, { numberOfLines: 1 }]}>{listening()}</Text>
              : null}
          </View>
          {p.columns && !compact()
            ? (
              <>
                {showsColumn("album")
                  ? (
                    <Text
                      style={[type.meta, {
                        flex: 1,
                        minWidth: 0,
                        color: ink.secondary,
                        numberOfLines: 1,
                      }]}
                    >
                      {p.item.album?.title ?? ""}
                    </Text>
                  )
                  : null}
                {showsColumn("year") ? cell("year", p.item.album?.year || "") : null}
                {showsColumn("added") ? cell("added", date(record()?.added_at)) : null}
                {showsColumn("plays") ? cell("plays", record()?.play_count || "") : null}
                {showsColumn("played") ? cell("played", date(record()?.last_played_at)) : null}
              </>
            )
            : null}
        </View>
        {p.columns && !p.bare && showsColumn("rating")
          ? (
            <Cell id="rating">
              {song()
                ? <View style={[row, { justifyContent: "center" }]}>{rate(1)}{rate(-1)}</View>
                : null}
            </Cell>
          )
          : null}
        {song() && !p.bare
          ? (
            <Circle
              id={"love-" + p.item.id}
              label={loved()
                ? t("Remove {title} from loved songs", { title: p.item.title })
                : t("Love {title}", { title: p.item.title })}
              icon={loved() ? "heartFilled" : "heart"}
              size={16}
              plain
              selected={loved()}
              color={loved() ? tone().accent : ink.muted}
              press={() => love(p.item)}
            />
          )
          : null}
        {!p.bare
          ? (
            <MoreActions
              id={"track-more-" + p.item.id}
              label={t("More actions for {title}", { title: p.item.title })}
            >
              {actions()}
            </MoreActions>
          )
          : null}
        <Text
          style={[type.time, {
            color: ink.muted,
            width: 48,
            textAlign: "right",
            // An hour and more takes the whole column.
            paddingRight: p.item.duration >= 3600 ? 0 : 12,
            numberOfLines: 1,
          }]}
        >
          {time(p.item.duration)}
        </Text>
      </View>
    </View>
  );
  if (p.bare) return line;
  return (
    <>
      <Actions trigger={line} refocus={() => main?.focus()}>{actions()}</Actions>
      {details() ? <TrackDetails item={p.item} close={() => details.set(false)} /> : null}
    </>
  );
}
/** An entry of a playlist from elsewhere that has no song here. */
export function MissingRow(p: { song: MissingSong }) {
  const unsure = () => p.song.state === "unsure";
  const says = () => unsure() ? t("Not sure which song") : t("Not in your library");
  const about = () => [p.song.artist, p.song.album].filter(Boolean).join("  ·  ");
  return (
    <View
      testID={"missing-song-" + p.song.position}
      accessible
      accessibilityLabel={[p.song.title, p.song.artist, says()].filter(Boolean).join(", ")}
      style={[row, {
        gap: between(),
        minHeight: 52,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }, edges()]}
    >
      {compact() ? null : <View style={{ width: 23 }} />}
      <View
        style={[center, {
          width: 44,
          height: 44,
          borderRadius: 6,
          borderCurve: curve(),
          borderWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Icon name="music" size={17} color={ink.muted} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text style={[type.title, { color: ink.muted, numberOfLines: 1 }]}>{p.song.title}</Text>
        {about() ? <Text style={[type.meta, { numberOfLines: 1 }]}>{about()}</Text> : null}
      </View>
      <Text style={[type.meta, { maxWidth: compact() ? 84 : 200, textAlign: "right" }]}>
        {says()}
      </Text>
    </View>
  );
}
/**
 * The printed track numbers of an album and a heading for each of its discs.
 * A missing track leaves a gap. Without usable numbers, rows count from one.
 */
export function printedNumbers(tracks: { id: string; number?: number; disc?: number }[]) {
  const numbers: Record<string, number> = {};
  const discs: Record<string, string> = {};
  const places = new Set(tracks.map((subject) => (subject.disc ?? 1) + "-" + subject.number));
  if (tracks.some((subject) => !subject.number) || places.size < tracks.length) {
    return { numbers, discs };
  }
  const several = new Set(tracks.map((subject) => subject.disc ?? 1)).size > 1;
  let disc = 0;
  for (const subject of tracks) {
    numbers[subject.id] = subject.number!;
    if (several && (subject.disc ?? 1) !== disc) {
      discs[subject.id] = t("Disc {disc}", { disc: subject.disc ?? 1 });
    }
    disc = subject.disc ?? 1;
  }
  return { numbers, discs };
}

export function Tracks(
  p: {
    items: Playable[];
    showArt?: boolean;
    quality?: boolean;
    album?: string;
    /** Notes and headings by track ID; a heading stands above its track. */
    notes?: Record<string, string>;
    headings?: Record<string, string>;
    /** Track numbers by track ID. Without them, rows count from one. */
    numbers?: Record<string, number>;
  },
) {
  const selection = useTrackSelection(() => p.items);
  return (
    <>
      {p.items.length ? <TrackSelectionBar selection={selection} /> : null}
      <Each of={p.items} key={(v) => v.id}>
        {(subject, i) => (
          <>
            {p.headings?.[trackId(subject())]
              ? (
                <Text
                  role="header"
                  style={[type.label, {
                    color: ink.accent,
                    paddingHorizontal: 12,
                    paddingTop: i() ? 22 : 6,
                    paddingBottom: 8,
                  }]}
                >
                  {p.headings[trackId(subject())]}
                </Text>
              )
              : null}
            <TrackRow
              item={subject()}
              number={p.numbers?.[trackId(subject())] ?? i() + 1}
              showArt={p.showArt}
              quality={p.quality}
              note={p.notes?.[trackId(subject())]}
              selection={selection}
              press={() => start(p.items, i(), !subject().serverAudio, { album: p.album })}
            />
          </>
        )}
      </Each>
    </>
  );
}

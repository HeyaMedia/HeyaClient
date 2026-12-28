import {
  cleanup,
  computed,
  type JSX,
  keymap,
  type MouseEvent,
  platform,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
} from "nsh";
import { toneScope } from "./ArtTone";
import { ContextMenu, Input, Menu, Submenu } from "nsh/base";
import { capitals, plural, sentences, t } from "../i18n";
import { fromServer } from "../i18n/server";
import {
  createList,
  ensureLists,
  listNameProblem,
  type ListResult,
  namedLists,
  toggleListItem,
} from "../api/lists";
import { type BrowseQuery, latest, songQueue } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import {
  caption,
  cover,
  movieItem,
  type Playable,
  seasonName,
  seriesEpisodes,
  songArtists,
  time,
} from "../library";
import { openById } from "./KnownFor";
import type { Art, Artist, Audiobook, Book, ScreenTitle, Season, Series, Title } from "../model";
import {
  addUpNext,
  current,
  enqueue,
  isLovedArtist,
  isUnlearned,
  isWatched,
  listening,
  lovedSection,
  markItemWatched,
  markSeasonWatched,
  markWatched,
  nextItem,
  openAlbum,
  openAudiobook,
  openEpisode,
  openPlaylist,
  openSeason,
  openTitle,
  playedFraction,
  playing,
  playSeason,
  playVideo,
  positions,
  type QueueSource,
  readBook,
  type Resume,
  resumeAt,
  saved,
  seasonNext,
  seasonWatched,
  setContinueHidden,
  start,
  toggleLoved,
  toggleLovedArtist,
  toggleSaved,
  toggleUnlearned,
  trackId,
  type WatchedUndo,
} from "../store";
import { readingPlace } from "../reading";
import { addToPlaylist, createPlaylist, playlists, songPlaylists } from "../api/playlists";
import { type EditFailure } from "../api/edits";
import {
  center,
  compact,
  curve,
  eases,
  fieldText,
  fill,
  ink,
  popupGlass,
  radius,
  raised,
  reduceMotion,
  risen,
  rounding,
  row,
  sunken,
  type,
} from "../theme";
import { BookCover } from "./BookCover";
import { ArtView, Button, Glow, iconTip, menuRing, Progress, Tap } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import { MenuDivider, MenuRow, menuSurface } from "./Menu";
import { ShareActions } from "./Share";
import { Modal, modalScope } from "./Modal";
import { notify } from "./Toast";
import { collectTracks } from "./MusicTracks";

// Every card rises a little under the pointer. With reduced motion it only fades.
export const lift = (): ViewStyle =>
  reduceMotion() ? { opacity: 0.86 } : { transform: "translateY(-3px)" };
/** The same for a card that is one box: its shadow grows as well. */
export const liftBox = (): ViewStyle => ({ ...lift(), boxShadow: ink.coverRisen });
export const motion: ViewStyle = {
  transitionProperty: "opacity, transform, box-shadow",
  transitionDuration: 140,
};

/** One action in a card's or row's menu. */
export function Action(p: { label: string; icon: SymbolName; run: () => void; danger?: boolean }) {
  return (
    <MenuRow
      id={"action-" + p.label}
      icon={p.icon}
      label={p.label}
      danger={p.danger}
      run={p.run}
    />
  );
}
export const Divider = MenuDivider;
/** Says why a music edit failed. For one the server did not confirm, Try
 * again sends the same edit; `ok` then says what it did. */
export function tell(failed: EditFailure | null, lead = "", ok?: () => void) {
  if (!failed) return ok?.();
  const again = failed.again;
  notify(sentences(lead.trim(), failed.text), {
    tone: "poor",
    action: again
      ? { label: t("Try again"), run: () => void again().then((next) => tell(next, lead, ok)) }
      : undefined,
  });
}
/** Adds songs by `trackId` to a playlist, or to a new one when `list` is
 * unset, as the player's playlist button does. A server names the new one. */
export async function addSongs(list: string | undefined, ids: string[]) {
  if (list) {
    const name = playlists().find((l) => l.id === list)?.name ?? t("the playlist");
    tell(
      await addToPlaylist(list, ids),
      t("Could not add to {name}.", { name }),
      () => notify(t("Added to {name}", { name })),
    );
    return;
  }
  const made = await createPlaylist(undefined, ids);
  tell(
    made.failure,
    t("Could not create a playlist."),
    () => notify(t("Added to {name}", { name: made.name! })),
  );
}
/** Loves or unloves a song, and says why when the server refuses. */
export function love(item: Playable) {
  void toggleLoved(trackId(item)).then((failed) => tell(failed));
}
/** Leaves the plays of a song out of what Heya learns, or takes them in again. */
export function learn(item: Playable) {
  const id = trackId(item);
  const off = !isUnlearned(id);
  void toggleUnlearned(id).then((failed) =>
    tell(failed, "", () =>
      notify(
        off
          ? t("Heya does not learn from {name}. New mixes pass over its plays.", {
            name: item.title,
          })
          : t("Heya learns from {name} again", { name: item.title }),
        { action: { label: t("Undo"), run: () => learn(item) } },
      ))
  );
}
/** Apply a single loved state, even to a mixed selection. */
export async function loveSongs(ids: string[], on: boolean) {
  const version = sessionVersion();
  const changes = [...new Set(ids)];
  try {
    for (let i = 0; i < changes.length && sessionVersion() === version; i += 100) {
      await lovedSection.run({ op: on ? "add" : "remove", items: changes.slice(i, i + 100) });
    }
  } catch (error) {
    if (sessionVersion() === version) {
      notify(t("Could not update loved songs. {error}", { error: describe(error) }), {
        tone: "poor",
      });
    }
  }
}
// Queue changes say so. With nothing playing they start playback, which
// shows by itself.
export function addToQueue(items: Playable[]) {
  const quiet = !playing();
  enqueue(items);
  if (!quiet) notify(t("Added to queue"));
}
export function addNext(items: Playable[]) {
  const quiet = !playing();
  addUpNext(items);
  if (!quiet) notify(t("Queued to play next"));
}
/** Names a watched change. Its Undo puts back what the change replaced, once the server has answered. */
export function watchedNotice(text: string, change: Promise<WatchedUndo | undefined | null>) {
  const withdraw = notify(text, {
    action: {
      label: t("Undo"),
      run: () =>
        void change.then(async (undo) => {
          const kept = undo ? await undo() : 0;
          if (kept) {
            notify(
              plural(
                kept,
                "{n} episode played since kept its progress.",
                "{n} episodes played since kept their progress.",
              ),
            );
          }
        }),
    },
  });
  // The app shows the error of a change that failed.
  void change.then((undo) => {
    if (undo === null) withdraw();
  });
}
/** Marks a title watched or unwatched and says so, with Undo. */
export function toggleWatched(subject: ScreenTitle) {
  const on = !isWatched(subject);
  watchedNotice(
    on
      ? t("Marked {title} as watched", { title: subject.title })
      : t("Marked {title} as unwatched", { title: subject.title }),
    markWatched(subject, on),
  );
}
/** "Season 2", or the season's own name. */
export const seasonTitle = (s: Season) => fromServer(s.title) ?? seasonName(s.number);
const seasonIndex = (series: Series, season: Season) =>
  series.seasons.findIndex((s) => s.id === season.id);
/** Marks a season watched or unwatched and says so, with Undo. */
export function toggleSeasonWatched(series: Series, season: Season) {
  const on = !seasonWatched(series, season);
  watchedNotice(
    on
      ? t("Marked {season} as watched", { season: seasonTitle(season) })
      : t("Marked {season} as unwatched", { season: seasonTitle(season) }),
    markSeasonWatched(series, seasonIndex(series, season), on),
  );
}
export const toggleList = (id: string) => {
  const had = saved().includes(id);
  toggleSaved(id);
  notify(had ? t("Removed from my list") : t("Added to my list"), {
    action: { label: t("Undo"), run: () => toggleSaved(id) },
  });
};
/** What the buttons over a card act on: a title, or one season of a series. */
export interface Preview {
  id: string;
  name: string;
  backdrop?: Art;
  play?: () => void;
  watched: boolean;
  /** Marks it. Left out for a part of a season, which has no mark of its own. */
  toggle?: () => void;
  /** Whether a list can hold it. */
  lists: boolean;
}
export const titlePreview = (subject: ScreenTitle): Preview => ({
  id: subject.id,
  name: subject.title,
  backdrop: subject.backdrop,
  play: () => playVideo(subject),
  watched: isWatched(subject),
  toggle: () => toggleWatched(subject),
  lists: true,
});
const seasonPlayable = (s: Season) =>
  s.server
    ? s.server.playable !== false && latest(s.server).total_count !== 0
    : !!s.episodes.length;
const seasonPreview = (series: Series, season: Season): Preview => ({
  id: season.id,
  name: series.title + " · " + seasonTitle(season),
  play: seasonPlayable(season) ? () => playSeason(series, season) : undefined,
  watched: seasonWatched(series, season),
  toggle: () => toggleSeasonWatched(series, season),
  lists: !!season.server,
});
/** "Add to playlist" with the playlists beside it. `add` receives a playlist ID, or none for a new playlist. */
export function PlaylistActions(p: { add: (list?: string) => void }) {
  return (
    <Submenu
      trigger={
        <MenuRow id="action-Add to playlist" icon="plus" label={t("Add to playlist")} items={[]} />
      }
    >
      <PlaylistEntries add={p.add} />
    </Submenu>
  );
}
function PlaylistEntries(p: { add: (id?: string) => void }) {
  return (
    <>
      <Each of={songPlaylists()} key={(l) => l.id}>
        {(l) => <Action icon="queue" label={l().name} run={() => p.add(l().id)} />}
      </Each>
      <Action icon="plus" label={t("New playlist")} run={() => p.add()} />
    </>
  );
}
export function PlaylistPicker(p: { add: (id?: string) => void }) {
  const focus = menuRing();
  return (
    <Menu
      accessibilityLabel={t("Add to playlist")}
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      style={{ ...rounding.button }}
      trigger={
        <View
          testID="selection-add-to-playlist"
          style={[eases(), row, {
            minHeight: 34,
            gap: 7,
            paddingHorizontal: 10,
            ...rounding.button,
          }, focus.style()]}
          hoverStyle={{ backgroundColor: ink.hover }}
        >
          <Icon name="plus" size={15} color={ink.text} />
          <Text style={type.label}>{t("Add to playlist")}</Text>
        </View>
      }
    >
      <PlaylistEntries add={p.add} />
    </Menu>
  );
}
/** "Add to list…" submenu for named lists, plus "New list…" to create one with this title. */
export function ListActions(p: { titleId: string; titleName: string; onNew: () => void }) {
  return (
    <Submenu
      trigger={
        <MenuRow id="action-Add to list…" icon="queue" label={t("Add to list…")} items={[]} />
      }
    >
      <NamedListEntries titleId={p.titleId} titleName={p.titleName} onNew={p.onNew} />
    </Submenu>
  );
}
function NamedListEntries(p: { titleId: string; titleName: string; onNew: () => void }) {
  void ensureLists();
  return (
    <>
      {/* The rules of a smart list decide what it holds. */}
      <Each of={namedLists().filter((l) => !l.rules)} key={(l) => l.id}>
        {(l) => (
          <Action
            icon={l().items.includes(p.titleId) ? "check" : "plus"}
            label={l().name}
            run={() => void toggleListItem(l().id, p.titleId, p.titleName)}
          />
        )}
      </Each>
      <Action icon="plus" label={t("New list…")} run={p.onNew} />
    </>
  );
}
/** A name field in a dialog. Its error is announced and read with the field. */
export function NameField(p: {
  id: string;
  label: string;
  value: () => string;
  change: (value: string) => void;
  error: () => string;
  hint: string;
  disabled?: () => boolean;
  submit: () => void;
  placeholder?: string;
  /** The error's test ID. */
  errorId?: string;
}) {
  const scope = modalScope();
  const note = signal<ViewRef | null>(null);
  return (
    <View style={{ gap: 7 }}>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(p.label)}</Text>
      <View
        style={{
          paddingHorizontal: 12,
          height: 44,
          justifyContent: "center",
          ...rounding.button,
          backgroundColor: ink.page,
          ...sunken(),
          borderWidth: 1,
          borderColor: p.error() ? ink.poor : ink.rule,
          opacity: p.disabled?.() ? 0.5 : 1,
        }}
        focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
      >
        <Input
          testID={p.id}
          accessibilityLabel={p.label}
          accessibilityDescribedBy={note()}
          value={p.value()}
          ref={(node) => scope.claim(node, "input")}
          onChange={(e) => {
            scope.changed();
            p.change(e.value);
          }}
          onSubmit={p.submit}
          submitBehavior="submit"
          placeholder={p.placeholder}
          readonly={p.disabled?.()}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          style={{
            height: 40,
            fontSize: fieldText(15),
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
          }}
        />
      </View>
      {p.error()
        ? (
          <Text
            ref={(node) => note.set(node)}
            testID={p.errorId}
            role="alert"
            style={[type.meta, { color: ink.poor }]}
          >
            {p.error()}
          </Text>
        )
        : (
          <Text ref={(node) => note.set(node)} style={[type.meta, { fontSize: 12 }]}>
            {p.hint}
          </Text>
        )}
    </View>
  );
}
export function NewListDialog(p: { titleId: string; titleName: string; close: () => void }) {
  const name = signal("");
  const checked = signal(false);
  const busy = signal(false);
  const serverError = signal("");
  const error = computed(() => serverError() || (checked() ? listNameProblem(name()) : ""));
  // An unconfirmed create is sent again unchanged while the name stays the same.
  let unsure: { name: string; again: () => Promise<ListResult> } | undefined;
  async function save() {
    if (untracked(busy)) return;
    checked.set(true);
    serverError.set("");
    if (listNameProblem(untracked(name))) return;
    busy.set(true);
    try {
      const typed = untracked(name);
      const result = unsure?.name === typed
        ? await unsure.again()
        : await createList(typed, [p.titleId], p.titleName);
      unsure = result.again ? { name: typed, again: result.again } : undefined;
      if (result.ok) p.close();
      else serverError.set(result.error || t("Could not create the list."));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("New list")}
      title={t("New list")}
      eyebrow={t("My lists")}
      closeId="close-card-new-list"
      close={p.close}
      width={440}
    >
      <View style={{ gap: 16 }}>
        <NameField
          id="card-list-name"
          label={t("List name")}
          value={name}
          change={(v) => {
            name.set(v);
            if (serverError()) serverError.set("");
          }}
          error={error}
          hint={t("Give each list its own name.")}
          placeholder={t("For example, Weekend movies")}
          disabled={busy}
          submit={() => void save()}
        />
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="card-list-cancel"
            quiet
            label={t("Cancel")}
            press={p.close}
            disabled={busy()}
          />
          <Button
            id="card-list-save"
            primary
            label={busy() ? t("Creating…") : t("Create list")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}
// Shift+F10 and the Menu key open the menu of the focused card or row, as
// WAI-ARIA has it, and so does Control-Return on macOS. NSH opens it itself
// on the web and Linux; a key binding covers macOS and Windows. Keymaps
// have no name for the Menu key, so its key event opens it. The view that
// listens sits around the menu, so the trigger takes the focus back on close.
const menuKeys = () => (platform.os === "macos" ? ["shift+f10", "ctrl+enter"] : ["shift+f10"]);
/** The actions of a card or row on a secondary click, a long press or a menu key. */
export function Actions(p: {
  trigger: JSX.Element;
  children: JSX.Element;
  /** Focuses the card again after a menu the keyboard opened, when the trigger itself takes no focus. */
  refocus?: () => void;
}) {
  const open = signal(false);
  let byKey = false;
  const show = () => {
    byKey = true;
    open.set(true);
  };
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);
  return (
    <View
      onFocusIn={() => {
        release();
        unbind = keymap.bind(Object.fromEntries(menuKeys().map((k) => [k, show])), {
          forFocus: true,
        });
      }}
      onFocusOut={release}
      onKeyDown={(e) => {
        if (e.key === "ContextMenu" && !e.modifiers.shift) show();
      }}
    >
      <ContextMenu
        open={open()}
        onOpenChange={(e) => open.set(e.open)}
        onClose={() => {
          if (byKey) queueMicrotask(() => p.refocus?.());
          byKey = false;
        }}
        popupMacos={popupGlass()}
        popupStyle={menuSurface()}
        trigger={p.trigger}
      >
        {p.children}
      </ContextMenu>
    </View>
  );
}
/** The same actions behind a visible button, for the keyboard and for touch. */
export function MoreActions(
  p: {
    id: string;
    label: string;
    children: JSX.Element;
    /** A round surface, for a row of round buttons. */
    filled?: boolean;
  },
) {
  // The title stands beside the button already.
  const tip = iconTip(() => t("More actions"));
  const focus = menuRing();
  const over = signal(false);
  const tone = toneScope();
  return (
    <Menu
      accessibilityLabel={p.label}
      tooltip={tip.tooltip()}
      onFocusIn={() => {
        tip.focus();
        focus.focus();
      }}
      onFocusOut={() => {
        tip.blur();
        focus.blur();
      }}
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      style={{ borderRadius: radius.round }}
      trigger={
        <View
          testID={p.id}
          style={[center, {
            width: 44,
            height: 44,
            borderRadius: radius.round,
            backgroundColor: p.filled ? ink.glass : ink.clear,
            ...(p.filled ? raised("raised", tone()) : eases()),
          }, focus.style()]}
          onMouseEnter={() => over.set(true)}
          onMouseLeave={() => over.set(false)}
          hoverStyle={p.filled ? risen("raised", tone()) : { backgroundColor: ink.hover }}
        >
          {p.filled
            ? <Glow on={over()} color={tone().light} shape={{ borderRadius: radius.round }} />
            : null}
          <Icon name="more" size={p.filled ? 21 : 17} color={p.filled ? ink.text : ink.muted} />
        </View>
      }
    >
      {p.children}
    </Menu>
  );
}
/** Whether the page on screen is the title or album with this ID, so a menu leaves out a link to it. */
export function onPage(id: string) {
  const route = current().route;
  return (route.page === "detail" && route.title.id === id) ||
    (route.page === "album" && route.album.id === id);
}

/** Saves songs as a playlist and offers to open it. Answers with what went wrong, for the dialog. */
export async function saveSongs(name: string, songs: readonly Playable[], opening?: () => void) {
  const made = await createPlaylist(name, songs.map(trackId));
  if (made.failure) return made.failure;
  notify(
    plural(songs.length, "Saved {n} song to {name}", "Saved {n} songs to {name}", {
      name: made.name!,
    }),
    {
      tone: "good",
      action: {
        label: t("Open"),
        run: () => {
          opening?.();
          openPlaylist(made.id!);
        },
      },
    },
  );
  return null;
}

type WithTracks = (run: (tracks: Playable[]) => void) => void;

function SongActions(p: {
  songs: WithTracks;
  /** The first songs, where the queue reads the rest by itself. */
  first?: WithTracks;
  source: () => QueueSource;
  children?: JSX.Element;
}) {
  return (
    <>
      <Action
        icon="play"
        label={t("Play")}
        run={() => {
          const source = p.source();
          (p.first ?? p.songs)((tracks) => start(tracks, 0, true, { source }));
        }}
      />
      {p.children}
      <Action icon="playNext" label={t("Play next")} run={() => p.songs(addNext)} />
      <Action icon="queue" label={t("Add to queue")} run={() => p.songs(addToQueue)} />
      <PlaylistActions
        add={(list) => p.songs((tracks) => void addSongs(list, tracks.map(trackId)))}
      />
    </>
  );
}

function DestinationMenu(p: {
  label: string;
  icon: SymbolName;
  entries: () => { id: string; label: string; open: () => void }[] | undefined;
  load?: () => void;
  error?: () => string;
}) {
  return (
    <Submenu
      onOpenChange={({ open }) => {
        if (open) p.load?.();
      }}
      trigger={<MenuRow id={"action-" + p.label} icon={p.icon} label={p.label} items={[]} />}
    >
      <Each of={p.entries() ?? []} key={(item) => item.id}>
        {(item) => <Action icon={p.icon} label={item().label} run={item().open} />}
      </Each>
      {!p.entries()?.length
        ? (
          <Text style={[type.meta, { paddingVertical: 9, paddingHorizontal: 12 }]}>
            {p.error?.() || (!p.entries() ? t("Loading…") : t("No matches"))}
          </Text>
        )
        : null}
    </Submenu>
  );
}

export function ArtistActions(p: {
  artist: Artist;
  trigger: JSX.Element;
  songs?: WithTracks;
  refocus?: () => void;
  children?: JSX.Element;
}) {
  const read = (run: (tracks: Playable[]) => void, load: typeof collectTracks) => {
    if (p.songs) return p.songs(run);
    const artist = p.artist;
    void load({
      view: "library",
      group: "songs",
      sort: "sequence",
      limit: 100,
      offset: 0,
      id: artist.id,
    })
      .then((tracks) => {
        if (tracks.length) run(tracks);
      })
      .catch((error) =>
        notify(t("Could not load the songs. {error}", { error: describe(error) }), { tone: "poor" })
      );
  };
  const songs: WithTracks = (run) => read(run, collectTracks);
  const first: WithTracks = (run) => read(run, songQueue);
  const loved = () => isLovedArtist(p.artist.id);
  const source = () => {
    const artist = p.artist;
    return { name: artist.title, open: () => openTitle(artist) };
  };
  return (
    <Actions trigger={p.trigger} refocus={p.refocus}>
      {p.artist.albums.length || p.artist.server?.children
        ? <SongActions songs={songs} first={first} source={source}>{p.children}</SongActions>
        : null}
      <Action
        icon={loved() ? "heartFilled" : "heart"}
        label={loved() ? t("Remove from loved artists") : t("Love artist")}
        run={() => void toggleLovedArtist(p.artist.id).then((failed) => tell(failed))}
      />
      <Divider />
      <Action icon="user" label={t("Open")} run={() => openTitle(p.artist)} />
      <ShareActions quiet id={p.artist.id} />
      {p.artist.albums.length
        ? (
          <DestinationMenu
            label={t("Go to album")}
            icon="music"
            entries={() =>
              p.artist.albums.map((album) => ({
                id: album.id,
                label: album.title,
                open: () => openAlbum(p.artist, album),
              }))}
          />
        )
        : null}
    </Actions>
  );
}

type PlaylistSource = {
  id: string;
  size?: number;
  /** Songs that rules pick, instead of a playlist's. */
  query?: BrowseQuery;
};
export function PlaylistCardActions(p: {
  source: PlaylistSource;
  name: string;
  trigger: JSX.Element;
  refocus?: () => void;
  open: () => void;
  /** Actions for a playlist of the listener's own, after the others. */
  children?: JSX.Element;
}) {
  const tracks = signal<Playable[] | undefined>();
  const problem = signal("");
  let request: Promise<Playable[]> | undefined;
  const load = () =>
    request ??= collectTracks(
      p.source.query ?? { view: "playlist", list: p.source.id },
    ).finally(() => {
      request = undefined;
    });
  const read = (run: (tracks: Playable[]) => void, from: Promise<Playable[]>) => {
    void from.then((items) => {
      if (items.length) run(items);
      else notify(t("This playlist has no songs."));
    }).catch((error) =>
      notify(t("Could not load the playlist. {error}", { error: describe(error) }), {
        tone: "poor",
      })
    );
  };
  const songs: WithTracks = (run) => read(run, load());
  // The queue cannot continue a list of rules, so that one plays from all of its songs.
  const first: WithTracks = (run) =>
    read(
      run,
      p.source.query
        ? load()
        : songQueue({ view: "playlist", group: "songs", list: p.source.id, limit: 100, offset: 0 }),
    );
  const destinations = () => {
    problem.set("");
    void load().then((items) => tracks.set(items)).catch(() => {
      tracks.set(undefined);
      problem.set(t("Could not load the playlist."));
    });
  };
  const links = (kind: "album" | "artist") => {
    const items = tracks();
    if (!items) return undefined;
    const unique = new Map<string, { id: string; label: string; open: () => void }>();
    for (const item of items) {
      const { artist, album } = item;
      if (!artist) continue;
      const targets = kind === "album" ? album ? [album] : [] : songArtists(item);
      for (const { id, title } of targets) {
        if (unique.has(id)) continue;
        const open = kind === "album"
          ? () => openAlbum(artist, album!)
          : id === artist.id
          ? () => openTitle(artist)
          : () => void openById(id);
        unique.set(id, { id, label: title, open });
      }
    }
    return [...unique.values()];
  };
  return (
    <Actions trigger={p.trigger} refocus={p.refocus}>
      {p.source.size !== 0
        ? (
          <>
            <SongActions
              songs={songs}
              first={first}
              source={() => ({ name: p.name, open: p.open })}
            />
            {p.source.id !== "loved"
              ? (
                <Action
                  icon="heart"
                  label={t("Love songs")}
                  run={() => songs((items) => void loveSongs(items.map(trackId), true))}
                />
              )
              : null}
            <Action
              icon="heartFilled"
              label={t("Remove from loved songs")}
              run={() => songs((items) => void loveSongs(items.map(trackId), false))}
            />
            <Divider />
            <DestinationMenu
              icon="music"
              label={t("Go to album")}
              entries={() => links("album")}
              load={destinations}
              error={problem}
            />
            <DestinationMenu
              icon="user"
              label={t("Go to artist")}
              entries={() => links("artist")}
              load={destinations}
              error={problem}
            />
          </>
        )
        : null}
      <Action icon="queue" label={t("Open")} run={p.open} />
      {p.children ?? null}
    </Actions>
  );
}

// Poster and square cards keep the title on the art over a fade, as the
// old client did. Round cards (people, artists) keep it below.
export function Card(p: {
  id: string;
  title: string;
  subtitle: string;
  src?: Art;
  press: () => void;
  shape?: "square" | "round" | "poster";
  saved?: boolean;
  watched?: boolean;
  /** How far through a movie or series the viewer is, from 0 to 1: a bar along the foot of the art. */
  progress?: number;
  /** The accessible name, when it says more than the title. */
  label?: string;
  badge?: string;
  icon?: SymbolName;
  /** Covers of a collection's items. Four or more show as a 2×2 grid instead of `src`. */
  collage?: readonly Art[];
  music?: PlaylistSource;
  /** Art of its own in place of `src`. It gets whether the pointer is over the card. */
  art?: (over: () => boolean) => JSX.Element;
  preview?: Preview;
  node?: (node: ViewRef) => void;
}) {
  const jacket = () => !p.src && (p.icon === "book" || p.icon === "headphones");
  const grid = () => (p.collage?.length ?? 0) >= 4;
  const round = () => p.shape === "round";
  const caption = (
    <View style={{ gap: 3, paddingHorizontal: round() ? 1 : 0 }}>
      <Text
        style={[
          type.title,
          {
            fontSize: 14,
            numberOfLines: round() ? 1 : 2,
            textAlign: round() ? "center" : "left",
            color: round() ? ink.text : ink.onArt,
          },
        ]}
      >
        {p.title}
      </Text>
      <Text
        style={[
          type.meta,
          {
            fontSize: 12,
            numberOfLines: 1,
            textAlign: round() ? "center" : "left",
            color: round() ? ink.secondary : ink.onArtSoft,
          },
        ]}
      >
        {p.subtitle}
      </Text>
    </View>
  );
  let main: ViewRef | undefined;
  const preview = p.preview && platform.desktop ? posterHover() : undefined;
  const createList = signal(false);
  const over = signal(false);
  const card = (
    <Tap
      label={p.label ?? p.title}
      id={p.id}
      press={p.press}
      node={(node) => {
        main = node;
        p.node?.(node);
      }}
      hover={preview ? { opacity: 1 } : lift()}
      style={[reduceMotion() ? undefined : motion, { gap: 10, ...rounding.art }]}
    >
      <View
        onMouseEnter={() => over.set(true)}
        onMouseLeave={() => over.set(false)}
        style={{
          aspectRatio: !p.shape || p.shape === "poster" ? 2 / 3 : 1,
          width: "100%",
          borderRadius: round() ? 500 : radius.art,
          borderCurve: curve(),
          overflow: "hidden",
          boxShadow: over() ? ink.coverRisen : ink.coverShadow,
          transitionProperty: "box-shadow",
          transitionDuration: reduceMotion() ? 0 : 140,
        }}
      >
        {p.art
          ? p.art(over)
          : jacket()
          ? <BookCover title={p.title} author={p.subtitle} square={p.shape === "square"} />
          : grid()
          ? <Collage items={p.collage!.slice(0, 4)} />
          : (
            <ArtView
              src={p.src ?? p.collage?.[0]}
              radius={round() ? 500 : radius.art}
              fallbackIcon={p.icon ?? (round() ? "user" : p.shape === "square" ? "music" : "movie")}
            />
          )}
        {preview?.primed() && p.preview?.backdrop
          ? (
            <View
              testID={p.id + "-backdrop"}
              style={[fill, {
                opacity: preview.shown() ? 1 : 0,
                pointerEvents: "none",
                transitionProperty: "opacity",
                transitionDuration: reduceMotion() ? 0 : 180,
              }]}
            >
              <ArtView src={p.preview.backdrop} transparent />
            </View>
          )
          : null}
        {!round()
          ? (
            <View
              style={[
                fill,
                {
                  backgroundImage: jacket() ? undefined : ink.caption,
                  ...rounding.art,
                  boxShadow: ink.coverEdge,
                  justifyContent: "space-between",
                  padding: 11,
                },
              ]}
            >
              <View style={[row, { justifyContent: "space-between" }]}>
                {p.badge
                  ? (
                    <Text
                      style={[
                        type.mono,
                        {
                          color: ink.onArt,
                          fontSize: 9.5,
                          paddingHorizontal: 7,
                          paddingVertical: 3,
                          borderRadius: 4,
                          backgroundColor: ink.badge,
                        },
                      ]}
                    >
                      {capitals(p.badge)}
                    </Text>
                  )
                  : <View />}
                <View style={[row, { gap: 5 }]}>
                  {p.watched
                    ? (
                      <View
                        style={[center, {
                          width: 27,
                          height: 27,
                          borderRadius: 14,
                          borderCurve: curve(),
                          backgroundColor: ink.artPill,
                        }]}
                      >
                        <Icon name="check" color={ink.onArtGood} size={15} />
                      </View>
                    )
                    : null}
                  {p.saved
                    ? (
                      <View
                        style={[center, {
                          width: 27,
                          height: 27,
                          borderRadius: 14,
                          borderCurve: curve(),
                          backgroundColor: ink.artPill,
                        }]}
                      >
                        <Icon name="bookmark" color={ink.onArtAccent} size={15} />
                      </View>
                    )
                    : null}
                </View>
              </View>
              {jacket() ? null : caption}
            </View>
          )
          : null}
        {p.progress
          ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                bottom: 0,
                height: 4,
                backgroundColor: ink.track,
              }}
            >
              <View
                style={{
                  width: `${Math.min(1, p.progress) * 100}%` as const,
                  height: 4,
                  backgroundColor: ink.primary,
                }}
              />
            </View>
          )
          : null}
      </View>
      {round() ? caption : null}
    </Tap>
  );
  if (p.music) {
    return (
      <PlaylistCardActions
        source={p.music}
        name={p.title}
        trigger={card}
        refocus={() => main?.focus()}
        open={p.press}
      />
    );
  }
  if (!preview) return card;
  return (
    <>
      <View onMouseEnter={preview.enter} onMouseLeave={preview.leave}>
        {card}
        {preview.shown()
          ? (
            <PosterActions
              id={p.id}
              item={p.preview!}
              setMenu={preview.setMenu}
              onNew={() => createList.set(true)}
            />
          )
          : null}
      </View>
      {createList()
        ? (
          <NewListDialog
            titleId={p.preview!.id}
            titleName={p.preview!.name}
            close={() => createList.set(false)}
          />
        )
        : null}
    </>
  );
}
/** Four covers in a 2×2 grid, as playlists show them. */
export function Collage(p: { items: readonly Art[] }) {
  return (
    <View style={[fill, { flexDirection: "row", flexWrap: "wrap" }]}>
      <Each of={p.items}>
        {(src) => (
          <View style={{ width: "50%", height: "50%" }}>
            <ArtView src={src()} />
          </View>
        )}
      </Each>
    </View>
  );
}
/** The title context menu (Play/Resume, Open, watched state, My list, and named lists with New list dialog). */
export function TitleActions(p: {
  item: Title;
  trigger: JSX.Element;
  /** Runs when "Open" is selected; defaults to `openTitle(item)`. */
  open?: (item: Title) => void;
  /** Focuses the card or row again after a keyboard-opened menu closes. */
  refocus?: () => void;
}) {
  const screen = () =>
    p.item.kind === "movie" || p.item.kind === "tv" || p.item.kind === "anime" ? p.item : undefined;
  // A new copy of the title keeps an open menu as it is.
  const video = computed(() => !!screen());
  const next = () => nextItem(screen()!);
  const started = computed(() => video() && resumeAt(next()) > 0);
  const creating = signal<{ id: string; title: string } | undefined>();
  return (
    <>
      <Actions trigger={p.trigger} refocus={p.refocus}>
        {video()
          ? (
            <>
              <Action
                icon="play"
                label={started() ? t("Resume") : t("Play")}
                run={() => playVideo(screen()!)}
              />
              {started()
                ? (
                  <Action
                    icon="restart"
                    label={t("Play from start")}
                    run={() => playVideo(screen()!, next(), true)}
                  />
                )
                : null}
              <Divider />
            </>
          )
          : null}
        <Action
          icon="info"
          label={t("Open")}
          run={() => (p.open ? p.open(p.item) : openTitle(p.item))}
        />
        <ShareActions quiet id={p.item.id} />
        <Divider />
        {video()
          ? (
            <Action
              icon="check"
              label={isWatched(screen()!) ? t("Mark as unwatched") : t("Mark as watched")}
              run={() => toggleWatched(screen()!)}
            />
          )
          : null}
        <Action
          icon={saved().includes(p.item.id) ? "bookmark" : "plus"}
          label={saved().includes(p.item.id) ? t("Remove from my list") : t("Add to my list")}
          run={() => toggleList(p.item.id)}
        />
        <ListActions
          titleId={p.item.id}
          titleName={p.item.title}
          onNew={() => creating.set({ id: p.item.id, title: p.item.title })}
        />
      </Actions>
      {creating()
        ? (
          <NewListDialog
            titleId={creating()!.id}
            titleName={creating()!.title}
            close={() => creating.set(undefined)}
          />
        )
        : null}
    </>
  );
}
function posterHover() {
  const hovered = signal(false);
  const primed = signal(false);
  const menu = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => clearTimeout(timer);
  cleanup(cancel);
  return {
    primed,
    shown: computed(() => hovered() || menu()),
    enter: (event: MouseEvent) => {
      if (event.pointerType === "touch") return;
      cancel();
      timer = setTimeout(() => {
        primed.set(true);
        // Mount the backdrop at zero opacity before asking it to fade in.
        timer = setTimeout(() => hovered.set(true), 16);
      }, 400);
    },
    leave: () => {
      cancel();
      hovered.set(false);
    },
    setMenu: (open: boolean) => menu.set(open),
  };
}

function PosterActions(p: {
  id: string;
  item: Preview;
  setMenu: (open: boolean) => void;
  onNew: () => void;
}) {
  const button = () => [center, {
    width: 38,
    height: 38,
    borderRadius: radius.round,
    backgroundColor: ink.artPill,
  }];
  const watched = () => p.item.watched;
  const playable = computed(() => !!p.item.play);
  const lists = computed(() => p.item.lists);
  const marks = computed(() => !!p.item.toggle);
  const tip = iconTip(() => t("Add to list"));
  const focus = menuRing();
  return (
    <View
      testID={p.id + "-preview"}
      style={[fill, row, {
        justifyContent: "center",
        alignItems: "center",
        gap: 4,
        pointerEvents: "box-none",
      }]}
    >
      {playable()
        ? (
          <Tap
            id={p.id + "-preview-play"}
            label={t("Play")}
            tip
            press={() => p.item.play?.()}
            style={button()}
          >
            <Icon name="play" size={17} color={ink.onArt} />
          </Tap>
        )
        : null}
      {marks()
        ? (
          <Tap
            id={p.id + "-preview-watched"}
            label={watched() ? t("Mark as unwatched") : t("Mark as watched")}
            tip
            press={() => p.item.toggle?.()}
            style={button()}
          >
            <Icon name="check" size={17} color={watched() ? ink.good : ink.onArt} />
          </Tap>
        )
        : null}
      {lists()
        ? (
          <Menu
            accessibilityLabel={t("Add to list")}
            onOpenChange={({ open }) => p.setMenu(open)}
            tooltip={tip.tooltip()}
            onFocusIn={() => {
              tip.focus();
              focus.focus();
            }}
            onFocusOut={() => {
              tip.blur();
              focus.blur();
            }}
            popupMacos={popupGlass()}
            popupStyle={menuSurface()}
            style={{ borderRadius: radius.round }}
            trigger={
              <View
                testID={p.id + "-preview-list"}
                style={[eases(), button(), focus.style()]}
                hoverStyle={{ backgroundColor: ink.hover }}
              >
                <Icon name="queue" size={17} color={ink.onArt} />
              </View>
            }
          >
            <Action
              icon="bookmark"
              label={saved().includes(p.item.id) ? t("Remove from my list") : t("Add to my list")}
              run={() => toggleList(p.item.id)}
            />
            <NamedListEntries titleId={p.item.id} titleName={p.item.name} onNew={p.onNew} />
          </Menu>
        )
        : null}
    </View>
  );
}

/** A season's poster. Its buttons and menu play, mark and list the season. */
export function SeasonCard(p: {
  id: string;
  series: Series;
  season: Season;
  title: string;
  subtitle: string;
  /** The accessible name, when it says more than the title. */
  label?: string;
}) {
  const preview = () => seasonPreview(p.series, p.season);
  const record = () => latest(p.season.server);
  const playable = computed(() => seasonPlayable(p.season));
  const lists = computed(() => !!p.season.server);
  const started = computed(() => {
    const next = seasonNext(p.series, p.season);
    return !!next && resumeAt(next) > 0;
  });
  const listed = () => saved().includes(p.season.id);
  // The server's fraction for the season, or a share of the sample's episodes.
  const fraction = () => {
    const r = record();
    if (r) return r.progress_fraction ?? 0;
    const items = p.season.episodes.map((e) => movieItem(p.series, e));
    const done = items.filter((x) => x.duration > 0 && (positions()[x.id] ?? 0) >= x.duration);
    const begun = items.filter((x) => (positions()[x.id] ?? 0) > 0);
    return items.length ? Math.max(done.length, begun.length * 0.5) / items.length : 0;
  };
  const watched = () => seasonWatched(p.series, p.season);
  const open = () => openSeason(p.series, seasonIndex(p.series, p.season));
  const creating = signal(false);
  let main: ViewRef | undefined;
  const card = (
    <Card
      node={(node) => {
        main = node;
      }}
      id={p.id}
      title={p.title}
      subtitle={p.subtitle}
      label={p.label}
      preview={preview()}
      saved={listed()}
      watched={watched()}
      progress={watched() ? undefined : fraction()}
      src={p.season.poster ?? p.series.poster}
      icon="tv"
      press={open}
    />
  );
  return (
    <>
      <Actions trigger={card} refocus={() => main?.focus()}>
        {playable()
          ? (
            <>
              <Action
                icon="play"
                label={started() ? t("Resume") : t("Play")}
                run={() => playSeason(p.series, p.season)}
              />
              <Action
                icon="restart"
                label={t("Play from start")}
                run={() => playSeason(p.series, p.season, true)}
              />
              <Divider />
            </>
          )
          : null}
        <Action icon="info" label={t("Open")} run={open} />
        <ShareActions quiet id={p.season.id} />
        {onPage(p.series.id)
          ? null
          : <Action icon="tv" label={t("Go to series")} run={() => openTitle(p.series)} />}
        <Divider />
        <Action
          icon="check"
          label={watched() ? t("Mark as unwatched") : t("Mark as watched")}
          run={() => toggleSeasonWatched(p.series, p.season)}
        />
        {lists()
          ? (
            <>
              <Action
                icon={listed() ? "bookmark" : "plus"}
                label={listed() ? t("Remove from my list") : t("Add to my list")}
                run={() => toggleList(p.season.id)}
              />
              <ListActions
                titleId={p.season.id}
                titleName={preview().name}
                onNew={() => creating.set(true)}
              />
            </>
          )
          : null}
      </Actions>
      {creating()
        ? (
          <NewListDialog
            titleId={p.season.id}
            titleName={preview().name}
            close={() => creating.set(false)}
          />
        )
        : null}
    </>
  );
}

// A title in a rail or grid. A secondary click opens its actions; each
// also has a control on the title's page.
export function TitleCard(p: {
  item: Title;
  prefix: string;
  uniform?: boolean;
  badge?: boolean;
  /** Replaces the year and genre under the title. */
  note?: string;
  /** Opens something other than the title. */
  press?: () => void;
}) {
  const square = () => p.item.kind === "podcast" || p.item.kind === "artist";
  const screen = () =>
    p.item.kind === "movie" || p.item.kind === "tv" || p.item.kind === "anime" ? p.item : undefined;
  const next = () => nextItem(screen()!);
  const started = () => resumeAt(next()) > 0;
  // Episodes of a series watched to the end, while some remain: the
  // server's counts, or the sample's positions.
  const episodes = computed(() => {
    const subject = screen();
    if (!subject || subject.kind === "movie" || isWatched(subject)) return undefined;
    const r = latest(subject.server);
    if (r) {
      return r.watched_count
        ? { done: r.watched_count, total: r.total_count ?? 0, fraction: r.progress_fraction ?? 0 }
        : undefined;
    }
    const items = seriesEpisodes(subject).map(({ episode }) => movieItem(subject, episode));
    const done = items.filter((i) =>
      i.duration > 0 && (positions()[i.id] ?? 0) >= i.duration
    ).length;
    return done ? { done, total: items.length, fraction: done / items.length } : undefined;
  });
  // A movie in progress shows its place, as Continue does.
  const film = () => screen()?.kind === "movie" && started();
  const label = () => {
    if (episodes()) {
      return plural(
        episodes()!.total,
        "{title}, {done} of {n} episodes watched",
        "{title}, {done} of {n} episodes watched",
        { title: p.item.title, done: episodes()!.done },
      );
    }
    if (film()) {
      return t("{title}, {duration} min left", {
        title: p.item.title,
        duration: Math.ceil((next().duration - resumeAt(next())) / 60),
      });
    }
  };
  let main: ViewRef | undefined;
  const refocus = () => main?.focus();
  const card = (
    <Card
      node={(node) => {
        main = node;
      }}
      preview={screen() && titlePreview(screen()!)}
      id={p.prefix + "-" + p.item.id}
      title={p.item.title}
      subtitle={p.note ?? caption(p.item)}
      label={label()}
      shape={p.uniform
        ? "square"
        : p.item.kind === "artist"
        ? "round"
        : square()
        ? "square"
        : "poster"}
      saved={saved().includes(p.item.id)}
      watched={!!screen() && isWatched(screen()!)}
      progress={episodes() ? episodes()!.fraction : film() ? playedFraction(next()) : undefined}
      src={cover(p.item)}
      icon={p.item.kind === "artist" ? "user" : p.item.kind}
      badge={p.badge && "files" in p.item ? p.item.files?.[0]?.resolution : undefined}
      press={() => p.press ? p.press() : openTitle(p.item)}
    />
  );
  return <TitleActions item={p.item} trigger={card} refocus={refocus} />;
}

// A title in Continue. The tile opens it; the round button over the art,
// shown on hover and focus, resumes it. A book or audiobook shows its
// jacket at the start of the tile, its place beside it.
function ContinueTile(p: {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  art: JSX.Element;
  /** The jacket's aspect ratio for a book or audiobook; none for a still that fills the tile. */
  jacket?: number;
  /** Where the viewer is: "24 min left", "Page 54 of 180". */
  note: string;
  fraction: number;
  open: () => void;
  resume: string;
  play: () => void;
  children: JSX.Element;
}) {
  const pointer = signal(false);
  const focus = signal(false);
  // Touch screens have no hover, so the button stays.
  const shown = () => !platform.desktop || pointer() || focus();
  let main: ViewRef | undefined;
  const card = (
    <View
      style={[motion, { gap: 10 }]}
      hoverStyle={reduceMotion() ? undefined : { transform: "translateY(-3px)" }}
      onMouseEnter={() => pointer.set(true)}
      onMouseLeave={() => pointer.set(false)}
      onFocusIn={() => focus.set(true)}
      onFocusOut={() => focus.set(false)}
    >
      <Tap
        label={p.label}
        id={"resume-" + p.id}
        press={p.open}
        node={(n) => (main = n)}
        hover={{}}
        style={{ gap: 10, ...rounding.art }}
      >
        <View
          style={{
            width: "100%",
            aspectRatio: 16 / 9,
            ...rounding.art,
            overflow: "hidden",
            backgroundColor: ink.surface,
            boxShadow: pointer() ? ink.coverRisen : ink.coverShadow,
            transitionProperty: "box-shadow",
            transitionDuration: reduceMotion() ? 0 : 140,
          }}
        >
          {p.jacket
            ? (
              <View style={[fill, row, { padding: 12, alignItems: "stretch" }]}>
                <View
                  style={{
                    aspectRatio: p.jacket,
                    borderRadius: 6,
                    borderCurve: curve(),
                    overflow: "hidden",
                  }}
                >
                  {p.art}
                </View>
              </View>
            )
            : (
              p.art
            )}
          <View
            style={[fill, motion, {
              backgroundColor: ink.artPill,
              opacity: shown() && platform.desktop ? 0.55 : 0,
            }]}
          />
          <View
            style={[
              fill,
              row,
              p.jacket
                ? { padding: 12, gap: 14, alignItems: "flex-end" }
                : { backgroundImage: ink.bottom, padding: 13, alignItems: "flex-end" },
            ]}
          >
            {p.jacket ? <View style={{ alignSelf: "stretch", aspectRatio: p.jacket }} /> : null}
            <View style={{ flex: 1, gap: 9 }}>
              <Text
                style={[type.time, {
                  fontSize: compact() ? 11 : 12,
                  numberOfLines: 2,
                  color: ink.onArt,
                }]}
              >
                {p.note}
              </Text>
              {p.fraction > 0 ? <Progress fraction={p.fraction} /> : null}
            </View>
          </View>
        </View>
        <View style={{ gap: 4 }}>
          <Text style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>{p.subtitle}</Text>
        </View>
      </Tap>
      <View
        style={[center, {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          aspectRatio: 16 / 9,
          pointerEvents: "box-none",
        }]}
      >
        {
          /* A dark halo under the focus ring keeps it clear of bright stills.
            Hidden, the button lets a press through to the card. */
        }
        <View
          style={[motion, {
            borderRadius: radius.round,
            opacity: shown() ? 1 : 0,
            pointerEvents: shown() ? "auto" : "none",
          }]}
          focusWithinStyle={{ boxShadow: "0 0 0 6px " + ink.page }}
        >
          <Tap
            depth="raised"
            id={"resume-play-" + p.id}
            label={p.resume}
            press={p.play}
            tip
            hover={{ backgroundColor: ink.primary }}
            style={[center, {
              width: 56,
              height: 56,
              borderRadius: radius.round,
              backgroundColor: ink.glass,
            }]}
          >
            <Icon name="play" size={22} color={ink.onArt} />
          </Tap>
        </View>
      </View>
    </View>
  );
  return (
    <Actions trigger={card} refocus={() => main?.focus()}>
      {p.children}
    </Actions>
  );
}
// Removing keeps the progress, unlike Clear progress; Undo shows the title again.
function removeFromContinue(entry: Resume, title: string) {
  const withdraw = notify(t("Removed {title} from Continue", { title }), {
    action: { label: t("Undo"), run: () => setContinueHidden(entry, false) },
  });
  setContinueHidden(entry, true, withdraw);
}

/** How much of it is left. Without a known duration, the place says how far the viewer got. */
export const timeLeft = (item: Playable) =>
  item.duration > resumeAt(item)
    ? t("{duration} min left", { duration: Math.ceil((item.duration - resumeAt(item)) / 60) })
    : t("At {item}", { item: time(resumeAt(item)) });

/** An episode or movie in Continue, or the episode the server put next. */
export function ResumeCard(p: { item: Playable }) {
  const at = computed(() => resumeAt(p.item));
  const series = () => (p.item.video!.kind === "movie" ? undefined : p.item.video);
  const left = () => at() ? timeLeft(p.item) : t("Up next");
  const play = () => (at() ? t("Resume at {at}", { at: time(at()) }) : t("Play"));
  const open = () => {
    const show = series();
    if (show && p.item.episode) openEpisode(show, p.item.episode);
    else openTitle(p.item.video!);
  };
  // Both take the card out of Continue watching; Undo puts back the place.
  const settle = (watched: boolean, text: string) =>
    watchedNotice(text, markItemWatched(p.item, watched));
  const creating = signal(false);
  return (
    <>
      <ContinueTile
        id={p.item.video!.id}
        label={[p.item.title, p.item.subtitle, left()].join(", ")}
        title={p.item.title}
        subtitle={p.item.subtitle}
        art={<ArtView src={p.item.image} fallback={p.item.title} />}
        note={left()}
        fraction={playedFraction(p.item) ?? 0}
        open={open}
        resume={at()
          ? t("Resume {title} at {at}", { title: p.item.title, at: time(at()) })
          : t("Play {title}, {subtitle}", { title: p.item.title, subtitle: p.item.subtitle })}
        play={() => playVideo(p.item.video!, p.item)}
      >
        <Action icon="play" label={play()} run={() => playVideo(p.item.video!, p.item)} />
        <Action
          icon="restart"
          label={t("Play from start")}
          run={() => playVideo(p.item.video!, p.item, true)}
        />
        <Divider />
        <Action icon="info" label={series() ? t("Open episode") : t("Open movie")} run={open} />
        {series()
          ? <Action icon="tv" label={t("Go to series")} run={() => openTitle(series()!)} />
          : null}
        <Divider />
        <Action
          icon="check"
          label={t("Mark as watched")}
          run={() => settle(true, t("Marked {title} as watched", { title: p.item.title }))}
        />
        <ListActions
          titleId={p.item.video!.id}
          titleName={p.item.video!.title}
          onNew={() => creating.set(true)}
        />
        <Action
          icon="hide"
          label={t("Remove from Continue")}
          run={() => removeFromContinue({ kind: "video", item: p.item }, p.item.title)}
        />
        <Action
          icon="close"
          label={t("Clear progress")}
          run={() => settle(false, t("Cleared progress for {title}", { title: p.item.title }))}
        />
      </ContinueTile>
      {creating()
        ? (
          <NewListDialog
            titleId={p.item.video!.id}
            titleName={p.item.video!.title}
            close={() => creating.set(false)}
          />
        )
        : null}
    </>
  );
}

/** A book in Continue at the reader's place. The button opens the reader there. */
export function ReadingCard(p: { book: Book }) {
  const place = () => readingPlace(p.book);
  return (
    <ContinueTile
      id={p.book.id}
      label={[p.book.title, p.book.author, place()?.label].filter(Boolean).join(", ")}
      title={p.book.title}
      subtitle={p.book.author}
      art={
        <BookCover
          title={p.book.title}
          author={p.book.author}
          cover={p.book.cover || undefined}
          radius={6}
        />
      }
      jacket={2 / 3}
      note={place()?.label ?? ""}
      fraction={place()?.fraction ?? 0}
      open={() => openTitle(p.book)}
      resume={t("Continue reading {title}", { title: p.book.title })}
      play={() => readBook(p.book)}
    >
      <Action icon="book" label={t("Continue reading")} run={() => readBook(p.book)} />
      <Divider />
      <Action icon="info" label={t("Open book")} run={() => openTitle(p.book)} />
      <Divider />
      <Action
        icon="hide"
        label={t("Remove from Continue")}
        run={() => removeFromContinue({ kind: "book", book: p.book }, p.book.title)}
      />
    </ContinueTile>
  );
}

/** An audiobook in Continue at its chapter. The button plays on from there. */
export function ListeningCard(p: { book: Audiobook }) {
  const where = computed(() => listening(p.book));
  const record = () => latest(p.book.server);
  const chapter = () => record()?.next?.number ?? ((where()?.index ?? 0) + 1);
  const total = () => record()?.total_count;
  const note =
    () => (total()
      ? t("Chapter {chapter} of {total}", { chapter: chapter(), total: total()! })
      : t("Chapter {chapter}", { chapter: chapter() }));
  const resume = () => {
    const w = where();
    if (w) start(w.chapters, w.index);
  };
  const at = () => (where()?.at ? time(where()!.at) : "");
  return (
    <ContinueTile
      id={p.book.id}
      label={[p.book.title, p.book.author, note()].filter(Boolean).join(", ")}
      title={p.book.title}
      subtitle={p.book.author}
      art={
        <BookCover
          title={p.book.title}
          author={p.book.author}
          cover={p.book.cover}
          square
          radius={6}
        />
      }
      jacket={1}
      note={note()}
      fraction={where()?.fraction ?? 0}
      open={() => openAudiobook(p.book)}
      resume={at()
        ? t("Resume {title}, chapter {chapter} at {at}", {
          title: p.book.title,
          chapter: chapter(),
          at: at(),
        })
        : t("Resume {title}, chapter {chapter}", { title: p.book.title, chapter: chapter() })}
      play={resume}
    >
      <Action
        icon="play"
        label={at()
          ? t("Resume chapter {chapter} at {at}", { chapter: chapter(), at: at() })
          : t("Resume chapter {chapter}", { chapter: chapter() })}
        run={resume}
      />
      <Divider />
      <Action icon="headphones" label={t("Open audiobook")} run={() => openAudiobook(p.book)} />
      <Divider />
      <Action
        icon="hide"
        label={t("Remove from Continue")}
        run={() => removeFromContinue({ kind: "audiobook", book: p.book }, p.book.title)}
      />
    </ContinueTile>
  );
}

// Editing one of the listener's playlists: its rows, their order, its header and its menu.
import { computed, type JSX, signal, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import { aiTasks } from "../../api/ai";
import { plexOpen, readLink } from "../../api/imports";
import { live } from "../../api/live";
import {
  deletePlaylist,
  followingTrack,
  fromOthers,
  insertIntoPlaylist,
  learnFrom,
  mayChange,
  moveInPlaylist,
  pinPlaylist,
  type Playlist,
  playlistArea,
  playlists,
  removeFromPlaylist,
  renamePlaylist,
  restorePlaylist,
  unpinPlaylist,
} from "../../api/playlists";
import { Action, Divider, MoreActions, PlaylistCardActions, tell } from "../../components/Cards";
import { Circle } from "../../components/Controls";
import { DescribePlaylist, SyncPlaylist } from "../../components/PlaylistDetails";
import { PaintCover } from "../../components/PaintCover";
import { PlaylistPeople } from "../../components/PlaylistPeople";
import { PlexPlaylist } from "../../components/PlexPlaylist";
import { DropLine, PlaylistName } from "../../components/SongTools";
import { notify } from "../../components/Toast";
import { type TrackSelection } from "../../components/TrackSelection";
import { DragLabel, TrackHeader, TrackRow, type TrackSortControls } from "../../components/Tracks";
import { type Playable } from "../../library";
import { canUnlearn, current, nav, openSection, trackId } from "../../store";
import { center, ink, inset, row } from "../../theme";
import { confirmation } from "../admin/parts";
import { FilePlaylist } from "../settings/FileImport";
import { chooseCover, exportPlaylist, removeCover } from "./Files";
import { playlistCardSource, shelfPlaylists } from "./shelf";

export const listed = (value: unknown) =>
  typeof value === "object" && value !== null && "listed" in value;

// Moves and removals in one of the listener's playlists, by the songs the
// page shows. Each names its place by the song that follows it, in the
// playlist's own order. The page shows an edit at once and says so once the
// server applied it. Removal offers Undo, which puts the song back there.
export function playlistEditor(list: () => Playlist | undefined, songs: () => readonly Playable[]) {
  const over = signal<{ at: number; below: boolean } | null>(null);
  const from = (value: unknown) =>
    listed(value) ? songs().findIndex((s) => s.id === (value as { listed: string }).listed) : -1;
  // The song shown at `index` takes the place of the one shown at `to`.
  const move = (index: number, to: number, said?: string) => {
    const l = list();
    const all = songs();
    if (!l || index === to || !all[index] || !all[to]) return;
    const target = trackId(all[to]);
    const before = to > index ? l.tracks[l.tracks.indexOf(target) + 1] ?? null : target;
    void moveInPlaylist(l.id, trackId(all[index]), before).then((failed) =>
      tell(failed, "", () => said && notify(said))
    );
  };
  const remove = (song: Playable) => {
    const l = list();
    const track = trackId(song);
    if (!l || !l.tracks.includes(track)) return;
    const before = followingTrack(l.id, track);
    const removed = () =>
      notify(t("Removed {title} from {name}", { title: song.title, name: l.name }), {
        action: {
          label: t("Undo"),
          run: () => void insertIntoPlaylist(l.id, track, before).then((f) => tell(f)),
        },
      });
    void removeFromPlaylist(l.id, track).then((failed) => tell(failed, "", removed));
  };
  return { list, songs, over, from, move, remove };
}

/** "Added by Ben", for a song that somebody else than the owner added. */
export const addedBy = (list: Playlist | undefined, song: Playable) => {
  const name = list?.shared?.added[trackId(song)];
  return name && t("Added by {name}", { name });
};

type PlaylistEditor = ReturnType<typeof playlistEditor>;

// A song in one of the listener's playlists. It moves by drag, or with Move
// up and Move down in its menu, and leaves with the button beside it.
export function PlaylistRow(
  p: {
    edit: PlaylistEditor;
    song: Playable;
    index: number;
    press: () => void;
    selection: TrackSelection;
  },
) {
  const edit = p.edit;
  const step = (by: number) =>
    edit.move(
      p.index,
      p.index + by,
      by < 0
        ? t("Moved {title} up", { title: p.song.title })
        : t("Moved {title} down", { title: p.song.title }),
    );
  return (
    <View
      testID={"listed-" + p.song.id}
      dragValue={{ listed: p.song.id, songs: [trackId(p.song)] }}
      dragPreview={<DragLabel text={p.song.title} />}
      canDrop={listed}
      onDragOver={(e) => edit.over.set({ at: p.index, below: edit.from(e.value) < p.index })}
      onDragLeave={() => {
        if (edit.over()?.at === p.index) edit.over.set(null);
      }}
      onDrop={(e) => {
        edit.over.set(null);
        const from = edit.from(e.value);
        if (from >= 0) edit.move(from, p.index);
      }}
      style={row}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <TrackRow
          number={p.index + 1}
          item={p.song}
          showArt
          columns
          reason={addedBy(edit.list(), p.song)}
          press={p.press}
          selection={p.selection}
          fixed
          more={() => (
            <>
              {p.index > 0
                ? <Action icon="sort" label={t("Move up")} run={() => step(-1)} />
                : null}
              {p.index < edit.songs().length - 1
                ? <Action icon="sort" label={t("Move down")} run={() => step(1)} />
                : null}
              <Action
                icon="close"
                label={t("Remove from playlist")}
                run={() => edit.remove(p.song)}
              />
            </>
          )}
        />
      </View>
      <View style={[center, { alignSelf: "stretch", borderBottomWidth: 1, borderColor: ink.rule }]}>
        <Circle
          id={"playlist-remove-" + p.song.id}
          label={t("Remove {title} from this playlist", { title: p.song.title })}
          icon="close"
          size={15}
          color={ink.muted}
          press={() => edit.remove(p.song)}
        />
      </View>
      {edit.over()?.at === p.index ? <DropLine below={edit.over()!.below} /> : null}
    </View>
  );
}

// Column labels above a playlist's rows, with room for the remove buttons.
export function PlaylistHeader(p: { own: boolean; sort?: TrackSortControls }) {
  return (
    <View style={[row, { paddingHorizontal: inset() }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <TrackHeader showArt columns sort={p.sort} />
      </View>
      {p.own
        ? <View style={{ width: 44, height: 36, borderBottomWidth: 1, borderColor: ink.rule }} />
        : null}
    </View>
  );
}

/**
 * What a menu offers for one of the listener's playlists, and the dialogs it opens. The dialogs
 * stand beside the menu, since that closes. Delete asks first, leaves the playlist's page, and
 * offers Undo. `linked`: read whether the playlist follows one at another service.
 */
export function usePlaylistActions(p: { list: () => Playlist; linked?: boolean }) {
  const renaming = signal(false);
  const editing = signal<"" | "details" | "sync" | "plex" | "file" | "paint" | "people">("");
  const link = p.linked && untracked(plexOpen)
    ? live(() => readLink(untracked(p.list).id))
    : undefined;
  const fromPlex = computed(() => link?.data()?.service === "plex");
  const fromFile = computed(() => link?.data()?.service === "file");
  const confirm = confirmation();
  const rename = async (name: string) => {
    const { id, name: before } = untracked(p.list);
    if (name.trim() === before) return null;
    const failed = await renamePlaylist(id, name);
    if (failed) return failed;
    const after = untracked(playlists).find((l) => l.id === id)?.name ?? name.trim();
    notify(t("Renamed {before} to {after}", { before, after }), {
      action: { label: t("Undo"), run: () => void renamePlaylist(id, before).then((f) => tell(f)) },
    });
    return null;
  };
  const change = async (run: (id: string) => ReturnType<typeof renamePlaylist>) =>
    tell(await run(untracked(p.list).id));
  const learn = async () => {
    const { id, name, unlearned } = untracked(p.list);
    tell(await learnFrom(id, !!unlearned), "", () =>
      notify(
        unlearned
          ? t("Heya learns from {name} again", { name })
          : t("Heya does not learn from {name}. New mixes pass over plays of its songs.", { name }),
      ));
  };
  const remove = () => {
    const { id, name, count: songs, rules, shared } = untracked(p.list);
    confirm.ask({
      title: t("Delete playlist"),
      text: shared
        ? t(
          "Delete {name} for everybody who has it? The songs stay in the library. Undo makes it again for you alone.",
          { name },
        )
        : rules
        ? t("Delete {name}? The songs stay in your library.", { name })
        : t("Delete {name} ({songs})? The songs stay in your library.", {
          name,
          songs: plural(songs, "{n} song", "{n} songs"),
        }),
      action: t("Delete playlist"),
      run: async () => {
        if (untracked(current).area === playlistArea(id)) {
          if (nav.canBack()) nav.back();
          else openSection("Music");
        }
        const gone = await deletePlaylist(id);
        if ("text" in gone) return tell(gone, t("Could not delete {name}.", { name }));
        notify(t("Deleted {name}", { name }), {
          action: {
            label: t("Undo"),
            run: () => void restorePlaylist(gone).then((f) => tell(f)),
          },
        });
      },
    });
  };
  /** Takes a playlist of somebody else off this account. It stays with the others. */
  const leave = () => {
    const { id, name } = untracked(p.list);
    confirm.ask({
      title: t("Leave playlist"),
      text: t(
        "{name} goes from your playlists. The others keep it, and its owner can add you again.",
        {
          name,
        },
      ),
      action: t("Leave playlist"),
      run: async () => {
        if (untracked(current).area === playlistArea(id)) {
          if (nav.canBack()) nav.back();
          else openSection("Music");
        }
        const gone = await deletePlaylist(id);
        if ("text" in gone) return tell(gone, t("Could not leave {name}.", { name }));
        notify(t("You left {name}", { name }));
      },
    });
  };
  /** What somebody who only listens can do. */
  const listening = () => (
    <>
      <Action icon="users" label={t("People")} run={() => editing.set("people")} />
      <Action
        icon="pin"
        label={p.list().pinned === undefined ? t("Pin") : t("Unpin")}
        run={() => void change(p.list().pinned === undefined ? pinPlaylist : unpinPlaylist)}
      />
      <Action
        icon="right"
        label={t("Export as M3U8")}
        run={() => void exportPlaylist(untracked(p.list))}
      />
      <Action danger icon="close" label={t("Leave playlist")} run={leave} />
    </>
  );
  // The side menu makes these for every list, also for those of the server.
  const changes = computed(() => !!p.list() && mayChange(p.list()));
  const theirs = computed(() => !!p.list() && fromOthers(p.list()));
  const entries = () => <>{changes() ? changing() : listening()}</>;
  const changing = () => (
    <>
      <Action icon="queue" label={t("Rename")} run={() => renaming.set(true)} />
      <Action
        icon="users"
        label={theirs() ? t("People") : t("Share with people")}
        run={() => editing.set("people")}
      />
      <>
        <Action
          icon="edit"
          label={t("Description and tags")}
          run={() => editing.set("details")}
        />
        {fromPlex()
          ? <Action icon="restart" label={t("Sync with Plex")} run={() => editing.set("plex")} />
          : null}
        {fromFile()
          ? <Action icon="info" label={t("Songs from the file")} run={() => editing.set("file")} />
          : null}
        {p.list().rules || fromPlex() || theirs() ? null : (
          <Action
            icon="restart"
            label={t("Sync with ListenBrainz")}
            run={() => editing.set("sync")}
          />
        )}
        <Action
          icon="pin"
          label={p.list().pinned === undefined ? t("Pin") : t("Unpin")}
          run={() => void change(p.list().pinned === undefined ? pinPlaylist : unpinPlaylist)}
        />
        {canUnlearn() && !p.list().rules && !theirs()
          ? (
            <Action
              icon="autopilot"
              label={p.list().unlearned ? t("Learn from this again") : t("Do not learn from this")}
              run={() => void learn()}
            />
          )
          : null}
        {p.list().pinned
          ? (
            <Action
              icon="sort"
              label={t("Move up")}
              run={() => {
                const { id, pinned } = untracked(p.list);
                const above = untracked(playlists).find((l) => l.pinned === pinned! - 1)?.id;
                void change(() => pinPlaylist(id, above));
              }}
            />
          )
          : null}
        <Action
          icon="grid"
          label={p.list().cover ? t("Change cover") : t("Add a cover")}
          run={() => void chooseCover(untracked(p.list))}
        />
        {aiTasks().includes("covers")
          ? (
            <Action
              icon="autopilot"
              label={t("Paint a cover")}
              run={() => editing.set("paint")}
            />
          )
          : null}
        {p.list().cover
          ? (
            <Action
              icon="close"
              label={t("Remove cover")}
              run={() => void removeCover(untracked(p.list))}
            />
          )
          : null}
      </>
      <Action
        icon="right"
        label={t("Export as M3U8")}
        run={() => void exportPlaylist(untracked(p.list))}
      />
      {theirs()
        ? <Action danger icon="close" label={t("Leave playlist")} run={leave} />
        : <Action danger icon="close" label={t("Delete playlist")} run={remove} />}
    </>
  );
  const dialogs = () => (
    <>
      {renaming()
        ? (
          <PlaylistName
            title={t("Rename playlist")}
            action={t("Rename")}
            initial={untracked(() => p.list().name)}
            close={() => renaming.set(false)}
            save={rename}
          />
        )
        : null}
      {editing() === "details"
        ? <DescribePlaylist list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "sync"
        ? <SyncPlaylist list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "plex"
        ? (
          <PlexPlaylist
            list={untracked(p.list)}
            close={() => {
              editing.set("");
              void link?.refresh();
            }}
          />
        )
        : null}
      {editing() === "paint"
        ? <PaintCover list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "people"
        ? <PlaylistPeople list={untracked(p.list)} close={() => editing.set("")} />
        : null}
      {editing() === "file"
        ? (
          <FilePlaylist
            list={untracked(p.list)}
            close={() => {
              editing.set("");
              void link?.refresh();
            }}
          />
        )
        : null}
      {confirm.view()}
    </>
  );
  return { entries, dialogs };
}

/** The button with these actions on a playlist's own page. */
export function PlaylistMenu(p: { list: () => Playlist }) {
  const menu = usePlaylistActions({ list: untracked(() => p.list), linked: true });
  return (
    <>
      <MoreActions
        id="playlist-actions"
        label={t("More actions for {name}", { name: p.list().name })}
      >
        {menu.entries()}
      </MoreActions>
      {menu.dialogs()}
    </>
  );
}

/** A playlist in the side menu, with the menu of its card and what its page offers. */
export function PlaylistLinkMenu(p: { area: string; children: JSX.Element }) {
  const area = untracked(() => p.area);
  const shelf = () => shelfPlaylists().find((list) => list.area === area);
  let last: Playlist | undefined;
  const own = () => last = playlists().find((list) => playlistArea(list.id) === area) ?? last;
  const mine = computed(() => !!own());
  const menu = usePlaylistActions({ list: () => own()! });
  const name = () => shelf()?.name ?? "";
  return (
    <>
      <PlaylistCardActions
        source={playlistCardSource(shelf() ?? { name: "", area })}
        name={name()}
        open={() => openSection("Music", area)}
        trigger={p.children}
      >
        {mine()
          ? (
            <>
              <Divider />
              {menu.entries()}
            </>
          )
          : null}
      </PlaylistCardActions>
      {mine() ? menu.dialogs() : null}
    </>
  );
}

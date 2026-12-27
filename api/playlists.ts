// The account's playlists: reading, naming, pinning and their songs.
import { signal, untracked } from "nsh";
import { t } from "../i18n";
import { describe, failure } from "./client";
import type { SmartRules } from "./smart";
import {
  ownedSection,
  ProfileConflict,
  type ProfileOperation,
  type SharedPlaylist,
} from "./profile";
import { attempt, type EditFailure, unconfirmed } from "./edits";

export interface Playlist {
  id: string;
  name: string;
  /** Song IDs in the playlist's order. */
  tracks: string[];
  /** Songs the account can see. */
  count: number;
  /** A smart playlist: the server picks its songs by these on each read, so `tracks` is empty. */
  rules?: SmartRules;
  /** Its place among the pinned playlists, from 0. */
  pinned?: number;
  /** The listener's own picture for it. */
  cover?: string;
  description?: string;
  tags?: string[];
  /** Plays of its songs do not shape what Heya picks. */
  unlearned?: boolean;
  /** Other accounts have it too. */
  shared?: SharedPlaylist;
}

/** Somebody else made it, and shares it with this account. */
export const fromOthers = (p: Playlist) => !!p.shared && !p.shared.mine;
/** Whether this account may change its songs, name and cover. */
export const mayChange = (p: Playlist) => !fromOthers(p) || p.shared!.may_change;

/** The playlists that songs can be added to. */
export const songPlaylists = () => playlists().filter((p) => !p.rules && mayChange(p));

export const playlists = signal<Playlist[]>([]);

export const playlistSection = ownedSection(
  "playlists",
  (state) =>
    playlists.set(
      Object.entries(state.entries).map(([id, p]) => ({
        id,
        name: p.name,
        tracks: p.tracks,
        count: p.count ?? p.tracks.length,
        rules: p.rules,
        pinned: p.pinned,
        cover: p.cover?.replace("?v=", "?w=480&v="),
        description: p.description,
        tags: p.tags,
        unlearned: p.unlearned,
        shared: p.shared,
      })).sort((a, b) => (a.pinned ?? Infinity) - (b.pinned ?? Infinity) || 0),
    ),
  () => {
    const shown = untracked(playlists);
    return () => playlists.set(shown);
  },
);

const reshape = (id: string, change: (p: Playlist) => Playlist) =>
  playlists.update((all) => all.map((p) => (p.id === id ? change(p) : p)));

// The server's refusals, in words.
function playlistError(e: unknown, name?: string) {
  const f = failure(e);
  if (unconfirmed(e)) return unconfirmed(e);
  if (f.code === "name_taken") {
    return t("You already have a playlist named {name}.", { name: (name ?? "").trim() });
  }
  if (f.code === "invalid_name") {
    return t(
      "The server refused this name. Use 1 to 120 characters with no control characters, other than Loved songs.",
    );
  }
  if (f.code === "not_found") return t("This playlist or song is no longer available.");
  if (f.status === 400) {
    return t("The server refused the change. A playlist holds up to 500 songs.");
  }
  if (e instanceof ProfileConflict) {
    return t("This playlist changed on another device. Check it and try again.");
  }
  return describe(e);
}

/** Adds songs by `trackId`. Resolves to null, or to why it failed. */
export async function addToPlaylist(id: string, tracks: string[]): Promise<EditFailure | null> {
  const add = (p: Playlist) => {
    const fresh = tracks.filter((subject, i) =>
      !p.tracks.includes(subject) && tracks.indexOf(subject) === i
    );
    return fresh.length
      ? { ...p, tracks: [...p.tracks, ...fresh], count: p.count + fresh.length }
      : p;
  };
  return attempt(
    () => playlistSection.run({ op: "add", id, items: tracks }, () => reshape(id, add)),
    (e) => playlistError(e),
  );
}

/** A new playlist, once the server made it, or why it did not. */
export interface MadePlaylist {
  id?: string;
  name?: string;
  failure: EditFailure | null;
}

/** Creates a playlist with songs by `trackId`. Without a name the server picks "New playlist N".
 * A Try again (`failure.again`) fills in the same result. */
export async function createPlaylist(
  name: string | undefined,
  tracks: string[],
  rules?: SmartRules,
): Promise<MadePlaylist> {
  const result: MadePlaylist = { failure: null };
  result.failure = await attempt(
    () =>
      playlistSection.run(
        {
          op: "create",
          items: tracks,
          ...(name?.trim() ? { name } : {}),
          ...(rules ? { rules } : {}),
        },
      ),
    (e) => playlistError(e, name),
    (reply) => {
      result.id = reply.id!;
      result.name = (reply.entry as { name: string } | null)?.name ??
        untracked(playlists).find((p) => p.id === reply.id)?.name ?? name?.trim();
    },
  );
  return result;
}

/** A playlist page's area in Music: "playlist/<id>", so a rename keeps the route. */
export const playlistArea = (id: string) => "playlist/" + id;

/** Resolves to null, or to why the rename failed. */
export async function renamePlaylist(id: string, name: string): Promise<EditFailure | null> {
  return attempt(
    () => playlistSection.run({ op: "rename", id, name }),
    (e) => playlistError(e, name),
  );
}

/** Sets a playlist's description and tags; empty ones clear them. */
export async function describePlaylist(
  id: string,
  description: string,
  tags: string[],
): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "describe", id, description, tags }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}

/** Pins a playlist before another pinned one, or last. Resolves to null, or to why it failed. */
export async function pinPlaylist(id: string, before?: string): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "pin", id, before }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}

export async function unpinPlaylist(id: string): Promise<EditFailure | null> {
  const failed = await attempt(
    () => playlistSection.run({ op: "unpin", id }),
    (e) => playlistError(e),
  );
  if (!failed) await playlistSection.load();
  return failed;
}

/** Says whether plays of the playlist's songs shape what Heya picks. */
export function learnFrom(id: string, learn: boolean): Promise<EditFailure | null> {
  return attempt(
    () =>
      playlistSection.run(
        { op: "learn", id, learn },
        () => reshape(id, (p) => ({ ...p, unlearned: !learn })),
      ),
    (e) => playlistError(e),
  );
}

/** Changes the rules of a smart playlist. Resolves to null, or to why it failed. */
export async function setPlaylistRules(id: string, rules: SmartRules): Promise<EditFailure | null> {
  return attempt(
    () => playlistSection.run({ op: "set_rules", id, rules }),
    (e) => playlistError(e),
  );
}

type PlaylistContent = Pick<Playlist, "name" | "tracks" | "rules">;

const sameSongs = (a: Playlist, b?: PlaylistContent) =>
  !!b && a.name === b.name && a.tracks.join("\n") === b.tracks.join("\n") &&
  JSON.stringify(a.rules) === JSON.stringify(b.rules);

/** Deletes a playlist as the person saw it. Resolves to it and its place, for Undo, or to why it failed. */
export async function deletePlaylist(
  id: string,
): Promise<Playlist | EditFailure> {
  const all = untracked(playlists);
  const index = all.findIndex((p) => p.id === id);
  if (index < 0) return { text: t("This playlist no longer exists.") };
  const list = all[index];
  const drop = () => playlists.set(untracked(playlists).filter((p) => p.id !== id));
  const clicked = playlistSection.latest()?.revision ?? "0";
  // The guard names the revision when the edit's turn comes, if this
  // playlist is still what the person saw, so this device's earlier edits pass.
  const guard = (revision: string, now?: PlaylistContent) => ({
    op: "delete",
    id,
    expected_revision: sameSongs(list, now) ? revision : clicked,
  } satisfies ProfileOperation);
  const failed = await attempt(
    () =>
      playlistSection.run(
        () => {
          const now = playlistSection.latest();
          return guard(now?.revision ?? clicked, now?.entries[id]);
        },
        drop,
        (state) => (sameSongs(list, state.entries[id])
          ? guard(state.revision, state.entries[id])
          : undefined),
      ),
    (e) => playlistError(e),
  );
  return failed ?? list;
}

/** Puts a deleted playlist back, as a new playlist. */
export async function restorePlaylist(list: Playlist): Promise<EditFailure | null> {
  return (await createPlaylist(list.name, list.tracks, list.rules)).failure;
}

/** The song after `track` in a playlist, or null at the end: where Undo puts it back. */
export function followingTrack(id: string, track: string) {
  const tracks = untracked(playlists).find((p) => p.id === id)?.tracks ?? [];
  const at = tracks.indexOf(track);
  return at >= 0 ? tracks[at + 1] ?? null : null;
}

// `track` placed before `before`, or last.
const placed = (p: Playlist, track: string, before: string | null) => {
  const tracks = p.tracks.filter((subject) => subject !== track);
  const at = before ? tracks.indexOf(before) : -1;
  tracks.splice(at >= 0 ? at : tracks.length, 0, track);
  return { ...p, tracks, count: p.count + (tracks.length - p.tracks.length) };
};

/** Takes a song out of a playlist. Resolves to null, or to why it failed. */
export async function removeFromPlaylist(id: string, track: string): Promise<EditFailure | null> {
  const drop = (p: Playlist) =>
    p.tracks.includes(track)
      ? {
        ...p,
        tracks: p.tracks.filter((subject) => subject !== track),
        count: Math.max(0, p.count - 1),
      }
      : p;
  return attempt(
    () => playlistSection.run({ op: "remove", id, item: track }, () => reshape(id, drop)),
    (e) => playlistError(e),
  );
}

/** Puts a song back before `before`, or last (Undo). Resolves to null, or to why it failed. */
export async function insertIntoPlaylist(
  id: string,
  track: string,
  before: string | null,
): Promise<EditFailure | null> {
  const put = (p: Playlist) => (p.tracks.includes(track) ? p : placed(p, track, before));
  return attempt(
    () =>
      playlistSection.run(
        { op: "add", id, items: [track], before },
        () => reshape(id, put),
        // The song that followed it is gone: put it back last.
        () => (before ? { op: "add", id, items: [track], before: null } : undefined),
      ),
    (e) => playlistError(e),
  );
}

/** Moves a song before `before`, or last. A move is never repeated after a conflict. */
export async function moveInPlaylist(
  id: string,
  track: string,
  before: string | null,
): Promise<EditFailure | null> {
  const move = (p: Playlist) => (p.tracks.includes(track) ? placed(p, track, before) : p);
  return attempt(
    () => playlistSection.run({ op: "move", id, item: track, before }, () => reshape(id, move)),
    (e) =>
      e instanceof ProfileConflict
        ? t("This playlist changed on another device, so the song stayed in its place.")
        : playlistError(e),
  );
}

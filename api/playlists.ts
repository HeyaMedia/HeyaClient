// The account's playlists: reading, naming, pinning and their songs. A sample library keeps its own.
import { signal, untracked } from "nsh";
import { describe, failure, fixtures } from "./client";
import type { SmartRules } from "./smart";
import { ownedSection, ProfileConflict, type ProfileOperation } from "./profile";
import { songs } from "../library";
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
}

/** The playlists that songs can be added to. */
export const songPlaylists = () => playlists().filter((p) => !p.rules);

const byArtists = (ids: string[], count: number) =>
  songs()
    .filter((s) => ids.includes(s.artist!.id))
    .slice(0, count)
    .map((s) => s.id);

const sample = (id: string, name: string, tracks: string[]): Playlist => ({
  id,
  name,
  tracks,
  count: tracks.length,
});

export const playlists = signal<Playlist[]>([
  sample("late-drive", "Late drive", byArtists(["pink-floyd", "the-beatles"], 11)),
  sample("on-repeat", "On repeat", byArtists(["ado", "9lana"], 12)),
]);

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
    return "You already have a playlist named " + (name ?? "").trim() + ".";
  }
  if (f.code === "invalid_name") {
    return "The server refused this name. Use 1 to 120 characters with no control characters, other than Loved songs.";
  }
  if (f.code === "not_found") return "This playlist or song is no longer available.";
  if (f.status === 400) return "The server refused the change. A playlist holds up to 500 songs.";
  if (e instanceof ProfileConflict) {
    return "This playlist changed on another device. Check it and try again.";
  }
  return describe(e);
}

/** Adds songs by `trackId`. Resolves to null, or to why it failed. */
export async function addToPlaylist(id: string, tracks: string[]): Promise<EditFailure | null> {
  const add = (p: Playlist) => {
    const fresh = tracks.filter((t, i) => !p.tracks.includes(t) && tracks.indexOf(t) === i);
    return fresh.length
      ? { ...p, tracks: [...p.tracks, ...fresh], count: p.count + fresh.length }
      : p;
  };
  if (untracked(fixtures)) return reshape(id, add), null;
  return attempt(
    () => playlistSection.run({ op: "add", id, items: tracks }, () => reshape(id, add)),
    (e) => playlistError(e),
  );
}

// Sample playlists only: names are unique whatever their case or outer
// spaces, and Loved songs keeps its own. A server checks names itself.
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const nameTaken = (name: string, except?: string) =>
  sameName(name, "Loved songs") ||
  playlists().some((p) => p.id !== except && sameName(p.name, name));

/** Why a sample playlist cannot have `name`, or "". On a server the answer to the edit says why. */
export function playlistNameProblem(name: string, except?: string) {
  if (!fixtures()) return "";
  const text = name.trim();
  if (!text) return "Enter a name.";
  if ([...text].length > 120) return "Use 120 characters or fewer.";
  if (nameTaken(text, except)) return "You already have a playlist named " + text + ".";
  return "";
}

/** The first free name for a new sample playlist: "New playlist 3". A server names an unnamed playlist itself. */
export function newPlaylistName() {
  if (!fixtures()) return "";
  let n = playlists().length + 1;
  while (nameTaken("New playlist " + n)) n++;
  return "New playlist " + n;
}

let made = 0;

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
  if (untracked(fixtures)) {
    const id = "playlist-" + Date.now().toString(36) + "-" + (++made).toString(36);
    const base = (name ?? "").trim() || untracked(newPlaylistName);
    let unique = base;
    for (let n = 2; untracked(() => nameTaken(unique)); n++) unique = base + " " + n;
    playlists.update((all) => [...all, sample(id, unique, tracks)]);
    return { id, name: unique, failure: null };
  }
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
  if (untracked(fixtures)) return reshape(id, (p) => ({ ...p, name: name.trim() })), null;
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
): Promise<{ list: Playlist; index: number } | EditFailure> {
  const all = untracked(playlists);
  const index = all.findIndex((p) => p.id === id);
  if (index < 0) return { text: "This playlist no longer exists." };
  const list = all[index];
  const drop = () => playlists.set(untracked(playlists).filter((p) => p.id !== id));
  if (untracked(fixtures)) return drop(), { list, index };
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
  return failed ?? { list, index };
}

/** Puts a deleted playlist back: in its place in the sample, as a new playlist on a server. */
export async function restorePlaylist(list: Playlist, index: number): Promise<EditFailure | null> {
  if (untracked(fixtures)) {
    playlists.update((all) =>
      all.some((p) => p.id === list.id) ? all : [...all.slice(0, index), list, ...all.slice(index)]
    );
    return null;
  }
  return (await createPlaylist(list.name, list.tracks, list.rules)).failure;
}

/** The song after `track` in a playlist, or null at the end: where Undo puts it back. */
export function followingTrack(id: string, track: string) {
  const tracks = untracked(playlists).find((p) => p.id === id)?.tracks ?? [];
  const at = tracks.indexOf(track);
  return at >= 0 ? (tracks[at + 1] ?? null) : null;
}

// `track` placed before `before`, or last.
const placed = (p: Playlist, track: string, before: string | null) => {
  const tracks = p.tracks.filter((t) => t !== track);
  const at = before ? tracks.indexOf(before) : -1;
  tracks.splice(at >= 0 ? at : tracks.length, 0, track);
  return { ...p, tracks, count: p.count + (tracks.length - p.tracks.length) };
};

/** Takes a song out of a playlist. Resolves to null, or to why it failed. */
export async function removeFromPlaylist(id: string, track: string): Promise<EditFailure | null> {
  const drop = (p: Playlist) =>
    p.tracks.includes(track)
      ? { ...p, tracks: p.tracks.filter((t) => t !== track), count: Math.max(0, p.count - 1) }
      : p;
  if (untracked(fixtures)) return reshape(id, drop), null;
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
  if (untracked(fixtures)) return reshape(id, put), null;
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
  if (untracked(fixtures)) return reshape(id, move), null;
  return attempt(
    () => playlistSection.run({ op: "move", id, item: track, before }, () => reshape(id, move)),
    (e) =>
      e instanceof ProfileConflict
        ? "This playlist changed on another device, so the song stayed in its place."
        : playlistError(e),
  );
}

// Playlists that are kept the same on ListenBrainz (/v1/playlists/{id}/sync).
// The routes take the bare UUID of a playlist, without its `playlist-` prefix.
import { opId } from "./profile";
import { request, type Schema } from "./client";

export type PlaylistSync = Schema["PlaylistSync"];
export type RemotePlaylist = Schema["ListenBrainzPlaylist"];

const at = (list: string) => ({ path: { id: list.replace(/^playlist-/, "") } });
export const readSync = (list: string) => request("GET", "/v1/playlists/{id}/sync", at(list));
/** Makes a private playlist on ListenBrainz and keeps both the same. */
export const startSync = (list: string) =>
  request("PUT", "/v1/playlists/{id}/sync", { ...at(list), body: {} });
export const syncNow = (list: string) => request("POST", "/v1/playlists/{id}/sync", at(list));
/** Both playlists stay as they are. */
export const stopSync = (list: string) => request("DELETE", "/v1/playlists/{id}/sync", at(list));
export const remotePlaylists = () =>
  request("GET", "/v1/account/scrobbling/listenbrainz/playlists");
export const importRemote = (remote_id: string) =>
  request("POST", "/v1/account/scrobbling/listenbrainz/playlists", {
    body: { remote_id, op_id: opId() },
  });

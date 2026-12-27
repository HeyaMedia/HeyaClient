// The people that a playlist is shared with (GET /v1/playlists/{id}/people).
import { request, type Schema } from "./client";

export type PlaylistPerson = Schema["PlaylistPerson"];

export const playlistPeople = (id: string) =>
  request("GET", "/v1/playlists/{id}/people", { path: { id } });
/** The accounts that the owner can add. */
export const findPeople = async (id: string, q: string) =>
  (await request("GET", "/v1/playlists/{id}/people/found", { path: { id }, query: { q } })).people;
/** Adds somebody, or sets what somebody may do. */
export const setPerson = (id: string, account: string, may_change: boolean) =>
  request("PUT", "/v1/playlists/{id}/people/{account}", {
    path: { id, account },
    body: { may_change },
  });
/** Takes somebody off. */
export const removePerson = (id: string, account: string) =>
  request("DELETE", "/v1/playlists/{id}/people/{account}", { path: { id, account } });

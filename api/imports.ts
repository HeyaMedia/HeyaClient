// Lists from other services (/v1/services), such as the playlists of a Plex server.
import { signal } from "nsh";
import { failure, request } from "./client";
import { opId } from "./profile";

/** Off until an import was tried against a real Plex server. The card says so meanwhile. */
export const plexOpen = signal(false);

export interface PlexCard {
  servers: { id: string; name: string }[];
  connection: null | {
    server_id: string;
    remote_name: string;
    connected_at: string;
    checked_at: string | null;
    error: string | null;
  };
  run: Run | null;
}
export interface SignIn {
  id: string;
  code: string;
  url: string;
  expires_at: string;
  state: "waiting" | "done" | "expired" | "failed";
  error: string | null;
}
export interface RemoteList {
  remote_id: string;
  name: string;
  kind: "audio" | "video";
  smart: boolean;
  /** About this many: Plex also counts entries whose file is gone. */
  count: number;
  changed_at: string | null;
  reason: string | null;
  link: null | {
    list_id: string;
    list_name: string;
    synced_at: string | null;
    error: string | null;
    waiting: string | null;
  };
}
export interface RunList {
  remote_id: string;
  name: string;
  state: "waiting" | "reading" | "matching" | "done" | "stopped" | "failed";
  read: number;
  of: number | null;
  found: number;
  unsure: number;
  missing: number;
  left_out: number;
  list_id: string | null;
  error: string | null;
}
export interface Run {
  id: string;
  preview: boolean;
  state: "running" | "done" | "stopped" | "failed";
  started_at: string;
  lists: RunList[];
}
export interface ImportTitle {
  id: string;
  title: string;
  artist: string;
  album: string;
  year: number | null;
  duration_ms: number | null;
}
export interface ImportRow {
  position: number;
  state: "found" | "unsure" | "missing" | "left_out" | "removed_here" | "added_here";
  proof: string | null;
  kind: "track" | "movie" | "episode";
  title: string;
  artist: string;
  album: string;
  season_number: number | null;
  episode_number: number | null;
  duration_ms: number | null;
  match: ImportTitle | null;
  candidates: ImportTitle[];
}
export type RowFilter = "found" | "unsure" | "missing" | "left_out";
export interface RowPage {
  total: number;
  offset: number;
  items: ImportRow[];
}
export type RowChoice =
  | { choice: "entity"; entity_id: string }
  | { choice: "left_out" }
  | { choice: "automatic" };
/** Where the rows of a preview or of a linked list are read and decided. */
export interface RowSource {
  read: (filter: RowFilter, offset: number) => Promise<RowPage>;
  choose: (position: number, choice: RowChoice) => Promise<ImportRow>;
}
export interface PlexLink {
  service: string;
  remote_name: string;
  generated: boolean;
  synced_at: string | null;
  attempted_at: string | null;
  error: string | null;
  found: number;
  unsure: number;
  missing: number;
  left_out: number;
  waiting: null | {
    reason: "large_removal" | "empty_answer";
    token: string;
    added: number;
    removed: number;
    entries: number;
  };
}
export interface PlexServer {
  id: string;
  name: string;
  url: string;
  machine_id: string;
  accounts: number;
}

// The API types do not hold these routes yet. Once they do, `request` can be used as it is.
const call = request as unknown as <T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  route: string,
  options?: { path?: Record<string, string | number>; query?: object; body?: unknown },
) => Promise<T>;
const at = (list: string) => ({ path: { id: list.replace(/^playlist-/, "") } });
const pageSize = 50;

export const plexCard = async (): Promise<PlexCard | undefined> =>
  (await call<{ services: ({ service: string } & PlexCard)[] }>("GET", "/v1/services")).services
    .find((s) => s.service === "plex");
export const signInToPlex = (server_id: string) =>
  call<SignIn>("POST", "/v1/services/plex/sign-in", { body: { server_id } });
export const plexSignIn = (id: string) =>
  call<SignIn>("GET", "/v1/services/plex/sign-in/{id}", { path: { id } });
/** Imported playlists stay; they no longer follow Plex. */
export const disconnectPlex = () => call<void>("DELETE", "/v1/services/plex");
export const plexLists = async () =>
  (await call<{ lists: RemoteList[] }>("GET", "/v1/services/plex/lists")).lists;

/** Reads and matches the lists. Nothing here changes. */
export const previewLists = (lists: string[]) =>
  call<Run>("POST", "/v1/services/plex/runs", {
    body: { preview: true, lists: lists.map((remote_id) => ({ remote_id })) },
  });
export type Target = { new: { op_id: string; name?: string } } | { list_id: string };
export const newTarget = (name: string): Target => ({ new: { op_id: opId(), name } });
export const importLists = (from_run: string, lists: { remote_id: string; target: Target }[]) =>
  call<Run>("POST", "/v1/services/plex/runs", { body: { preview: false, from_run, lists } });
export const readRun = (run: string) =>
  call<Run>("GET", "/v1/services/plex/runs/{run}", { path: { run } });
export const stopRun = (run: string) =>
  call<Run>("POST", "/v1/services/plex/runs/{run}/stop", { path: { run } });

function rowsAt(route: string, path: Record<string, string>): RowSource {
  return {
    read: (filter, offset) =>
      call("GET", route, { path, query: { filter, offset, limit: pageSize } }),
    choose: (position, body) =>
      call("PUT", route + "/{position}", { path: { ...path, position }, body }),
  };
}
export const previewRows = (run: string, remote: string) =>
  rowsAt("/v1/services/plex/runs/{run}/lists/{remote}/items", { run, remote });
export const linkRows = (list: string) => rowsAt("/v1/lists/{id}/link/items", at(list).path);

type Linked = { link: PlexLink | null };
export const readLink = async (list: string) =>
  (await call<Linked>("GET", "/v1/lists/{id}/link", at(list))).link;
export const runLink = async (list: string) =>
  (await call<Linked>("POST", "/v1/lists/{id}/link/run", at(list))).link;
export const decideLink = async (list: string, token: string, accept: boolean) =>
  (await call<Linked>("POST", "/v1/lists/{id}/link/decision", {
    ...at(list),
    body: { token, accept },
  })).link;
export const endLink = (list: string) => call<void>("DELETE", "/v1/lists/{id}/link", at(list));

export const plexServers = async () =>
  (await call<{ servers: PlexServer[] }>("GET", "/v1/admin/service-servers")).servers;
export const addPlexServer = (url: string, name: string) =>
  call<PlexServer>("POST", "/v1/admin/service-servers", { body: { service: "plex", url, name } });
export const changePlexServer = (id: string, url: string, name: string) =>
  call<PlexServer>("PATCH", "/v1/admin/service-servers/{id}", {
    path: { id },
    body: { url, name },
  });
export const removePlexServer = (id: string) =>
  call<void>("DELETE", "/v1/admin/service-servers/{id}", { path: { id } });

export interface PlexRoot {
  remote_root: string;
  library_path_id: string;
  library: string;
  path: string;
  /** Entries whose file has the same name, size and folders on both sides. */
  agreed: number;
  by_hand: boolean;
  example: { remote: string; local: string } | null;
}
type Roots = { roots: PlexRoot[] };
export const plexRoots = async (id: string) =>
  (await call<Roots>("GET", "/v1/admin/service-servers/{id}/roots", { path: { id } })).roots;
/** Replaces the folders entered by hand. The next run finds the others again. */
export const setPlexRoots = async (
  id: string,
  roots: { remote_root: string; library_path_id: string }[],
) =>
  (await call<Roots>("PUT", "/v1/admin/service-servers/{id}/roots", {
    path: { id },
    body: { roots },
  }))
    .roots;

const reasons: Record<string, string> = {
  not_connected: "Connect Plex first.",
  token_refused: "Plex no longer accepts the connection. Connect again.",
  remote_user_changed: "The Plex server knows this account as someone else now. Connect again.",
  server_unreachable: "The Plex server does not answer. Check that it runs, then try again.",
  service_unavailable: "plex.tv does not answer. Try again later.",
  no_access: "This Plex account has no access to the server.",
  not_this_server: "Another Plex server answers at this address. Ask an administrator to check it.",
  not_plex: "No Plex server answers at this address.",
  already_added: "This Plex server is here already.",
  needs_https: "An address outside your home network must start with https://.",
  too_soon: "Wait a few seconds, then ask for a new code.",
  busy: "Another import from Plex is running. Wait until it is done.",
  linked_elsewhere: "The playlist here takes changes from another Plex playlist already.",
  smart_playlist: "A smart playlist here cannot take songs from Plex.",
  too_long: "This playlist is too long to import.",
  empty: "This playlist is empty.",
  unreadable: "Plex sent an answer that Heya cannot read.",
  remote_changed: "The playlist changed in Plex while Heya read it. Try again.",
  incomplete: "Plex did not send the whole playlist. Try again.",
  remote_missing: "This playlist is no longer in Plex.",
  failed: "Heya could not import this playlist. Try again.",
  changed: "The playlist changed in Plex again. Look at the new numbers.",
};
export const plexCode = (code: string | null) => reasons[code ?? ""] ?? "";
export function plexReason(e: unknown) {
  const f = failure(e);
  return reasons[f.code] ?? f.message;
}

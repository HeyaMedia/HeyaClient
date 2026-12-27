// Lists from other services (/v1/services), such as the playlists of a Plex server.
import { signal } from "nsh";
import { later, said, t } from "../i18n";
import { failure, request, type Schema, upload } from "./client";
import { opId } from "./profile";

/** On since the server read a real Plex server, on December 25, 2026. */
export const plexOpen = signal(true);
/** Writing back to Plex, off until a first write was tried. */
export const plexWrites = signal(false);

export type PlexCard = Schema["ServiceCard"];
export type SignIn = Schema["ServiceSignIn"];
export type FoundServer = SignIn["servers"][number];
export type RemoteList = Schema["ServiceList"];
export type RunList = Schema["ImportRunList"];
export type Run = Schema["ImportRun"];
export type ImportTitle = Schema["ImportTitle"];
export type ImportRow = Schema["ImportRow"];
export type RowFilter = Schema["ImportRowFilter"];
export type RowPage = Schema["ImportRows"];
export type RowChoice = Schema["ImportChoice"];
export type PlexLink = Schema["ListLink"];
export type WritePlan = Schema["ListWritePlan"];
export type WriteLine = Schema["ListWriteLine"];
export type PlexServer = Schema["ServiceServer"];
export type PlexRoot = Schema["ServiceFolder"];
/** Where the rows of a preview or of a linked list are read and decided. */
export interface RowSource {
  read: (filter: RowFilter, offset: number) => Promise<RowPage>;
  choose: (position: number, choice: RowChoice) => Promise<ImportRow>;
}

const at = (list: string) => ({ path: { id: list.replace(/^playlist-/, "") } });
const pageSize = 50;

export const plexCard = async () =>
  (await request("GET", "/v1/services")).services
    .find((s) => s.service === "plex");
export const signInToPlex = () => request("POST", "/v1/services/plex/sign-in", { body: {} });
export const plexSignIn = (id: string) =>
  request("GET", "/v1/services/plex/sign-in/{id}", { path: { id } });
/** Answers at once. `plexSignIn` tells when the server is connected, or why it is not. */
export const choosePlexServer = (id: string, machine_id: string) =>
  request("POST", "/v1/services/plex/sign-in/{id}/server", {
    path: { id },
    body: { machine_id },
  });
/** Imported playlists stay; they no longer follow Plex. */
export const disconnectPlex = () => request("DELETE", "/v1/services/plex");
export const plexLists = async () => (await request("GET", "/v1/services/plex/lists")).lists;

/** Reads and matches the lists. Nothing here changes. */
export const previewLists = (lists: string[]) =>
  request("POST", "/v1/services/plex/runs", {
    body: { preview: true, lists: lists.map((remote_id) => ({ remote_id })) },
  });
export type Target = Schema["ImportTarget"];
export const newTarget = (name: string): Target => ({ new: { op_id: opId(), name } });
export const importLists = (from_run: string, lists: { remote_id: string; target: Target }[]) =>
  request("POST", "/v1/services/plex/runs", { body: { preview: false, from_run, lists } });
export const readRun = (run: string) =>
  request("GET", "/v1/services/plex/runs/{run}", { path: { run } });
export const stopRun = (run: string) =>
  request("POST", "/v1/services/plex/runs/{run}/stop", { path: { run } });

const page = (filter: RowFilter, offset: number) => ({ filter, offset, limit: pageSize });
export const previewRows = (run: string, remote: string): RowSource => ({
  read: (filter, offset) =>
    request("GET", "/v1/services/plex/runs/{run}/lists/{remote}/items", {
      path: { run, remote },
      query: page(filter, offset),
    }),
  choose: (position, body) =>
    request("PUT", "/v1/services/plex/runs/{run}/lists/{remote}/items/{position}", {
      path: { run, remote, position },
      body,
    }),
});

// Playlists from a file. A preview and an import work like those from Plex.
export const previewFile = async (name: string, file: Blob) =>
  await upload("/v1/services/file/runs?name=" + encodeURIComponent(name), file) as Run;
export const importFileLists = (run: string, lists: { remote_id: string; target: Target }[]) =>
  request("POST", "/v1/services/file/runs/{run}/import", { path: { run }, body: { lists } });
export const readFileRun = (run: string) =>
  request("GET", "/v1/services/file/runs/{run}", { path: { run } });
export const stopFileRun = (run: string) =>
  request("POST", "/v1/services/file/runs/{run}/stop", { path: { run } });
export const filePreviewRows = (run: string, remote: string): RowSource => ({
  read: (filter, offset) =>
    request("GET", "/v1/services/file/runs/{run}/lists/{remote}/items", {
      path: { run, remote },
      query: page(filter, offset),
    }),
  choose: (position, body) =>
    request("PUT", "/v1/services/file/runs/{run}/lists/{remote}/items/{position}", {
      path: { run, remote, position },
      body,
    }),
});
export const linkRows = (list: string): RowSource => ({
  read: (filter, offset) =>
    request("GET", "/v1/lists/{id}/link/items", { ...at(list), query: page(filter, offset) }),
  choose: (position, body) =>
    request("PUT", "/v1/lists/{id}/link/items/{position}", {
      path: { ...at(list).path, position },
      body,
    }),
});

export const readLink = async (list: string) =>
  (await request("GET", "/v1/lists/{id}/link", at(list))).link ?? null;
// Reading and writing a long playlist takes minutes, so these have no time limit.
const long = (list: string) => ({ ...at(list), timeout: 0 });
export const runLink = async (list: string) =>
  (await request("POST", "/v1/lists/{id}/link/run", long(list))).link ?? null;
export const decideLink = async (list: string, token: string, accept: boolean) =>
  (await request("POST", "/v1/lists/{id}/link/decision", {
    ...long(list),
    body: { token, accept },
  })).link ?? null;
/** What a write to Plex would change. Nothing is written. */
export const previewWrite = (list: string) =>
  request("POST", "/v1/lists/{id}/link/write/preview", long(list));
/** Turns writing on, and writes exactly what the preview showed. */
export const confirmWrite = async (list: string, token: string) =>
  (await request("PUT", "/v1/lists/{id}/link/write", { ...long(list), body: { token } })).link ??
    null;
export const stopWriting = async (list: string) =>
  (await request("DELETE", "/v1/lists/{id}/link/write", at(list))).link ?? null;
/** What putting the Plex playlist back as it was before the first write would change. */
export const previewOriginal = (list: string) =>
  request("POST", "/v1/lists/{id}/link/original/preview", long(list));
/** Puts it back, and turns writing off. */
export const putOriginalBack = async (list: string, token: string) =>
  (await request("PUT", "/v1/lists/{id}/link/original", { ...long(list), body: { token } })).link ??
    null;
export const endLink = (list: string) => request("DELETE", "/v1/lists/{id}/link", at(list));

export const plexServers = async () => (await request("GET", "/v1/admin/service-servers")).servers;
export const addPlexServer = (url: string, name: string) =>
  request("POST", "/v1/admin/service-servers", { body: { service: "plex", url, name } });
export const changePlexServer = (id: string, url: string, name: string) =>
  request("PATCH", "/v1/admin/service-servers/{id}", {
    path: { id },
    body: { url, name },
  });
export const removePlexServer = (id: string) =>
  request("DELETE", "/v1/admin/service-servers/{id}", { path: { id } });

export const plexRoots = async (id: string) =>
  (await request("GET", "/v1/admin/service-servers/{id}/roots", { path: { id } })).roots;
/** Replaces the folders entered by hand. The next run finds the others again. */
export const setPlexRoots = async (
  id: string,
  roots: { remote_root: string; library_path_id: string }[],
) =>
  (await request("PUT", "/v1/admin/service-servers/{id}/roots", {
    path: { id },
    body: { roots },
  }))
    .roots;

const reasons: Record<string, string> = {
  not_connected: later("Connect Plex first."),
  token_refused: later("Plex no longer accepts the connection. Connect again."),
  remote_user_changed: later(
    "The Plex server knows this account as someone else now. Connect again.",
  ),
  server_unreachable: later("The Plex server does not answer. Check that it runs, then try again."),
  service_unavailable: later("plex.tv does not answer. Try again later."),
  no_access: later("This Plex account has no access to the server."),
  not_this_server: later(
    "Another Plex server answers at this address. Ask an administrator to check it.",
  ),
  wrong_machine: later("Another Plex server answers at the address that Plex names for this one."),
  ask_admin: later("An administrator has to add this server first."),
  not_plex: later("No Plex server answers at this address."),
  already_added: later("This Plex server is here already."),
  needs_https: later("An address outside your home network must start with https://."),
  too_soon: later("Wait a few seconds, then ask for a new code."),
  busy: later("Another import from Plex is running. Wait until it is done."),
  linked_elsewhere: later("The playlist here takes changes from another Plex playlist already."),
  smart_playlist: later("A smart playlist here cannot take songs from Plex."),
  too_long: later("This playlist is too long to import."),
  empty: later("This playlist is empty."),
  unreadable: later("Plex sent an answer that Heya cannot read."),
  remote_changed: later("The playlist changed in Plex while Heya read it. Try again."),
  incomplete: later("Plex did not send the whole playlist. Try again."),
  remote_missing: later("This playlist is no longer in Plex."),
  failed: later("Heya could not import this playlist. Try again."),
  interrupted: later("This import was interrupted. Start it again."),
  preview_full: later("This is too much for one import. Import some of the playlists first."),
  unnamed: later(
    "The file has no titles for these songs. Ask Google for the music library songs and the history as well.",
  ),
  changed: later("The playlist changed in Plex again. Look at the new numbers."),
};
export const plexCode = (code?: string | null) => said(reasons[code ?? ""]) ?? "";
export function plexReason(e: unknown) {
  const f = failure(e);
  return said(reasons[f.code]) ?? f.message;
}
const fileReasons: Record<string, string> = {
  busy: later("Another import is running. Wait until it is done."),
  unreadable_file: later("Heya cannot open this file. It may be damaged."),
  file_too_large: later("This file is too large when unpacked."),
  no_playlists: later("Heya found no playlists in this file."),
  too_many_lists: later("This file has more than 200 playlists."),
};
/** The same, for an import from a file. */
export const fileReason = (e: unknown) => said(fileReasons[failure(e).code]) ?? plexReason(e);
/** Why a file was refused. A server that lacks this import does not know the address. */
export const refusedFile = (e: unknown) =>
  [404, 405].includes(failure(e).status)
    ? t("Your server is too old for this. Update it first.")
    : fileReason(e);
const linkReasons: Record<string, string> = {
  not_linked: later("This playlist is no longer connected to the one in Plex. Import it again."),
  unsupported: later("Heya cannot write this playlist to the other service."),
  smart_playlist: later(
    "This is a smart playlist in Plex. Plex fills it by itself, so Heya cannot write to it.",
  ),
  read_only: later("Your Plex account may not change this playlist."),
  storage_unavailable: later(
    "A folder of your libraries does not answer, or files wait for an administrator. Heya writes nothing to Plex until that is solved.",
  ),
  empty_answer: later("The playlist is suddenly empty in Plex. Heya changed nothing."),
  remote_changed: later("The playlist changed in Plex at the same moment. Try again."),
  write_unfinished: later(
    "A write to this playlist stopped before it was finished. Press Check now, and Heya finishes it first.",
  ),
  write_failed: later("The write to Plex stopped. Press Check now, and Heya finishes it."),
  busy: later("Heya is working on this playlist right now. Try again in a minute."),
  sync_failed: later("Something went wrong between Heya and Plex. Try again."),
};
/** The same, for a playlist that is linked to one in Plex. */
export const linkCode = (code?: string | null) => said(linkReasons[code ?? ""]) ?? plexCode(code);
export const linkReason = (e: unknown) => said(linkReasons[failure(e).code]) ?? plexReason(e);

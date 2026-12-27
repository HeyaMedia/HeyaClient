// Matches that a person decides: which record an item is, and which title a
// file belongs to (/v1/admin/libraries/{id}/review and /files).
import { request, type Schema, way } from "./client";
import { untracked } from "nsh";
import { onWritten, tellsOwnChanges } from "./events";
import { reviewCounts } from "./libraryReview";

export type Candidate = Schema["Candidate"];
export type Edition = Schema["CandidateEdition"];
export type LooseFile = Schema["FileRow"];
export type FileChoice = Schema["FileChoice"];
export type MatchPart = Schema["MatchPart"];

const slow = { timeout: 60_000 };
/** The server says when it has read suggestions that a page did not wait for. It came with
 * the word about own changes. */
export const tellsSuggestions = tellsOwnChanges;
/** It reads for 20 seconds at most, and says nothing when it found nothing new. */
export const suggestionsWithin = 21_000;
/** Hears that the matches of a library changed. */
export const onSuggestions = (library: string, hear: () => void) =>
  onWritten((of) => {
    if (of.includes(`/v1/admin/libraries/${library}/review`)) hear();
  });
/** Items with candidates, where none was certain enough. */
type Choice = { kind?: string; group?: string };
/** With `counts_pending` the rows came before their counts: `undecidedCounts` has those. */
export const undecided = (
  library: string,
  page: Choice & { offset?: number; limit?: number } = {},
) =>
  request("GET", "/v1/admin/libraries/{id}/review", {
    path: { id: library },
    query: { scope: "ambiguous", later: true, ...page },
  });
export const undecidedCounts = (library: string, of: Choice) =>
  reviewCounts(library, { scope: "ambiguous", ...of });
/** Albums that the server accepted by itself, newest first. `batch` takes them back. */
export const automatic = (library: string, page: { offset?: number; limit?: number }) =>
  request("GET", "/v1/admin/libraries/{id}/review", {
    path: { id: library },
    query: { accepted: "automatic", ...page },
  });
/** A name for everything that one press accepts, for `undo`. */
export const newBatch = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(
    /x/g,
    () => Math.floor(Math.random() * 16).toString(16),
  );
/** Gives up to 200 items the candidate that was chosen for each. Calls of one press share `batch`. */
export const choose = (library: string, choices: Schema["ItemChoice"][], batch: string) =>
  request("POST", "/v1/admin/libraries/{id}/review/select", {
    path: { id: library },
    body: { choices, batch },
    ...slow,
  });
/** Takes back what the calls with this `batch` accepted, or only `items` of it. Items changed since then stay. */
export async function undo(library: string, batch: string, items?: string[]) {
  const restored: string[] = [];
  const kept: Schema["Undone"]["kept"] = [];
  for (;;) {
    const part = await request("POST", "/v1/admin/libraries/{id}/review/undo", {
      path: { id: library },
      body: { undo: batch, items },
      ...slow,
    });
    restored.push(...part.restored);
    kept.push(...part.kept);
    if (!part.remaining || !part.restored.length) return { restored, kept };
  }
}
export type Accepted = Schema["Accepted"];
/** Accepts the items whose only candidate fits, 200 at a time. A dry run says which they are. */
export const approveCertain = (
  library: string,
  options: { dry_run?: boolean; ids?: string[]; after?: string; kind?: string; batch?: string },
) =>
  request("POST", "/v1/admin/libraries/{id}/review/approve", {
    path: { id: library },
    body: { ...options, limit: 200 },
    ...slow,
  });
/** The first `wanted` files. The server gives up to 200 at a time. */
export async function files(
  library: string,
  state: "unrecognized" | "assigned",
  q: string,
  wanted: number,
) {
  const found: LooseFile[] = [];
  for (;;) {
    const page = await request("GET", "/v1/admin/libraries/{id}/files", {
      path: { id: library },
      query: {
        state,
        q: q || undefined,
        limit: Math.min(200, wanted - found.length),
        offset: found.length || undefined,
      },
    });
    found.push(...page.files);
    if (!page.files.length || found.length >= Math.min(wanted, page.total)) {
      return { files: found, total: page.total };
    }
  }
}
/** One waiting item, with the songs of each suggested album. The server reads them when asked. */
export const withSongs = async (library: string, id: string) =>
  (await request("GET", "/v1/admin/libraries/{id}/review", {
    path: { id: library },
    query: { scope: "ambiguous", q: id, songs: true, limit: 1 },
  })).rows.find((row) => row.id === id);
/** The address of half a minute of a file. Making it takes up to a second. */
export async function sample(file: string) {
  const { url } = await request("POST", "/v1/admin/files/{id}/sample", { path: { id: file } });
  return new URL(url, untracked(way)).href;
}

/** The newest run that fixes what it can. Servers before 0.1.6 do not have it. */
export const fix = (library: string) =>
  request("GET", "/v1/admin/libraries/{id}/review/fix", { path: { id: library } });
/** Looks at everything that waits, and changes nothing. */
export const lookForFixes = (library: string) =>
  request("POST", "/v1/admin/libraries/{id}/review/fix", {
    path: { id: library },
    body: { dry_run: true },
  });
/** Fixes what the run found, or only `what`. `undo` takes the run back. Without `what`,
 * the suggestions of the AI provider stay as they are. */
export const applyFixes = (
  library: string,
  run: string,
  what: { rules?: string[]; items?: string[] } = {},
) =>
  request("POST", "/v1/admin/libraries/{id}/review/fix", {
    path: { id: library },
    body: { dry_run: false, run, ...what },
  });
export const steerFix = (library: string, run: string, action: Schema["MatchFixAction"]) =>
  request("PATCH", "/v1/admin/libraries/{id}/review/fix", {
    path: { id: library },
    body: { run, action },
  });
/** The files of an item and of what it holds. */
export const itemFiles = (library: string, item_id: string) =>
  request("GET", "/v1/admin/libraries/{id}/files", {
    path: { id: library },
    query: { state: "all", item_id, limit: 200 },
  });
export const findTitles = (library: string, q: string, artist?: string) =>
  request("GET", "/v1/admin/libraries/{id}/files/matches", {
    path: { id: library },
    query: { q, artist: artist || undefined },
  });
export const parts = (library: string, record: string) =>
  request("GET", "/v1/admin/libraries/{id}/files/matches/{record}/parts", {
    path: { id: library, record },
  });
export const assign = (library: string, provider_id: string, files: FileChoice[]) =>
  request("POST", "/v1/admin/libraries/{id}/files/assign", {
    path: { id: library },
    body: { target: { provider_id }, files },
    ...slow,
  });
export const unassign = (library: string, file_ids: string[]) =>
  request("POST", "/v1/admin/libraries/{id}/files/unassign", {
    path: { id: library },
    body: { file_ids },
    ...slow,
  });

export type SeasonIssue = Schema["SeasonIssue"];
export type NumberedFile = Schema["NumberedFile"];
export type NumberedEpisode = Schema["Episode"];
export type FileMove = Schema["FileMove"];

/** Seasons whose files may sit on the wrong episodes. */
export const seasons = (library: string, limit: number) =>
  request("GET", "/v1/admin/libraries/{id}/seasons/review", {
    path: { id: library },
    query: { limit },
  });
/** The files of a season, each with its episode now and the one it seems to be. */
export const numbering = (season: string) =>
  request("GET", "/v1/admin/seasons/{season_id}/numbering", {
    path: { season_id: season },
  });
/** Moves files with their watched state, history and playlists. A dry run only counts. */
export const moveFiles = (season: string, files: FileMove[], dry_run: boolean) =>
  request("POST", "/v1/admin/seasons/{season_id}/numbering", {
    path: { season_id: season },
    body: { files, dry_run },
    ...slow,
  });
export const undoMove = (season: string) =>
  request("POST", "/v1/admin/seasons/{season_id}/numbering/undo", {
    path: { season_id: season },
    ...slow,
  });
export const keepNumbering = (season: string) =>
  request("POST", "/v1/admin/seasons/{season_id}/numbering/keep", {
    path: { season_id: season },
    ...slow,
  });

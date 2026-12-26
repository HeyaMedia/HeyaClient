// What an account watched and listened to in Plex, brought here by hand (/v1/services/plex/plays).
import { later, said } from "../i18n";
import { request, type Schema } from "./client";
import { type ImportRow, plexCode, plexReason, type RowSource } from "./imports";

export type PlayKind = Schema["PlayImportKind"];
export type PlayNumbers = Schema["PlayImportKindNumbers"];
export type PlayImport = Schema["PlayImport"];
export type LastPlayImport = Schema["LastPlayImport"];

/** Reads Plex and counts what would come. Nothing here or there changes. */
export const lookAtPlays = (): Promise<PlayImport> =>
  request("POST", "/v1/services/plex/plays/preview");
export const readPlays = (id: string): Promise<PlayImport> =>
  request("GET", "/v1/services/plex/plays/preview/{id}", { path: { id } });
export const stopPlays = (id: string): Promise<PlayImport> =>
  request("POST", "/v1/services/plex/plays/preview/{id}/stop", { path: { id } });
export const importPlays = (id: string, kinds: PlayKind[]): Promise<PlayImport> =>
  request("POST", "/v1/services/plex/plays/preview/{id}/import", { path: { id }, body: { kinds } });
/** Takes back what every import of plays brought and nobody changed since. */
export const undoPlays = (): Promise<Schema["PlayImportUndone"]> =>
  request("DELETE", "/v1/services/plex/plays");

/** The titles of a preview. A choice answers with new numbers, given to `counted`. */
export function playRows(id: string, counted: (now: PlayImport) => void): RowSource {
  const read = new Map<number, ImportRow>();
  return {
    read: async (filter, offset) => {
      const page = await request("GET", "/v1/services/plex/plays/preview/{id}/items", {
        path: { id },
        query: { filter, offset, limit: 50 },
      });
      for (const r of page.items) read.set(r.position, r);
      return page;
    },
    choose: async (position, choice) => {
      counted(
        await request("PUT", "/v1/services/plex/plays/preview/{id}/items/{position}", {
          path: { id, position },
          body: choice,
        }),
      );
      const was = read.get(position)!;
      if (choice.choice === "automatic") return was;
      return choice.choice === "left_out"
        ? { ...was, state: "left_out", candidates: [] }
        : { ...was, state: "found", proof: "hand", candidates: [] };
    },
  };
}

const reasons: Record<string, string> = {
  stopped: later("Stopped. Nothing was imported."),
  preview_gone: later("The server no longer has these numbers. Start a new preview."),
  filter_ignored: later(
    "This Plex server cannot say which titles were played. Update it, then try again.",
  ),
  too_long: later("Plex names more titles than Heya can take over at once."),
  incomplete: later("Plex did not send everything. Try again."),
  failed: later("Something went wrong, and nothing was imported. Try again."),
};
export const playsCode = (code?: string | null) =>
  said(reasons[code ?? ""]) || plexCode(code) || said(reasons.failed!);
export const playsReason = (e: unknown) =>
  said(reasons[(e as { code?: string } | null)?.code ?? ""]) ?? plexReason(e);

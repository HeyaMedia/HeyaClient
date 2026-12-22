import { request, type Schema } from "./client";

export type SubtitleAction = Schema["DiscoveryRequest"];
export type Candidate = Omit<Schema["SubtitleMatch"], "confidence"> & {
  confidence: "file" | "movie" | "episode";
};
export type SubtitleResponse =
  | Exclude<Schema["Discovery"], { state: "matches" | "acquired" }>
  | { state: "matches"; candidates: Candidate[] }
  | { state: "acquired"; track: number; remaining: number | null };

function recognized(candidate: Schema["SubtitleMatch"]): candidate is Candidate {
  return candidate.confidence === "file" || candidate.confidence === "movie" ||
    candidate.confidence === "episode";
}

/** Deletes a subtitle that was downloaded for a media file. */
export const deleteSubtitle = (file: string, subtitle: string) =>
  request("DELETE", "/v1/files/{id}/subtitles/{subtitle}", { path: { id: file, subtitle } });

/** Where a search belongs: a running playback, or one file of a film's or an episode's page. */
export type SubtitleTarget = { playback: string } | { item: string; file?: string };

/** The subtitles that a film or an episode has now. */
export const itemSubtitles = (item: string, file?: string) =>
  request("GET", "/v1/items/{id}/subtitles", {
    path: { id: item },
    query: { file },
    timeout: 30000,
  });

export async function subtitles(
  target: SubtitleTarget,
  body: SubtitleAction,
): Promise<SubtitleResponse> {
  const timeout = 42000;
  const result = "playback" in target
    ? await request("POST", "/v1/play/{id}/subtitles", {
      path: { id: target.playback },
      body,
      timeout,
    })
    : await request("POST", "/v1/items/{id}/subtitles", {
      path: { id: target.item },
      query: { file: target.file },
      body,
      timeout,
    });
  if (result.state === "matches") {
    return { ...result, candidates: result.candidates.filter(recognized) };
  }
  if (result.state === "acquired") return { ...result, remaining: result.remaining ?? null };
  return result;
}

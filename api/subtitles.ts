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

export async function subtitles(
  playback: string,
  input: SubtitleAction,
): Promise<SubtitleResponse> {
  const result = await request("POST", "/v1/play/{id}/subtitles", {
    path: { id: playback },
    body: input,
    timeout: 42000,
  });
  if (result.state === "matches") {
    return { ...result, candidates: result.candidates.filter(recognized) };
  }
  if (result.state === "acquired") return { ...result, remaining: result.remaining ?? null };
  return result;
}

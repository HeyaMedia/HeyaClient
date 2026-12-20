import { request } from "./client";

export type SubtitleFilter = { language: string; forced: boolean; hearing_impaired: boolean };
export type SubtitleAction =
  | { action: "status" }
  | ({ action: "search" } & SubtitleFilter)
  | { action: "acquire"; choice: string };
export type Candidate = {
  choice: string;
  release: string;
  confidence: "file" | "movie" | "episode";
  downloads: number;
  trusted: boolean;
};
export type SubtitleResponse =
  | { state: "ready"; languages: { code: string; label: string }[]; preferred: string }
  | { state: "disabled" | "failed"; reason: string }
  | { state: "limited"; quota: boolean; retry_seconds: number }
  | { state: "matches"; candidates: Candidate[] }
  | { state: "acquired"; track: number; remaining: number | null };

export function subtitles(playback: string, input: SubtitleAction) {
  return request<SubtitleResponse>("POST", `/v1/play/${playback}/subtitles`, input, 42000);
}

// New and coming albums of the artists that somebody plays or loves (GET /v1/music/releases).
import { request, type Schema } from "./client";

export type MusicRelease = Schema["MusicRelease"];

export const musicReleases = (singles: boolean) =>
  request("GET", "/v1/music/releases", { query: singles ? { singles } : {} });

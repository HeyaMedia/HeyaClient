// The radio host: an AI voice that says a few words between two songs (/v1/assistant/breaks). Its
// settings belong to the account, so every device has the same (/v1/account/radio-host).
import { signal, untracked } from "nsh";
import { request, type Schema, way } from "./client";

export type RadioHost = Schema["RadioHost"];
export type RadioHostChange = Schema["RadioHostChange"];
export type Place = NonNullable<RadioHost["place"]>;

/** A voice of the chosen model. Without a language it speaks every one alike. */
export type HostVoice = NonNullable<RadioHost["voice_list"]>[number];
/** The voices of the model. An older server only names them. */
export const voicesOf = (host: RadioHost): HostVoice[] =>
  host.voice_list ?? host.voices.map((name) => ({
    name,
    title: null,
    language: null,
    gender: null,
    accent: null,
  }));

/** What the account chose, once a server that has a host said it. */
export const radioHost = signal<RadioHost | null>(null);

export async function readRadioHost() {
  const now = await request("GET", "/v1/account/radio-host");
  radioHost.set(now);
  return now;
}

/** Saves the settings with `part` in place of what they were. */
export async function changeRadioHost(part: Partial<RadioHostChange>) {
  const now = untracked(radioHost)!;
  const { on, songs_from, songs_to, language, character, place } = now;
  const body = {
    on,
    songs_from,
    songs_to,
    // The voice that speaks now may be a suggestion, which should stay one.
    voice: now.voice_fits ? null : now.voice_chosen ?? now.voice,
    language,
    // An older server knows neither.
    ...(character ? { character, place: place?.id ?? null } : {}),
    ...part,
  };
  radioHost.set(await request("PUT", "/v1/account/radio-host", { body }));
}

/** Towns by the beginning of their name. The server asks the weather service. */
export async function findPlaces(q: string, language: string, signal: AbortSignal) {
  const query = { q, language };
  return (await request("GET", "/v1/assistant/places", { query, signal, timeout: 15_000 })).items;
}

/** The words for the break between two songs, and the address of their sound. */
export async function makeBreak(
  after: string,
  before: string,
  language: string,
  signal: AbortSignal,
) {
  const base = untracked(way);
  const made = await request("POST", "/v1/assistant/breaks", {
    body: { after, before, language },
    signal,
    timeout: 90_000,
  });
  return spoken(base, made);
}

/**
 * A few words by one voice about two invented songs. The server has each voice speak once in each
 * language and keeps it for everybody, so the first time takes a few seconds.
 */
export async function sampleVoice(
  voice: string,
  language: string,
  character: string | undefined,
  signal: AbortSignal,
) {
  const base = untracked(way);
  return spoken(
    base,
    await request("POST", "/v1/assistant/voices", {
      body: { voice, language, character },
      signal,
      timeout: 90_000,
    }),
  );
}

const spoken = (base: string, { text, url, duration_ms }: Schema["RadioBreak"]) => ({
  text,
  /** In milliseconds, when it is known. */
  length: duration_ms ?? 0,
  url: url.startsWith("/v1/") ? base + url : "",
});

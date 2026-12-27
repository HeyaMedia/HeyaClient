// The radio host: an AI voice that says a few words between two songs (/v1/assistant/breaks). Its
// settings belong to the account, so every device has the same (/v1/account/radio-host).
import { signal, untracked } from "nsh";
import { request, type Schema, way } from "./client";

export type RadioHost = Schema["RadioHost"];
export type RadioHostChange = Schema["RadioHostChange"];

/** What the account chose, once a server that has a host said it. */
export const radioHost = signal<RadioHost | null>(null);

export async function readRadioHost() {
  const now = await request("GET", "/v1/account/radio-host");
  radioHost.set(now);
  return now;
}

/** Saves the settings with `part` in place of what they were. */
export async function changeRadioHost(part: Partial<RadioHostChange>) {
  const { on, songs_from, songs_to, voice, language } = untracked(radioHost)!;
  const body = { on, songs_from, songs_to, voice, language, ...part };
  radioHost.set(await request("PUT", "/v1/account/radio-host", { body }));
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
  signal: AbortSignal,
) {
  const base = untracked(way);
  return spoken(
    base,
    await request("POST", "/v1/assistant/voices", {
      body: { voice, language },
      signal,
      timeout: 90_000,
    }),
  );
}

const spoken = (base: string, { text, url }: Schema["RadioBreak"]) => ({
  text,
  url: url.startsWith("/v1/") ? base + url : "",
});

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
  return { text: made.text, url: made.url.startsWith("/v1/") ? base + made.url : "" };
}

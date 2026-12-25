// Shows what plays in the Discord app on this computer. Off until someone turns it on,
// for one account on this device. What is sent is text and times: never an address.
import { Discord, type DiscordActivity } from "heya-native";
import { cleanup, computed, effect, signal, untracked } from "nsh";
import { fixtures, signedIn, username } from "../api/client";
import { maySharePlaying } from "../api/rights";
import type { Playable } from "../library";
import {
  audioRate,
  length,
  parked,
  paused,
  playing,
  position,
  rate,
  spoken,
  videoTransport,
} from "../store";
import { nowLines } from "./MediaSession";

/** The number of Heya's own Discord application, once there is one. */
export const builtInApp = "";

export const discordKinds = ["music", "video", "spoken", "radio"] as const;
export type DiscordKind = (typeof discordKinds)[number];
export interface DiscordSettings {
  /** The account that turned it on. Another one on this device decides anew. */
  account: string;
  /** Turned on, but nothing shows for now. */
  hidden: boolean;
  app: string;
  off: DiscordKind[];
}
const unset: DiscordSettings = { account: "", hidden: false, app: "", off: [] };
export const discord = signal<DiscordSettings>(unset);

const account = () => fixtures() ? "fixtures" : signedIn() ? username() : "";
export const discordOn = computed(() =>
  Discord.available() && !!account() && discord().account === account() && maySharePlaying()
);
export const isAppId = (text: string) => /^\d{17,20}$/.test(text);
export const discordApp = () => builtInApp || discord().app;

export const setDiscord = (change: Partial<DiscordSettings>) =>
  discord.set({ ...untracked(discord), ...change });
export const turnDiscord = (on: boolean) =>
  setDiscord({ account: on ? untracked(account) : "", hidden: false });

/** Reads saved settings; anything unexpected leaves it off. */
export function readDiscord(saved: unknown): DiscordSettings {
  const s = (saved ?? {}) as Partial<DiscordSettings>;
  if (typeof s.account !== "string") return unset;
  return {
    account: s.account,
    // A private mode that got lost would show what someone wanted to hide.
    hidden: s.hidden !== false,
    app: typeof s.app === "string" && isAppId(s.app) ? s.app : "",
    off: Array.isArray(s.off) ? discordKinds.filter((kind) => s.off!.includes(kind)) : [],
  };
}

export const kindOf = (item: Playable): DiscordKind =>
  item.video || item.serverVideo
    ? "video"
    : spoken(item)
    ? "spoken"
    : item.station || item.live
    ? "radio"
    : "music";

/** The two lines and the kind, as Discord shows them. */
export function discordLines(item: Playable): Omit<DiscordActivity, "start" | "end"> {
  const { title, artist, album } = nowLines(item);
  const kind = kindOf(item);
  if (kind === "video") {
    // A series stands first, its episode below.
    return artist
      ? { kind: "watching", details: artist, state: [album, title].filter(Boolean).join(" · ") }
      : { kind: "watching", details: title };
  }
  const second = kind === "radio" || kind === "spoken" ? [artist] : [artist, album];
  return {
    kind: "listening",
    details: title,
    state: [...new Set(second)].filter((part) => part && part !== title).join(" · ") || undefined,
  };
}

/** Keeps Discord up to date while the app runs. */
export function DiscordPresence() {
  if (!Discord.available()) return null;
  const shown = computed(() => {
    const item = playing();
    const { hidden, off } = discord();
    if (!discordOn() || fixtures() || hidden || !item || paused() || parked() === item) return;
    const app = discordApp();
    if (!app || off.includes(kindOf(item))) return;
    const duration = item.live ? 0 : length();
    const video = item.video || item.serverVideo;
    const speed = (video ? videoTransport()?.rate() : spoken(item) ? rate() : audioRate()) ?? 1;
    return { app, lines: discordLines(item), duration, speed: speed > 0 ? speed : 1 };
  });
  let sent = "";
  let sentApp = "";
  let began = 0;
  effect(() => {
    const now = shown();
    if (!now) {
      if (sent) Discord.show(sentApp, null);
      sent = "";
      return;
    }
    const { app, lines, duration, speed } = now;
    const timed = Number.isFinite(duration) && duration > 0;
    const start = Date.now() / 1000 - (timed ? position() / speed : 0);
    const key = JSON.stringify([app, lines, duration, speed]);
    // The place moves on by itself in Discord. Only a jump has to be told.
    if (key === sent && (!timed || Math.abs(start - began) < 3)) return;
    sent = key;
    sentApp = app;
    began = start;
    Discord.show(app, { ...lines, start, end: timed ? start + duration / speed : undefined });
  });
  cleanup(() => {
    if (sent) Discord.show(sentApp, null);
  });
  return null;
}

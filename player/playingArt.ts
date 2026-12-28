// The playback surfaces share one clock. A page's own artwork and the AI controls keep their tones.
import {
  type AnimatedValue,
  batch,
  cleanup,
  computed,
  createAnimatedValue,
  effect,
  lifecycle,
  platform,
  signal,
  untracked,
} from "nsh";
import { currentWindow, isAvailable } from "nsh/desktop";
import { type AudioChange, Power } from "heya-native";
import { sessionVersion } from "../api/client";
import { activeAudio } from "../api/music";
import { watchPalettes } from "../api/palettes";
import type { Playable } from "../library";
import type { Art } from "../model";
import { paused, playing, queue, queueIndex, repeat, trackId } from "../store";
import { type ButtonTone, buttonTone, light, reduceMotion, vividOf } from "../theme";
import { ease, toneRamp } from "./coverFade";

const NORMAL = 900;
const saving = () => platform.os !== "web" && Power.saving?.();
const picture = (track?: Playable) => track?.image || track?.album?.cover;
const paletteArt = (track: Playable) =>
  picture(track) ?? track.artist?.portrait ?? track.artist?.backdrop;

/** The audio order can override the next slot, for example after a shuffle or a radio refill. */
export function neighbors(
  items: Playable[],
  at: number,
  next: string | null | undefined,
  previous: string | null | undefined,
  wrap: boolean,
) {
  const local = (i: number) => items[wrap ? (i + items.length) % items.length : i];
  const find = (id: string | null | undefined, fallback: number) => {
    const near = local(fallback);
    if (!id || (near && trackId(near) === id)) return fallback;
    const i = items.findIndex((item) => trackId(item) === id);
    return i < 0 ? fallback : i;
  };
  if (!items[at]) return [];
  const first = find(next, at + 1);
  return [at, first, first + 1, first + 2, find(previous, at - 1)].map(local).filter((item) =>
    item && !item.video
  );
}

export const nearby = computed(() => {
  const audio = activeAudio();
  const here = playing();
  if (!here || here.video) return [];
  const order = audio?.item.id === here.serverAudio?.id ? audio : undefined;
  return neighbors(queue(), queueIndex(), order?.next_id, order?.previous_id, repeat() === "all");
});

export const nearbyPictures = computed(
  () => [...new Set(nearby().map(picture).filter((art): art is Art => !!art))],
);

type Layer = { key: number; slot: number; art: Art; opacity: AnimatedValue };
export const coverLayers = signal<Layer[]>([]);
// Stable slots keep the old image mounted as its neighbor arrives and leaves.
export const slots = [0, 1, 2, 3].map((i) =>
  computed(() => coverLayers().find((layer) => layer.slot === i))
);
const color = signal<ButtonTone>();
export const playingTone = computed(() => color() ?? buttonTone());
export const playingColors = computed(() => color()?.flow);

export function mixDuration(change: AudioChange | null | undefined, key: string) {
  return change?.way === "dj" && change.next === key && change.overlapMs && change.overlapMs > 0
    ? Math.min(change.overlapMs, 4000)
    : NORMAL;
}

// The native onTrack event marks the first audible frame of an overlap.
let mix: { item: Playable; duration: number } | undefined;
export function beginMix(item: Playable, key: string, change?: AudioChange | null) {
  mix = { item, duration: mixDuration(change, key) };
}

type Prepared = { vivid: string[]; tone: ButtonTone; paper: boolean };
const same = (a: ButtonTone | undefined, b: ButtonTone | undefined) =>
  a === b || (!!a && !!b && a.accent === b.accent && a.flow.join() === b.flow.join());

/** Mounted once in the window, across changes of page, popover and player. */
export function followPlayingArt() {
  const win = isAvailable ? currentWindow() : null;
  const stopped = computed(() => {
    const state = win?.state();
    return paused() || reduceMotion() || lifecycle() === "background" || !!state?.minimized ||
      state?.visible === false;
  });
  const ready = signal({ version: -1, tones: new Map<Art, Prepared>() });
  let epoch = -1;
  let serial = 0;
  let frame: number | undefined;
  let previous: Art | undefined;
  let last: Prepared | undefined;
  let current: Playable | undefined;
  let target: ButtonTone | undefined;
  let active: Layer | undefined;
  let until = 0;

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    if (active) void active.opacity.stop();
    active = undefined;
  }
  function finish() {
    active = undefined;
    stop();
    const layers = untracked(coverLayers);
    if (layers.length) {
      layers.at(-1)!.opacity.set(1);
      if (layers.length > 1) coverLayers.set(layers.slice(-1));
    }
    color.set(target);
  }
  function move(item: Playable, prepared: Prepared | undefined, instant: boolean, paper: boolean) {
    const art = picture(item);
    const changed = art !== previous;
    const switching = item !== current;
    if (prepared) last = prepared;
    else if (switching && last && frame !== undefined) {
      // A skip to a track with no color keeps the shade that's on screen right now.
      last = { ...last, tone: { ...(untracked(color) ?? last.tone), fading: false } };
    }
    if (last && last.paper !== paper) {
      last = { ...last, tone: buttonTone(last.vivid), paper };
      instant = true;
    }
    const to = last?.tone;
    if (!changed && same(target, to)) {
      if (instant && frame !== undefined) finish();
      if (switching) mix = undefined;
      current = item;
      return;
    }
    const start = performance.now();
    // A late palette joins the cover in flight, without stopping its native opacity.
    const fade = !instant && !!current && !saving();
    const joining = !changed && !!active && until > start && fade;
    const duration = joining
      ? until - start
      : switching && mix?.item === item
      ? mix.duration
      : NORMAL;
    if (switching) mix = undefined;
    if (joining && frame !== undefined) cancelAnimationFrame(frame);
    else stop();
    until = start + duration;
    const from = untracked(color);
    current = item;
    previous = art;
    target = to;
    if (changed) {
      if (!art) coverLayers.set([]);
      else {
        const old = untracked(coverLayers);
        const kept = old.length < slots.length ? old : [old[0], ...old.slice(-2)];
        const slot = slots.findIndex((_, i) => !kept.some((layer) => layer.slot === i));
        const layer = { key: ++serial, slot, art, opacity: createAnimatedValue(1) };
        if (fade && old.length) {
          // A fast skip freezes the visible blend underneath the newest cover.
          active = layer;
          layer.opacity.set(0);
          coverLayers.set([...kept, layer]);
          void layer.opacity.timing(1, { duration, easing: [1 / 3, 0, 2 / 3, 1] });
        } else coverLayers.set([layer]);
      }
    }
    const sample = fade && from && to && !same(from, to) ? toneRamp(from, to, paper) : undefined;
    if (!sample && !active) return finish();
    if (!sample) color.set(to);
    let powerCheck = start + 250;
    function tick() {
      const now = performance.now();
      if (now >= until) return finish();
      if (now >= powerCheck) {
        if (saving()) return finish();
        powerCheck = now + 250;
      }
      const progress = ease((now - start) / duration);
      if (sample) {
        const next = sample(progress);
        if (!same(untracked(color), next)) color.set(next);
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }
  function clear() {
    stop();
    current = undefined;
    previous = undefined;
    last = undefined;
    target = undefined;
    mix = undefined;
    color.set(undefined);
    coverLayers.set([]);
  }
  cleanup(clear);

  effect(() => {
    const version = sessionVersion();
    const paper = light();
    const paths = [...new Set(nearby().map(paletteArt).filter((art): art is Art => !!art))];
    if (!paths.length) return;
    return watchPalettes(paths, (found) => {
      if (version !== untracked(sessionVersion)) return;
      const cache = untracked(ready);
      const next = new Map<Art, Prepared>();
      paths.forEach((art, i) => {
        const vivid = vividOf(found[i] ?? []);
        if (!vivid.length) return;
        const old = cache.version === version && cache.tones.get(art);
        next.set(
          art,
          old && old.paper === paper && old.vivid.join() === vivid.join()
            ? old
            : { vivid, tone: buttonTone(vivid), paper },
        );
      });
      ready.set({ version, tones: next });
    });
  });
  let turn = 0;
  effect(() => {
    const version = sessionVersion();
    const item = playing();
    const paper = light();
    const instant = stopped();
    const key = item && paletteArt(item);
    const prepared = key && ready().version === version ? ready().tones.get(key) : undefined;
    const ticket = ++turn;
    queueMicrotask(() => {
      if (ticket !== turn) return;
      batch(() => {
        if (epoch !== version) {
          clear();
          epoch = version;
        }
        if (!item || item.video) {
          // A queue can briefly have no current row while its order changes.
          if (frame !== undefined) finish();
          return;
        }
        move(item, prepared, instant, paper);
      });
    });
    return () => {
      turn++;
    };
  });
}

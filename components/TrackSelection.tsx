import {
  cleanup,
  computed,
  effect,
  type JSX,
  platform,
  type PressEvent,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { plural, t } from "../i18n";
import type { BrowseQuery } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import type { Playable } from "../library";
import { queueSourceForPage, start, trackId } from "../store";
import { ink, radius, row, type } from "../theme";
import { addNext, addSongs, addToQueue, loveSongs, PlaylistPicker } from "./Cards";
import { Button } from "./Controls";
import { collectTracks, readTracks } from "./MusicTracks";
import { notify } from "./Toast";

const primary = (event: PressEvent) =>
  platform.os === "macos" || platform.os === "ios"
    ? event.modifiers.platform
    : event.modifiers.control || (platform.os === "web" && event.modifiers.platform);

/** A range over more songs than this is most likely a slip, and slow to read. */
const longest = 1000;
/** All songs of a list, for a playlist or the queue. A whole library is too much for both. */
const most = 10000;

export type TrackSelection = ReturnType<typeof useTrackSelection>;

export function useTrackSelection(
  rows: () => readonly Playable[],
  server?: {
    query: () => BrowseQuery;
    complete: () => boolean;
    revision?: () => string;
    /** How many songs the list has, where the server says so. */
    total?: () => number | undefined;
    /** For a list that loads only what it shows: where a loaded song stands in it. */
    place?: (id: string) => number | undefined;
    /** The loaded songs of a range, or undefined where one of them is not loaded. */
    loaded?: (start: number, end: number) => readonly Playable[] | undefined;
  },
) {
  // A long list lets go of rows far from view. Selected ones stay here.
  const held = new Map<string, Playable>();
  /** Where the held songs stand in a list with places, so that they play in its order. */
  const places = new Map<string, number>();
  const mode = signal(false);
  const ids = signal<ReadonlySet<string>>(new Set());
  const all = signal<readonly Playable[] | undefined>();
  const pending = signal(false);
  const selected = computed(() => {
    const shown = ids();
    if (!shown.size) return [];
    const found = (all() ?? rows()).filter((item) => shown.has(item.id));
    if (found.length === shown.size) return found;
    const have = new Set(found.map((item) => item.id));
    const list = [
      ...found,
      ...[...held.values()].filter((x) => shown.has(x.id) && !have.has(x.id)),
    ];
    const at = (item: Playable) => places.get(item.id) ?? Infinity;
    return places.size ? list.sort((a, b) => at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0) : list;
  });
  let anchor: string | undefined;
  /** Where the anchor stands, as the list may let go of its row. */
  let anchorAt: number | undefined;
  function hold(id: string | undefined) {
    anchor = id;
    anchorAt = id === undefined ? undefined : server?.place?.(id);
  }
  let turn = 0;
  function cancelRead() {
    turn++;
    pending.set(false);
  }
  function clear() {
    cancelRead();
    ids.set(new Set());
    all.set(undefined);
    held.clear();
    places.clear();
    mode.set(false);
    hold(undefined);
  }
  const scope = computed(() =>
    JSON.stringify([sessionVersion(), server?.query(), server?.revision?.()])
  );
  effect(() => {
    scope();
    untracked(clear);
  });
  cleanup(() => turn++);

  function extendTo(range: readonly Playable[], add: boolean, start?: number) {
    range.forEach((item, n) => {
      held.set(item.id, item);
      if (start !== undefined) places.set(item.id, start + n);
    });
    ids.set(new Set([...(add ? untracked(ids) : []), ...range.map((item) => item.id)]));
  }
  /** Selects the songs of a range, and reads those that the list has not loaded. */
  async function stretch(start: number, end: number, add: boolean) {
    if (end - start > longest) {
      notify(
        plural(
          end - start,
          "That is {n} songs. Select up to {longest} at a time.",
          "That is {n} songs. Select up to {longest} at a time.",
          { longest: longest.toLocaleString() },
        ),
      );
      return;
    }
    const here = server!.loaded?.(start, end);
    if (here) return extendTo(here, add, start);
    const request = ++turn;
    const key = untracked(scope);
    const active = () => turn === request && untracked(scope) === key;
    pending.set(true);
    try {
      const range = await readTracks(untracked(server!.query), start, end);
      if (active()) extendTo(range, add, start);
    } catch (error) {
      if (active()) {
        notify(t("Could not select these songs. {error}", { error: describe(error) }), {
          tone: "poor",
        });
      }
    } finally {
      if (active()) pending.set(false);
    }
  }

  function press(id: string, event?: PressEvent) {
    const extend = event?.modifiers.shift;
    const toggle = !!event && primary(event);
    if (!extend && !toggle && !mode()) {
      clear();
      hold(id);
      return false;
    }
    cancelRead();
    const end = server?.place?.(id);
    if (extend && end !== undefined && anchorAt !== undefined) {
      void stretch(Math.min(anchorAt, end), Math.max(anchorAt, end) + 1, toggle);
    } else if (extend) {
      const items = rows();
      const from = items.findIndex((item) => item.id === anchor);
      const to = items.findIndex((item) => item.id === id);
      const start = from < 0 ? to : from;
      extendTo(items.slice(Math.min(start, to), Math.max(start, to) + 1), toggle);
      if (from < 0) hold(id);
    } else {
      const changed = new Set(ids());
      if (changed.has(id)) changed.delete(id);
      else {
        changed.add(id);
        const item = rows().find((item) => item.id === id);
        if (item) held.set(id, item);
        if (item && end !== undefined) places.set(id, end);
      }
      ids.set(changed);
      hold(id);
    }
    return true;
  }

  function applyAll(items: readonly Playable[]) {
    ids.set(new Set(items.map((item) => item.id)));
    if (anchor === undefined) hold(items[0]?.id);
  }
  async function selectAll() {
    if (pending()) return;
    if (!server || server.complete()) {
      all.set(undefined);
      applyAll(rows());
      return;
    }
    const total = server.total?.() ?? 0;
    if (total > most) {
      notify(
        plural(
          total,
          "This list has {n} songs. Heya selects all of up to {most}.",
          "This list has {n} songs. Heya selects all of up to {most}.",
          { most: most.toLocaleString() },
        ),
      );
      return;
    }
    const request = ++turn;
    const key = scope();
    const active = () => turn === request && scope() === key;
    pending.set(true);
    try {
      const items = await collectTracks(server.query(), active);
      if (!active()) return;
      all.set(items);
      applyAll(items);
    } catch (error) {
      if (active()) {
        notify(t("Could not select all songs. {error}", { error: describe(error) }), {
          tone: "poor",
        });
      }
    } finally {
      if (active()) pending.set(false);
    }
  }

  return {
    mode,
    toggleMode: () => mode() ? clear() : mode.set(true),
    clear,
    pending,
    selected,
    has: (id: string) => ids().has(id),
    press,
    selectAll,
  };
}

export function TrackSelectionBar(
  p: {
    selection: TrackSelection;
    inset?: number;
    empty?: boolean;
    /** Controls of the list at the end of the row. */
    extra?: JSX.Element;
  },
) {
  const selection = p.selection;
  const total = computed(() => selection.selected().length);
  const hasSelection = computed(() => total() > 0);
  const shown = computed(() => !p.empty || hasSelection() || selection.mode());
  const selectedIds = () => selection.selected().map(trackId);
  // Selected tracks form their own queue. Browse continuations belong to the full list.
  const selectedQueue = () => selection.selected().map((item) => ({ ...item }));
  return (
    <>
      {shown()
        ? (
          <View
            onKeyDown={(event) => {
              if (event.key === "Escape") selection.clear();
            }}
            style={[row, {
              gap: 8,
              flexWrap: "wrap",
              paddingHorizontal: p.inset,
              paddingVertical: 6,
            }]}
          >
            {hasSelection()
              ? (
                <View
                  testID="track-selection"
                  style={[row, {
                    flex: 1,
                    flexWrap: "wrap",
                    gap: 6,
                    padding: 8,
                    borderRadius: radius.button,
                    backgroundColor: ink.raised,
                  }]}
                >
                  <Text role="status" style={[type.label, { paddingHorizontal: 6 }]}>
                    {plural(total(), "{n} selected", "{n} selected")}
                  </Text>
                  <Button
                    id="selection-play"
                    small
                    primary
                    icon="play"
                    label={t("Play")}
                    press={() =>
                      start(selectedQueue(), 0, true, {
                        source: queueSourceForPage("Selected songs"),
                      })}
                  />
                  <Button
                    small
                    quiet
                    icon="playNext"
                    label={t("Play next")}
                    press={() => addNext(selectedQueue())}
                  />
                  <Button
                    small
                    quiet
                    icon="queue"
                    label={t("Add to queue")}
                    press={() => addToQueue(selectedQueue())}
                  />
                  <PlaylistPicker add={(list) => void addSongs(list, selectedIds())} />
                  <Button
                    id="selection-love"
                    small
                    quiet
                    icon="heart"
                    label={t("Love")}
                    press={() => void loveSongs(selectedIds(), true)}
                  />
                  <Button
                    id="selection-clear"
                    small
                    quiet
                    icon="close"
                    label={t("Clear")}
                    press={selection.clear}
                  />
                </View>
              )
              : (
                <Button
                  id="select-tracks"
                  small
                  quiet
                  icon={selection.mode() ? "close" : undefined}
                  label={selection.mode() ? t("Cancel selection") : t("Select songs")}
                  press={selection.toggleMode}
                />
              )}
            {selection.pending()
              ? <Text role="status" style={type.meta}>{t("Selecting songs…")}</Text>
              : null}
            {p.extra && !hasSelection()
              ? (
                <>
                  <View style={{ flex: 1 }} />
                  {p.extra}
                </>
              )
              : null}
          </View>
        )
        : null}
    </>
  );
}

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
import type { BrowseQuery } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import type { Playable } from "../library";
import { queueSourceForPage, start, trackId } from "../store";
import { ink, radius, row, type } from "../theme";
import { addNext, addSongs, addToQueue, loveSongs, PlaylistPicker } from "./Cards";
import { Button } from "./Controls";
import { collectTracks } from "./MusicTracks";
import { notify } from "./Toast";

const primary = (event: PressEvent) =>
  platform.os === "macos" || platform.os === "ios"
    ? event.modifiers.platform
    : event.modifiers.control || (platform.os === "web" && event.modifiers.platform);

export type TrackSelection = ReturnType<typeof useTrackSelection>;

export function useTrackSelection(
  rows: () => readonly Playable[],
  server?: {
    query: () => BrowseQuery;
    complete: () => boolean;
    revision?: () => string;
    /** The rows from one song to another, or undefined where some of them are not loaded.
     * For a list that loads only what it shows. */
    between?: (from: string, to: string) => readonly Playable[] | undefined;
  },
) {
  // A long list lets go of rows far from view. Selected ones stay here.
  const held = new Map<string, Playable>();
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
    return [...found, ...[...held.values()].filter(({ id }) => shown.has(id) && !have.has(id))];
  });
  let anchor: string | undefined;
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
    mode.set(false);
    anchor = undefined;
  }
  const scope = computed(() =>
    JSON.stringify([sessionVersion(), server?.query(), server?.revision?.()])
  );
  effect(() => {
    scope();
    untracked(clear);
  });
  cleanup(() => turn++);

  function press(id: string, event?: PressEvent) {
    const extend = event?.modifiers.shift;
    const toggle = !!event && primary(event);
    if (!extend && !toggle && !mode()) {
      clear();
      anchor = id;
      return false;
    }
    cancelRead();
    if (extend) {
      const items = rows();
      const from = items.findIndex((item) => item.id === anchor);
      const to = items.findIndex((item) => item.id === id);
      const start = from < 0 ? to : from;
      const range = server?.between && anchor
        ? server.between(anchor, id)
        : items.slice(Math.min(start, to), Math.max(start, to) + 1);
      if (!range) {
        notify("Some songs in between are not loaded yet. Select fewer songs at a time.");
        return true;
      }
      for (const item of range) held.set(item.id, item);
      ids.set(new Set([...(toggle ? ids() : []), ...range.map((item) => item.id)]));
      if (from < 0) anchor = id;
    } else {
      const changed = new Set(ids());
      if (changed.has(id)) changed.delete(id);
      else {
        changed.add(id);
        const item = rows().find((item) => item.id === id);
        if (item) held.set(id, item);
      }
      ids.set(changed);
      anchor = id;
    }
    return true;
  }

  function applyAll(items: readonly Playable[]) {
    ids.set(new Set(items.map((item) => item.id)));
    anchor ??= items[0]?.id;
  }
  async function selectAll() {
    if (pending()) return;
    if (!server || server.complete()) {
      all.set(undefined);
      applyAll(rows());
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
      if (active()) notify("Could not select all tracks. " + describe(error), { tone: "poor" });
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
                    {total() + " selected"}
                  </Text>
                  <Button
                    id="selection-play"
                    small
                    primary
                    icon="play"
                    label="Play"
                    press={() =>
                      start(selectedQueue(), 0, true, {
                        source: queueSourceForPage("Selected tracks"),
                      })}
                  />
                  <Button
                    small
                    quiet
                    icon="playNext"
                    label="Play next"
                    press={() => addNext(selectedQueue())}
                  />
                  <Button
                    small
                    quiet
                    icon="queue"
                    label="Add to queue"
                    press={() => addToQueue(selectedQueue())}
                  />
                  <PlaylistPicker add={(list) => void addSongs(list, selectedIds())} />
                  <Button
                    id="selection-love"
                    small
                    quiet
                    icon="heart"
                    label="Love"
                    press={() => void loveSongs(selectedIds(), true)}
                  />
                  <Button
                    id="selection-clear"
                    small
                    quiet
                    icon="close"
                    label="Clear"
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
                  label={selection.mode() ? "Cancel selection" : "Select tracks"}
                  press={selection.toggleMode}
                />
              )}
            {selection.pending()
              ? <Text role="status" style={type.meta}>Selecting all tracks…</Text>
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

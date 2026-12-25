// The play queue: played songs above, the current one, then what follows.
// The queue belongs to the account, so its radio and guest DJ do too.
import { computed, effect, type JSX, List, type ListRef, signal, Text, untracked, View } from "nsh";
import { describe, sessionVersion } from "../api/client";
import { activeAudio } from "../api/music";
import { chooseDj } from "../api/players";
import { musicExtension, type MusicSource, type QueueEntry } from "../api/profile";
import { Action, Actions, tell } from "../components/Cards";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { notify } from "../components/Toast";
import { type Playable, time } from "../library";
import {
  clearUpcoming,
  createPlaylist,
  length,
  moveInQueue,
  newPlaylistName,
  openPlaylist,
  paused,
  playNext,
  queue,
  queueIndex,
  queueOpen,
  queueSection,
  removeFromQueue,
  repeat,
  restoreToQueue,
  serverQueue,
  shuffled,
  start,
  toggleShuffle,
  trackId,
} from "../store";
import { center, compact, ink, radius, reduceMotion, row, type } from "../theme";
import { DragLabel } from "../components/Tracks";
import { DropLine, Love, PlayingFrom, PlaylistName, Toggle } from "./Player";

const isSong = (p: Playable) => !!p.album || p.serverAudio?.kind === "track";
const queueCount = (n: number, noun: string) => n + " " + noun + (n === 1 ? "" : "s");

type Dj = NonNullable<QueueEntry["dj"]>;
const djs: { id: Dj; name: string; text: string }[] = [
  { id: "echo", name: "Echo", text: "Keeps following the closest musical match." },
  { id: "flow", name: "Flow", text: "Adds two songs for you, then hands back to your queue." },
  { id: "voyage", name: "Voyage", text: "Builds three steps to your next song, or toward calm." },
  { id: "encore", name: "Encore", text: "Adds one more by the artist between your songs." },
  { id: "spotlight", name: "Spotlight", text: "Takes over with the artist's closest songs." },
  { id: "timewarp", name: "Timewarp", text: "Stays within the era of the song." },
];

/** Radio and the guest DJ for the queue. Both add songs on the server, so every device sees them. */
function QueueMixing() {
  const choosing = signal(false);
  const busy = signal(false);
  const saved = () => serverQueue();
  // Only a queue that plays from the account's own can take songs.
  const shared = computed(() => {
    const q = saved();
    const audio = activeAudio();
    return !!q && audio?.item.kind === "track" && q.items[q.index] === audio.item.id &&
      audio.queueRevision != null;
  });
  const radio = () => saved()?.continuation;
  const canExtend = () => !!saved()?.can_extend_music || !!radio();
  const dj = () => djs.find((d) => d.id === saved()?.dj);
  async function change(run: () => Promise<unknown>, done?: (before: number) => void) {
    if (busy() || queueSection.busy()) return;
    const version = sessionVersion();
    const before = saved()?.items.length ?? 0;
    busy.set(true);
    try {
      await run();
      if (version === sessionVersion()) done?.(before);
    } catch (e) {
      if (version === sessionVersion()) notify("Could not change the queue. " + describe(e));
    } finally {
      busy.set(false);
    }
  }
  const extend = (source: MusicSource) => {
    const q = saved();
    if (!q) return;
    void change(
      () => queueSection.run(musicExtension(source, q.items[q.index], queueSection.revision())),
      (before) => {
        if (source !== "stop" && (saved()?.items.length ?? 0) <= before) {
          notify("No more matching songs right now.");
        }
      },
    );
  };
  const pick = (id: Dj | null) => {
    choosing.set(false);
    void change(async () => {
      await chooseDj(id);
      await queueSection.load();
    });
  };
  const status = () => {
    const parts = [];
    if (radio()) {
      parts.push(
        !radio()!.available
          ? "Radio found no more songs."
          : radio()!.source === "similar"
          ? "Radio is on. It adds similar songs after your queue."
          : "Radio is on. It adds songs from your taste after your queue.",
      );
    }
    if (dj()) parts.push(dj()!.name + " is on. " + dj()!.text);
    return parts.join(" ");
  };
  const pill = (
    p: { id: string; label: string; on?: boolean; icon?: SymbolName; press: () => void },
  ) => (
    <Tap
      id={p.id}
      label={p.label}
      selected={p.on}
      disabled={busy()}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[row, center, {
        gap: 6,
        minHeight: 30,
        paddingHorizontal: 11,
        borderRadius: radius.round,
        borderWidth: 1,
        borderColor: p.on ? ink.accent : ink.rule,
      }]}
    >
      {p.icon ? <Icon name={p.icon} size={13} color={p.on ? ink.accent : ink.secondary} /> : null}
      <Text style={[type.label, { fontSize: 12, color: p.on ? ink.accent : ink.text }]}>
        {p.label}
      </Text>
    </Tap>
  );
  return (
    <>
      {shared()
        ? (
          <View
            testID="queue-mixing"
            style={{
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 8,
              borderBottomWidth: 1,
              borderColor: ink.rule,
            }}
          >
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              {canExtend()
                ? (
                  <>
                    <Text style={[type.meta, { marginRight: 4 }]}>Radio</Text>
                    {radio()
                      ? pill({
                        id: "radio-stop",
                        label: "Turn off",
                        on: true,
                        press: () => extend("stop"),
                      })
                      : (
                        <>
                          {pill({
                            id: "radio-similar",
                            label: "Similar",
                            press: () => extend("similar"),
                          })}
                          {pill({
                            id: "radio-history",
                            label: "Your taste",
                            press: () => extend("history"),
                          })}
                        </>
                      )}
                  </>
                )
                : null}
              <View style={{ flex: 1 }} />
              {pill({
                id: "guest-dj",
                label: dj() ? "DJ " + dj()!.name : "Guest DJ",
                icon: "headphones",
                on: !!dj(),
                press: () => choosing.update((v) => !v),
              })}
            </View>
            {choosing()
              ? (
                <View testID="guest-djs" style={{ gap: 2 }}>
                  <Each of={djs}>
                    {(d) => (
                      <Tap
                        id={"dj-" + d().id}
                        label={d().name + ". " + d().text}
                        selected={saved()?.dj === d().id}
                        press={() => pick(saved()?.dj === d().id ? null : d().id)}
                        hover={{ backgroundColor: ink.raised }}
                        style={[row, {
                          gap: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: radius.button,
                          backgroundColor: saved()?.dj === d().id ? ink.selected : ink.clear,
                        }]}
                      >
                        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                          <Text
                            style={[type.label, {
                              color: saved()?.dj === d().id ? ink.accent : ink.text,
                            }]}
                          >
                            {d().name}
                          </Text>
                          <Text style={type.meta}>{d().text}</Text>
                        </View>
                        {saved()?.dj === d().id
                          ? <Icon name="check" size={15} color={ink.accent} />
                          : null}
                      </Tap>
                    )}
                  </Each>
                  {dj()
                    ? (
                      <Button
                        small
                        quiet
                        id="dj-off"
                        label="Turn DJ off"
                        press={() => pick(null)}
                      />
                    )
                    : null}
                </View>
              )
              : null}
            {status() && !choosing()
              ? <Text accessibilityLiveRegion="polite" style={type.meta}>{status()}</Text>
              : null}
          </View>
        )
        : null}
    </>
  );
}

function RowButton(p: { id: string; label: string; icon: SymbolName; press: () => void }) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      press={p.press}
      tip
      style={[center, { width: 26, height: 36, borderRadius: radius.button }]}
    >
      <Icon name={p.icon} size={14} color={ink.muted} />
    </Tap>
  );
}

/** Cover, title and artist: the same line for played, current and upcoming items. */
function QueueLine(
  p: { item: Playable; press: () => void; current?: boolean; played?: boolean; dj?: boolean },
) {
  return (
    <Tap
      id={(p.played ? "played-" : p.current ? "current-" : "track-") + p.item.id}
      label={(p.current ? "Now playing " : "Play ") + p.item.title}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[row, {
        flex: 1,
        minWidth: 0,
        minHeight: 54,
        gap: 10,
        paddingRight: 4,
        borderRadius: radius.button,
      }]}
    >
      <View style={{ width: 40, height: 40, opacity: p.played ? 0.5 : 1 }}>
        <ArtView src={p.item.image} radius={radius.art} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text
          style={[type.label, {
            numberOfLines: 1,
            color: p.current ? ink.accent : p.played ? ink.secondary : ink.text,
          }]}
        >
          {p.item.title}
        </Text>
        <View style={[row, { gap: 6, minWidth: 0 }]}>
          {p.dj
            ? (
              <Text
                style={[type.mono, {
                  fontSize: 9,
                  color: ink.accent,
                  paddingHorizontal: 4,
                  borderWidth: 1,
                  borderColor: ink.accent,
                  borderRadius: 3,
                }]}
              >
                DJ
              </Text>
            )
            : null}
          <Text style={[type.meta, { flexShrink: 1, numberOfLines: 1 }]}>
            {p.item.artist?.title || p.item.subtitle}
          </Text>
        </View>
      </View>
      <Text style={[type.time, { color: ink.muted }]}>
        {time(p.current ? length() : p.item.duration)}
      </Text>
    </Tap>
  );
}

type Row = { key: string; kind: "played-head" | "now-head" | "next-head" | "tail" } | {
  key: string;
  kind: "played" | "now" | "next";
  item: Playable;
  slot: number;
};

// An upcoming item moves by drag or its row menu.
export function QueuePanel(p: { dialog?: boolean; docked?: boolean }) {
  const upcoming = computed(() => queue().slice(queueIndex() + 1));
  const at = (index: number) => queueIndex() + 1 + index;
  const songs = () => queue().slice(queueIndex()).filter(isSong);
  const byDj = computed(() => new Set(serverQueue()?.dj_songs));
  const naming = signal(false);
  const dropIndex = signal(-1);
  const dropBelow = signal(false);
  const rows = computed(() => {
    const items = queue();
    const now = queueIndex();
    const line = (kind: "played" | "now" | "next") => (item: Playable, i: number): Row => {
      const slot = kind === "played" ? i : kind === "now" ? now : now + 1 + i;
      return { key: kind + "-" + item.id + "-" + slot, kind, item, slot };
    };
    const list: Row[] = [];
    if (now > 0) {
      list.push(
        { key: "played-head", kind: "played-head" },
        ...items.slice(0, now).map(line("played")),
      );
    }
    list.push(
      { key: "now-head", kind: "now-head" },
      ...items.slice(now, now + 1).map(line("now")),
      { key: "next-head", kind: "next-head" },
      ...items.slice(now + 1).map(line("next")),
      { key: "tail", kind: "tail" },
    );
    return list;
  });
  const nowRow = () => (queueIndex() > 0 ? queueIndex() + 1 : 0);
  let list: ListRef | undefined;
  let shown = untracked(() => queue()[queueIndex()]?.id);
  // The current song stays at the top as the queue moves on.
  effect(() => {
    const id = queue()[queueIndex()]?.id;
    const index = nowRow();
    if (id === shown) return;
    shown = id;
    queueMicrotask(() =>
      list?.scrollToIndex({ index, viewPosition: 0, animated: !reduceMotion() })
    );
  });
  const dragged = (value: unknown) => {
    if (
      typeof value !== "object" || !value || !("queued" in value) ||
      !("slot" in value) || typeof value.slot !== "number"
    ) return -1;
    const index = value.slot - at(0);
    return index >= 0 && upcoming()[index]?.id === value.queued ? index : -1;
  };
  // Each edit shows at once and is announced once the server applied it.
  // Undo puts removed items back before the item that followed them.
  const undo = (items: Playable[], before: Playable | null) => () =>
    void restoreToQueue(items, before).then((f) => tell(f));
  const remove = (index: number) => {
    const item = upcoming()[index];
    const before = upcoming()[index + 1] ?? null;
    if (!item) return;
    void removeFromQueue(at(index)).then((failed) =>
      tell(
        failed,
        "",
        () =>
          notify("Removed " + item.title + " from the queue", {
            action: { label: "Undo", run: undo([item], before) },
          }),
      )
    );
  };
  const next = (index: number) => {
    void playNext(at(index)).then((failed) =>
      tell(failed, "", () => notify("Queued to play next"))
    );
  };
  const move = (index: number, by: number) => {
    const item = upcoming()[index];
    void moveInQueue(at(index), at(index + by)).then((failed) =>
      tell(failed, "", () => notify("Moved " + item.title + (by < 0 ? " up" : " down")))
    );
  };
  const clear = () => {
    const removed = upcoming();
    if (!removed.length) return;
    void clearUpcoming().then((failed) =>
      tell(
        failed,
        "",
        () =>
          notify("Removed " + queueCount(removed.length, "item") + " from Up next", {
            action: { label: "Undo", run: undo(removed, null) },
          }),
      )
    );
  };
  const save = async (name: string) => {
    const list = songs();
    const made = await createPlaylist(name, list.map(trackId));
    if (made.failure) return made.failure;
    notify("Saved " + queueCount(list.length, "song") + " to " + made.name, {
      tone: "good",
      action: {
        label: "Open",
        run: () => {
          if (compact()) queueOpen.set(false);
          openPlaylist(made.id!);
        },
      },
    });
    return null;
  };
  const saveButton = () =>
    songs().length
      ? (
        <Circle
          id="save-queue"
          label="Save queue as playlist"
          icon="plus"
          size={17}
          press={() => naming.set(true)}
        />
      )
      : null;
  const tail = () =>
    repeat() === "one"
      ? "This song repeats."
      : serverQueue()?.has_more_songs || serverQueue()?.continuation?.available || serverQueue()?.dj
      ? "More songs load as the queue moves on."
      : repeat() === "all"
      ? "The queue repeats."
      : "";
  const heading = (label: JSX.Element, end?: JSX.Element, top = 10) => (
    <View
      style={[row, {
        justifyContent: "space-between",
        gap: 8,
        minHeight: 34,
        paddingLeft: 10,
        paddingRight: 4,
        marginTop: top,
      }]}
    >
      {label}
      {end ?? null}
    </View>
  );
  const upNext = (item: () => Playable, slot: () => number) => {
    const index = () => slot() - at(0);
    return (
      <Actions
        trigger={
          <View
            testID={"queue-row-" + index()}
            canDrop={(value) => {
              const from = dragged(value);
              return from >= 0 && from !== index();
            }}
            onDragOver={(e) => {
              dropBelow.set(dragged(e.value) < index());
              dropIndex.set(index());
            }}
            onDragLeave={() => {
              if (dropIndex() === index()) dropIndex.set(-1);
            }}
            onDrop={(e) => {
              dropIndex.set(-1);
              const from = dragged(e.value);
              if (from >= 0) void moveInQueue(at(from), at(index())).then((f) => tell(f));
            }}
            style={row}
          >
            <View
              testID={"queue-drag-" + index()}
              dragValue={{ queued: item().id, slot: slot() }}
              dragPreview={<DragLabel text={item().title} />}
              style={[center, { width: 30, alignSelf: "stretch", cursor: "grab" }]}
            >
              <Text style={[type.time, { color: ink.muted }]}>{index() + 1}</Text>
            </View>
            <QueueLine
              item={item()}
              dj={byDj().has(trackId(item()))}
              press={() => start(queue(), slot(), true)}
            />
            {isSong(item()) ? <Love narrow item={item()} id={"queue-love-" + index()} /> : null}
            {index() > 0
              ? (
                <RowButton
                  id={"queue-next-" + index()}
                  label={"Play " + item().title + " next"}
                  icon="playNext"
                  press={() => next(index())}
                />
              )
              : null}
            <RowButton
              id={"queue-remove-" + index()}
              label={"Remove " + item().title + " from the queue"}
              icon="close"
              press={() => remove(index())}
            />
            {dropIndex() === index() ? <DropLine below={dropBelow()} /> : null}
          </View>
        }
      >
        {index() > 0
          ? <Action icon="playNext" label="Play next" run={() => next(index())} />
          : null}
        {index() > 0 ? <Action icon="sort" label="Move up" run={() => move(index(), -1)} /> : null}
        {index() < upcoming().length - 1
          ? <Action icon="sort" label="Move down" run={() => move(index(), 1)} />
          : null}
        <Action icon="close" label="Remove from queue" run={() => remove(index())} />
      </Actions>
    );
  };
  function content(entry: () => Row) {
    // A row reads its entry once more while the list removes it: keep the last one.
    let last = untracked(entry);
    // The list can reuse a row for another kind, as when the playing song becomes the next one.
    const kind = computed(() => (last = (entry() as Row | undefined) ?? last).kind);
    return <View>{drawn(kind(), entry)}</View>;
  }
  function drawn(kind: Row["kind"], entry: () => Row) {
    let last = (untracked(entry) as { item: Playable } | undefined)?.item as Playable;
    const item = () => last = (entry() as { item: Playable } | undefined)?.item ?? last;
    const slot = () => (entry() as { slot: number } | undefined)?.slot ?? -1;
    switch (kind) {
      case "played-head":
        return heading(<Text style={type.mono}>PLAYED · {queueIndex()}</Text>, undefined, 4);
      case "played":
        return (
          <View style={[row, { paddingLeft: 30 }]}>
            <QueueLine played item={item()} press={() => start(queue(), slot(), true)} />
          </View>
        );
      case "now-head":
        return heading(
          <Text style={[type.mono, { color: ink.accent }]}>NOW PLAYING</Text>,
          <View style={row}>
            <Text style={type.meta}>
              {queueCount(queue().length, queue().every(isSong) ? "song" : "item")}
            </Text>
            {saveButton()}
          </View>,
          4,
        );
      case "now":
        return (
          <View style={[row, { borderRadius: radius.button, backgroundColor: ink.selected }]}>
            <View style={[center, { width: 30 }]}>
              <Icon name={paused() ? "pause" : "play"} size={13} color={ink.accent} />
            </View>
            <QueueLine
              current
              item={item()}
              dj={byDj().has(trackId(item()))}
              press={() => paused.update((v) => !v)}
            />
            {isSong(item()) ? <Love narrow item={item()} id="queue-love-now" /> : null}
          </View>
        );
      case "next-head":
        return heading(
          <Text style={type.mono}>UP NEXT · {upcoming().length}</Text>,
          <View style={row}>
            {upcoming().length > 1 || shuffled()
              ? (
                <Toggle
                  id="shuffle-upcoming"
                  label={shuffled() ? "Turn off shuffle" : "Shuffle upcoming"}
                  icon="shuffle"
                  on={shuffled()}
                  press={toggleShuffle}
                />
              )
              : null}
            <Button
              small
              quiet
              id="clear-upcoming"
              label="Clear"
              disabled={!upcoming().length}
              press={clear}
            />
          </View>,
        );
      case "next":
        return upNext(item, slot);
      case "tail":
        return tail()
          ? <Text style={[type.meta, { padding: 14, textAlign: "center" }]}>{tail()}</Text>
          : null;
    }
  }
  return (
    <View
      style={p.dialog || p.docked ? { flex: 1, minHeight: 0 } : {
        width: 360,
        backgroundColor: ink.frame,
        paddingTop: 14,
      }}
    >
      {p.dialog || p.docked ? null : (
        <View style={[row, { gap: 2, paddingHorizontal: 16 }]}>
          <Text style={[type.section, { flex: 1 }]}>Queue</Text>
          <Circle
            id="close-queue"
            label="Close queue"
            icon="close"
            press={() => queueOpen.set(false)}
          />
        </View>
      )}
      {p.dialog ? null : (
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <PlayingFrom id="queue-source" />
        </View>
      )}
      <QueueMixing />
      <List
        ref={(node) => {
          list = node;
        }}
        each={rows()}
        testID="queue-list"
        style={{ flex: 1 }}
        estimatedItemSize={54}
        initialScrollIndex={untracked(nowRow)}
        keyExtractor={(entry) => entry.key}
        contentStyle={{ paddingHorizontal: 6, paddingBottom: 20 }}
      >
        {(entry) => content(entry)}
      </List>
      {naming()
        ? (
          <PlaylistName
            title="Save queue as playlist"
            action="Save playlist"
            initial={untracked(newPlaylistName)}
            close={() => naming.set(false)}
            save={save}
          />
        )
        : null}
    </View>
  );
}

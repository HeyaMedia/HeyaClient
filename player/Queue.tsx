// The play queue: played songs above, the current one, then what follows.
// The queue belongs to the account, so its radio does too.
import {
  computed,
  effect,
  type JSX,
  List,
  type ListRef,
  platform,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { PlayingCover } from "./PlayingTone";
import { toneScope } from "../components/ArtTone";
import { capitals, plural, t } from "../i18n";
import { FrameTint } from "../components/FrameTint";
import { softEnds } from "../components/Layout";
import { WidthHandle } from "../components/WidthHandle";
import { musicExtension, type MusicSource } from "../api/profile";
import { Action, Actions, saveSongs, tell } from "../components/Cards";
import { ArtView, Button, Circle, Glow, Tap } from "../components/Controls";
import { Icon, type SymbolName } from "../components/Icon";
import { notify } from "../components/Toast";
import { type Playable, songArtist, time } from "../library";
import {
  clearUpcoming,
  length,
  moveInQueue,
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
  togglePause,
  toggleShuffle,
  trackId,
} from "../store";
import {
  center,
  compact,
  eases,
  handheld,
  ink,
  radius,
  raised,
  reduceMotion,
  rounding,
  row,
  shownPanel,
  type,
} from "../theme";
import { TrackDetails } from "../components/TrackDetails";
import { DragLabel, SongEntries } from "../components/Tracks";
import { DropLine, Love, PlaylistName } from "../components/SongTools";
import { PlayingFrom, Toggle } from "./controls";
import { autopilot, changeQueue, queueChanging, queueTakesSongs } from "./Autopilot";

const isSong = (p: Playable) => !!p.album || p.serverAudio?.kind === "track";

/** Radio for the queue. It adds songs on the server, so every device sees them. */
function QueueMixing() {
  const tone = toneScope();
  const saved = () => serverQueue();
  const radio = () => saved()?.continuation;
  const canExtend = () => !!saved()?.can_extend_music || !!radio();
  const extend = (source: MusicSource) => {
    const q = saved();
    if (!q) return;
    void changeQueue(
      () => queueSection.run(musicExtension(source, q.items[q.index], queueSection.revision())),
      (before) => {
        if (source !== "stop" && (saved()?.items.length ?? 0) <= before) {
          notify(t("No more matching songs right now."));
        }
      },
    );
  };
  const status = () => {
    const parts = [];
    if (radio()) {
      parts.push(
        !radio()!.available
          ? t("Radio found no more songs.")
          : radio()!.source === "similar"
          ? t("Radio is on. It adds similar songs after your queue.")
          : t("Radio is on. It adds songs from your taste after your queue."),
      );
    }
    const mode = autopilot();
    if (mode) {
      parts.push(t("Autopilot is on: {name}. {text}.", { name: mode.name, text: mode.text }));
    }
    return parts.join(" ");
  };
  const pill = (
    p: { id: string; label: string; on?: boolean; icon?: SymbolName; press: () => void },
  ) => (
    <Tap
      id={p.id}
      label={p.label}
      selected={p.on}
      disabled={queueChanging()}
      press={p.press}
      hover={{}}
      depth="raised"
      style={[row, center, {
        gap: 6,
        minHeight: 30,
        paddingHorizontal: 12,
        borderRadius: radius.round,
        backgroundColor: p.on ? tone().selected : ink.glass,
      }]}
    >
      {p.icon
        ? <Icon name={p.icon} size={13} color={p.on ? tone().accent : ink.secondary} />
        : null}
      <Text style={[type.label, { fontSize: 12, color: p.on ? tone().accent : ink.text }]}>
        {p.label}
      </Text>
    </Tap>
  );
  const shown = computed(() => queueTakesSongs() && (canExtend() || !!status()));
  return (
    <>
      {shown()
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
                    <Text style={[type.meta, { marginRight: 4 }]}>{t("Radio")}</Text>
                    {radio()
                      ? pill({
                        id: "radio-stop",
                        label: t("Turn off"),
                        on: true,
                        press: () => extend("stop"),
                      })
                      : (
                        <>
                          {pill({
                            id: "radio-similar",
                            label: t("Similar"),
                            press: () => extend("similar"),
                          })}
                          {pill({
                            id: "radio-history",
                            label: t("Your taste"),
                            press: () => extend("history"),
                          })}
                        </>
                      )}
                  </>
                )
                : null}
            </View>
            {status()
              ? <Text accessibilityLiveRegion="polite" style={type.meta}>{status()}</Text>
              : null}
          </View>
        )
        : null}
    </>
  );
}

/** Room for the two buttons at the end of a row, so that all rows line up. */
const buttonWidth = () => handheld() ? 44 : 26;

function RowButton(p: { id: string; label: string; icon: SymbolName; press: () => void }) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      press={p.press}
      tip
      style={[center, { width: buttonWidth(), height: handheld() ? 44 : 36, ...rounding.button }]}
    >
      <Icon name={p.icon} size={14} color={ink.muted} />
    </Tap>
  );
}

/** Cover, title and artist: the same line for played, current and upcoming items. */
function QueueLine(
  p: { item: Playable; press: () => void; current?: boolean; played?: boolean; auto?: boolean },
) {
  const tone = toneScope();
  return (
    <Tap
      id={(p.played ? "played-" : p.current ? "current-" : "track-") + p.item.id}
      label={p.current
        ? t("Now playing {title}", { title: p.item.title })
        : t("Play {title}", { title: p.item.title })}
      press={p.press}
      hover={{}}
      style={[row, {
        flex: 1,
        minWidth: 0,
        minHeight: 54,
        gap: 10,
        paddingRight: 4,
        ...rounding.button,
      }]}
    >
      <View style={{ width: 40, height: 40, opacity: p.played ? 0.5 : 1 }}>
        {p.current
          ? <PlayingCover src={p.item.image} radius={radius.art} stands />
          : <ArtView src={p.item.image} radius={radius.art} stands />}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text
          style={[type.label, {
            numberOfLines: 1,
            color: p.current ? tone().accent : p.played ? ink.secondary : ink.text,
          }]}
        >
          {p.item.title}
        </Text>
        <View style={[row, { gap: 6, minWidth: 0 }]}>
          {p.auto
            ? (
              <Text
                style={[type.mono, {
                  fontSize: 9,
                  color: tone().accent,
                  paddingHorizontal: 4,
                  borderWidth: 1,
                  borderColor: tone().accent,
                  borderRadius: 3,
                }]}
              >
                {capitals(t("Auto"))}
              </Text>
            )
            : null}
          <Text style={[type.meta, { flexShrink: 1, numberOfLines: 1 }]}>
            {[p.item.serverAudio?.known_as, songArtist(p.item) || p.item.subtitle]
              .filter(Boolean).join("  ·  ")}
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
  const tone = toneScope();
  const upcoming = computed(() => queue().slice(queueIndex() + 1));
  const at = (index: number) => queueIndex() + 1 + index;
  const songs = () => queue().slice(queueIndex()).filter(isSong);
  const byAutopilot = computed(() => new Set(serverQueue()?.dj_songs));
  const naming = signal(false);
  const detailed = signal<Playable | null>(null);
  /** The menu of a song in the queue: first its place here, then what every song offers. */
  const entries = (item: () => Playable, press: () => void, place?: () => JSX.Element) => (
    <SongEntries
      queued
      item={item()}
      press={press}
      details={() => detailed.set(untracked(item))}
      more={place}
    />
  );
  /** A song can go to a playlist in the side menu from every row. */
  const carried = (item: Playable) => isSong(item) ? { songs: [trackId(item)] } : undefined;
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
          notify(t("Removed {title} from the queue", { title: item.title }), {
            action: { label: t("Undo"), run: undo([item], before) },
          }),
      )
    );
  };
  const next = (index: number) => {
    void playNext(at(index)).then((failed) =>
      tell(failed, "", () => notify(t("Queued to play next")))
    );
  };
  const move = (index: number, by: number) => {
    const item = upcoming()[index];
    void moveInQueue(at(index), at(index + by)).then((failed) =>
      tell(
        failed,
        "",
        () =>
          notify(
            by < 0
              ? t("Moved {title} up", { title: item.title })
              : t("Moved {title} down", { title: item.title }),
          ),
      )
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
          notify(
            plural(
              removed.length,
              "Removed {n} item from Up next",
              "Removed {n} items from Up next",
            ),
            {
              action: { label: t("Undo"), run: undo(removed, null) },
            },
          ),
      )
    );
  };
  const save = (name: string) =>
    saveSongs(name, songs(), () => {
      if (compact()) queueOpen.set(false);
    });
  const saveButton = () =>
    songs().length
      ? (
        <Circle
          id="save-queue"
          label={t("Save queue as playlist")}
          icon="plus"
          size={17}
          press={() => naming.set(true)}
        />
      )
      : null;
  const tail = () =>
    repeat() === "one"
      ? t("This song repeats.")
      : serverQueue()?.has_more_songs || serverQueue()?.continuation?.available || serverQueue()?.dj
      ? t("More songs load as the queue moves on.")
      : repeat() === "all"
      ? t("The queue repeats.")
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
    // The buttons of a row wait for the pointer or the keyboard. Touch screens show them.
    const over = signal(false);
    const focus = signal(false);
    const near = () => !platform.desktop || over() || focus();
    return (
      <Actions
        trigger={
          <View
            testID={"queue-row-" + index()}
            dragValue={{ queued: item().id, slot: slot(), ...carried(item()) }}
            dragPreview={<DragLabel text={item().title} />}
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
            onMouseEnter={() => over.set(true)}
            onMouseLeave={() => over.set(false)}
            onFocusIn={() => focus.set(true)}
            onFocusOut={() => focus.set(false)}
            style={[eases(), row, rounding.button]}
            hoverStyle={{ backgroundColor: ink.hover }}
          >
            <View
              testID={"queue-drag-" + index()}
              dragValue={{ queued: item().id, slot: slot(), ...carried(item()) }}
              dragPreview={<DragLabel text={item().title} />}
              style={[center, { width: 30, alignSelf: "stretch", cursor: "grab" }]}
            >
              <Text style={[type.time, { color: ink.muted }]}>{index() + 1}</Text>
            </View>
            <QueueLine
              item={item()}
              auto={byAutopilot().has(trackId(item()))}
              press={() => start(queue(), slot(), true)}
            />
            {isSong(item()) ? <Love narrow item={item()} id={"queue-love-" + index()} /> : null}
            <View
              style={[row, {
                width: 2 * buttonWidth(),
                justifyContent: "flex-end",
                opacity: near() ? 1 : 0,
              }]}
            >
              {index() > 0
                ? (
                  <RowButton
                    id={"queue-next-" + index()}
                    label={t("Play {title} next", { title: item().title })}
                    icon="playNext"
                    press={() => next(index())}
                  />
                )
                : null}
              <RowButton
                id={"queue-remove-" + index()}
                label={t("Remove {title} from the queue", { title: item().title })}
                icon="close"
                press={() => remove(index())}
              />
            </View>
            {dropIndex() === index() ? <DropLine below={dropBelow()} /> : null}
          </View>
        }
      >
        {entries(item, () => start(queue(), slot(), true), () => (
          <>
            {index() > 0
              ? <Action icon="playNext" label={t("Play next")} run={() => next(index())} />
              : null}
            {index() > 0
              ? <Action icon="sort" label={t("Move up")} run={() => move(index(), -1)} />
              : null}
            {index() < upcoming().length - 1
              ? <Action icon="sort" label={t("Move down")} run={() => move(index(), 1)} />
              : null}
            <Action icon="close" label={t("Remove from queue")} run={() => remove(index())} />
          </>
        ))}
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
        return heading(
          <Text style={type.mono}>
            {capitals(t("Played · {queueIndex}", { queueIndex: queueIndex() }))}
          </Text>,
          undefined,
          4,
        );
      case "played":
        return (
          <Actions
            trigger={
              <View
                dragValue={carried(item())}
                dragPreview={<DragLabel text={item().title} />}
                style={[eases(), row, { paddingLeft: 30, ...rounding.button }]}
                hoverStyle={{ backgroundColor: ink.hover }}
              >
                <QueueLine played item={item()} press={() => start(queue(), slot(), true)} />
              </View>
            }
          >
            {entries(item, () => start(queue(), slot(), true))}
          </Actions>
        );
      case "now-head":
        return heading(
          <Text style={[type.mono, { color: tone().accent }]}>{capitals(t("Now playing"))}</Text>,
          <View style={row}>
            <Text style={type.meta}>
              {queue().every(isSong)
                ? plural(queue().length, "{n} song", "{n} songs")
                : plural(queue().length, "{n} item", "{n} items")}
            </Text>
            {saveButton()}
          </View>,
          4,
        );
      case "now": {
        const lit = signal(false);
        return (
          <Actions
            trigger={
              <View
                dragValue={carried(item())}
                dragPreview={<DragLabel text={item().title} />}
                style={[row, {
                  ...rounding.button,
                  backgroundColor: tone().selected,
                  ...raised("raised", tone()),
                }]}
                onMouseEnter={() => lit.set(true)}
                onMouseLeave={() => lit.set(false)}
              >
                <Glow on={lit()} />
                <View style={[center, { width: 30 }]}>
                  <Icon name={paused() ? "pause" : "play"} size={13} color={tone().accent} />
                </View>
                <QueueLine
                  current
                  item={item()}
                  auto={byAutopilot().has(trackId(item()))}
                  press={togglePause}
                />
                {isSong(item()) ? <Love narrow item={item()} id="queue-love-now" /> : null}
                <View style={{ width: 2 * buttonWidth() }} />
              </View>
            }
          >
            {entries(item, togglePause)}
          </Actions>
        );
      }
      case "next-head":
        return heading(
          <Text style={type.mono}>
            {capitals(t("Up next · {upcoming}", { upcoming: upcoming().length }))}
          </Text>,
          <View style={row}>
            {upcoming().length > 1 || shuffled()
              ? (
                <Toggle
                  id="shuffle-upcoming"
                  label={shuffled() ? t("Turn off shuffle") : t("Shuffle upcoming")}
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
              label={t("Clear")}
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
        width: shownPanel(),
        paddingTop: 14,
      }}
    >
      {p.dialog || p.docked ? null : <FrameTint side="right" />}
      {p.dialog || p.docked ? null : (
        <View style={[row, { gap: 2, paddingHorizontal: 16 }]}>
          <Text style={[type.section, { flex: 1 }]}>{t("Queue")}</Text>
          <Circle
            id="close-queue"
            label={t("Close queue")}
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
        style={{ flex: 1, maskImage: softEnds(false) }}
        estimatedItemSize={54}
        initialScrollIndex={untracked(nowRow)}
        keyExtractor={(entry) => entry.key}
        contentStyle={{ paddingHorizontal: 6, paddingBottom: 20 }}
      >
        {(entry) => content(entry)}
      </List>
      {p.dialog || p.docked ? null : <WidthHandle of="panel" />}
      {detailed() ? <TrackDetails item={detailed()!} close={() => detailed.set(null)} /> : null}
      {naming()
        ? (
          <PlaylistName
            title={t("Save queue as playlist")}
            action={t("Save playlist")}
            initial=""
            close={() => naming.set(false)}
            save={save}
          />
        )
        : null}
    </View>
  );
}

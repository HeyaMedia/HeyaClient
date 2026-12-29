// The film and episode player: the picture, its controls, menus and what comes next.
import { FindSubtitles } from "./Tracks";
import { deleteSubtitle } from "../api/subtitles";
import {
  cleanup,
  computed,
  effect,
  inputModality,
  type JSX,
  keymap,
  linkedSignal,
  Overlay,
  platform,
  type PressEvent,
  Scroll,
  type Signal,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
  windowSize,
} from "nsh";
import { Dialog, Menu, TitleBar } from "nsh/base";
import { currentWindow, isAvailable } from "nsh/desktop";
import { capitals, inside, later, plural, said, sentences, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { Video } from "heya-native";
import { bitrate, type Playable, time } from "../library";
import {
  autoplay,
  endRevokedStream,
  openPerson,
  paused,
  playing,
  position,
  queue,
  seek,
  skipIntros,
  skipPreviews,
  stop,
  togglePause,
  upNextItem,
  videoTransport,
  volume,
} from "../store";
import { shownSubtitleStyle, subtitleSize, subtitleStyle } from "../preferences";
import { subtitleStyles } from "../api/profile";
import type { SkipMarker } from "../api/types";
import {
  barHeight,
  center,
  compact,
  eases,
  fill,
  handheld,
  ink,
  inset,
  low,
  popupGlass,
  radius,
  reduceMotion,
  ring,
  rounding,
  row,
  sideInsets,
  slab,
  tv,
  type,
  width,
} from "../theme";
import { ArtView, Button, Circle, menuRing, returnFocus, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { FilmChat } from "../party/FilmChat";
import { PartyButton } from "../party/Menu";
import { START_WITHIN } from "../starting";
import { inParty } from "../party/state";
import { MenuRow, menuSurface } from "../components/Menu";
import { Icon } from "../components/Icon";
import { notify } from "../components/Toast";
import { nudgeVolume } from "../shell/menus";
import { type Direction, moveFocus } from "../shell/focus";
import { describe, sessionVersion, type SourceState, sourceState } from "../api/client";
import {
  chapterAt,
  followStore,
  nativeSession,
  NativeVideo,
  retry,
  seekNative,
  setNativeRendition,
  VideoTimeline,
} from "./NativeVideo";
import { castShown, OnScreenPanel } from "./OnScreen";
import { dynamicRangeLabel, Stats } from "./Stats";
import { webSession } from "./WebVideo";
import { episodeCode, type ServerPlayback } from "../api/library";
import {
  discardNext,
  prepareNext,
  requestCompatibleStream,
  trackLabel,
  trackNote as serverTrackNote,
  versionLabel,
} from "../api/play";
import { mayFetchSubtitles } from "../api/rights";
import { Play, Skip, speedLabel, VolumeSlider } from "./controls";
import { phoneTaps, PhoneTransport } from "./PhoneVideo";
import { PhoneChoices } from "../components/PhoneMenu";
import { PhoneSheet } from "../components/PhoneSheet";
import { accountAi } from "../api/ai";
import { live } from "../api/live";
import { type WatchPerson } from "../api/assistant";
import { AssistantMark } from "../shell/AssistantMark";
import { pauseWhileAsking, readWatchPause, WatchAssistant } from "./WatchAssistant";

function Option(p: {
  id: string;
  label: string;
  note?: string;
  selected: boolean;
  focus?: boolean;
  press: () => void;
}) {
  return (
    <Tap
      label={p.label}
      id={p.id}
      selected={p.selected}
      node={(v) => {
        if (p.focus) queueMicrotask(() => v.focus());
      }}
      press={p.press}
      style={[
        row,
        {
          gap: 10,
          paddingVertical: 12,
          paddingHorizontal: 14,
          backgroundColor: p.selected ? ink.selected : ink.clear,
          ...rounding.button,
        },
      ]}
    >
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.label, { color: p.selected ? ink.accent : ink.text }]}>{p.label}</Text>
        {p.note ? <Text style={[type.meta, { fontSize: 12 }]}>{p.note}</Text> : null}
      </View>
      {p.selected ? <Icon name="check" size={16} color={ink.accent} /> : null}
    </Tap>
  );
}

const subtitleSizes: ("Small" | "Medium" | "Large")[] = [
  later("Small"),
  later("Medium"),
  later("Large"),
];

const skips: Record<string, string> = {
  intro: later("Skip intro"),
  recap: later("Skip recap"),
  credits: later("Skip credits"),
  preview: later("Skip preview"),
};
const watches: Record<string, string> = {
  intro: later("Watch intro"),
  recap: later("Watch recap"),
  credits: later("Watch credits"),
  preview: later("Watch preview"),
};

function SubtitleChoice<T extends string>(p: {
  name: "size" | "style";
  choices: readonly T[];
  value: T;
  choose: (choice: T) => void;
}) {
  return (
    <View style={[row, { gap: 6, paddingTop: 12, borderTopWidth: 1, borderColor: ink.rule }]}>
      <Text style={[type.mono, { flexGrow: 1, flexShrink: 0, paddingHorizontal: 14 }]}>
        {capitals(p.name === "size" ? t("Size") : t("Style"))}
      </Text>
      <Each of={p.choices}>
        {(choice) => (
          <Tap
            id={`subtitle-${p.name}-${choice()}`}
            label={p.name === "size"
              ? t("{choice} subtitles", { choice: said(choice()) })
              : t("Subtitle style, {choice}", { choice: said(choice()) })}
            selected={p.value === choice()}
            press={() => p.choose(choice())}
            style={{
              paddingVertical: 7,
              paddingHorizontal: 12,
              ...rounding.button,
              backgroundColor: p.value === choice() ? ink.selected : ink.clear,
            }}
          >
            <Text style={[type.label, { color: p.value === choice() ? ink.accent : ink.text }]}>
              {said(choice())}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

/** Shifts subtitles or sound against the picture. The time in the middle resets it. */
function Timing(p: {
  name: "subtitle" | "audio";
  label: string;
  steps: number[];
  value: number;
  choose: (seconds: number) => void;
}) {
  const move = (by: number) => p.choose(Math.round((p.value + by) * 100) / 100);
  const signed = (s: number) => (s > 0 ? "+" : s < 0 ? "−" : "") + Math.abs(s);
  const step = (by: number) => (
    <Tap
      id={`${p.name}-timing-${by}`}
      label={by > 0
        ? plural(Math.abs(by), "{label} {n} seconds later", "{label} {n} seconds later", {
          label: p.label,
        })
        : plural(Math.abs(by), "{label} {n} seconds earlier", "{label} {n} seconds earlier", {
          label: p.label,
        })}
      press={() => move(by)}
      style={{ paddingVertical: 7, paddingHorizontal: 9, ...rounding.button }}
    >
      <Text style={type.label}>{signed(by)}</Text>
    </Tap>
  );
  return (
    <View style={[row, { gap: 4, paddingTop: 12, borderTopWidth: 1, borderColor: ink.rule }]}>
      <Text style={[type.mono, { flexGrow: 1, flexShrink: 0, paddingHorizontal: 14 }]}>
        {capitals(p.label)}
      </Text>
      {[...p.steps].reverse().map((s) => step(-s))}
      <Tap
        id={p.name + "-timing-reset"}
        label={p.value
          ? t("{label} {value} seconds. Reset", { label: p.label, value: signed(p.value) })
          : t("{label} unchanged", { label: p.label })}
        press={() => p.choose(0)}
        style={[center, {
          minWidth: 68,
          paddingVertical: 7,
          ...rounding.button,
          backgroundColor: p.value ? ink.selected : ink.clear,
        }]}
      >
        <Text style={[type.label, { color: p.value ? ink.accent : ink.secondary }]}>
          {signed(p.value) + " s"}
        </Text>
      </Tap>
      {p.steps.map(step)}
    </View>
  );
}

function UpNext(p: {
  title: string;
  image?: Playable["image"];
  counting: boolean;
  waiting: boolean;
  confirm?: boolean;
  focus: (inside: boolean) => void;
  restoreFocus: () => void;
  play: (automatic: boolean) => void;
  cancel: () => void;
}) {
  const left = signal(10);
  const canceled = signal(false);
  const counting = computed(() => p.counting && !p.confirm && !canceled() && left() > 0);
  keymap.bind("n", () => {
    if (!p.waiting) p.play(false);
  }, { when: "notEditing" });
  let prompt: ViewRef | undefined;
  let tookFocus = false;
  cleanup(() => {
    p.focus(false);
    if (tookFocus) p.restoreFocus();
  });
  effect(() => {
    if (p.confirm) {
      tookFocus = true;
      queueMicrotask(() => {
        if (p.confirm) prompt?.focus();
      });
    } else if (tookFocus) {
      tookFocus = false;
      p.restoreFocus();
    }
  });
  effect(() => {
    if (!counting() || p.waiting) return;
    const timer = setInterval(() => {
      if (!untracked(counting) || p.waiting) return;
      const remaining = untracked(left) - 1;
      left.set(remaining);
      if (!remaining) p.play(true);
    }, 1000);
    return () => clearInterval(timer);
  });
  return (
    <View
      testID="up-next"
      accessible={!!p.confirm}
      accessibilityLabel={p.confirm ? t("Still watching? {title}", { title: p.title }) : undefined}
      focusable={!!p.confirm}
      ref={(node) => {
        prompt = node;
      }}
      style={[row, {
        position: "absolute",
        right: inset(),
        top: barHeight + 18,
        gap: 14,
        padding: 12,
        width: Math.min(width() - 2 * inset(), compact() ? 320 : 410),
        ...rounding.card,
        backgroundColor: ink.glass,
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
      onFocusIn={() => p.focus(true)}
      onFocusOut={() => p.focus(false)}
    >
      <View style={{ width: compact() ? 96 : 128, aspectRatio: 16 / 9 }}>
        <ArtView src={p.image} radius={radius.art} fallback={p.title} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Text accessibilityLiveRegion="polite" style={[type.mono, { color: ink.accent }]}>
          {p.confirm ? t("Still watching?") : t("Up next")}
        </Text>
        <Text style={[type.title, { numberOfLines: 2 }]}>{p.title}</Text>
        {counting()
          ? <Text style={type.meta}>{t("Playing in {left} s", { left: left() })}</Text>
          : null}
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            primary
            id="play-next"
            icon="play"
            disabled={p.waiting}
            label={p.confirm ? t("Keep watching") : counting() ? t("Play now") : t("Play next")}
            press={() => p.play(false)}
          />
          {p.confirm
            ? <Button small id="stop-watching" label={t("Stop watching")} press={stop} />
            : counting()
            ? (
              <Button
                small
                id="cancel-next"
                label={t("Cancel")}
                press={() => {
                  canceled.set(true);
                  p.cancel();
                  p.restoreFocus();
                }}
              />
            )
            : null}
        </View>
      </View>
    </View>
  );
}

const videoRates = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

const controlsFadeMs = 160;

type VideoChoice = { id: string; label: string; checked: boolean; detail?: string };

// A desktop Menu creates a second macOS window. Keep quality choices in the
// player window so moving between rows never changes the video window's focus.
function QualityChoices(p: {
  id: string;
  items: VideoChoice[];
  select: (id: string) => void;
  close: () => void;
}) {
  const nodes = new Map<string, ViewRef>();
  let focused = "";
  const step = (direction: number) => {
    const items = p.items;
    if (!items.length) return;
    const at = items.findIndex((item) => item.id === focused);
    nodes.get(items[(at + direction + items.length) % items.length].id)?.focus();
  };
  keymap.bind({ up: () => step(-1), down: () => step(1) }, { repeat: true });
  return (
    <Dialog
      open
      animation="none"
      accessibilityLabel={t("Video quality")}
      closeOnBackdropPress
      onOpenChange={(e) => {
        if (!e.open) p.close();
      }}
      backdropStyle={{ backgroundColor: ink.clear }}
      style={{
        flex: 1,
        alignItems: "flex-end",
        paddingTop: barHeight + 6,
        paddingHorizontal: compact() ? 6 : 22,
      }}
    >
      {/* The dialog fills the window, so its backdrop never hears a press. */}
      <View testID={p.id + "-away"} style={fill} onPress={p.close} />
      <View
        style={{
          width: 272,
          maxWidth: "100%",
          maxHeight: "92%",
          padding: 6,
          ...rounding.card,
          borderWidth: 1,
          borderColor: ink.rule,
          backgroundColor: ink.raised,
        }}
      >
        <Scroll style={{ flexShrink: 1, minHeight: 0 }}>
          <Each of={p.items} key={(item) => item.id}>
            {(item, index) => (
              <View
                testID={p.id + "-" + item().id}
                role="menuitemradio"
                focusable
                accessibilityLabel={[item().label, item().detail].filter(Boolean).join(", ")}
                accessibilityState={{ checked: item().checked }}
                ref={(node) => {
                  const id = item().id;
                  nodes.set(id, node);
                  if (item().checked || (!index() && !p.items.some((choice) => choice.checked))) {
                    queueMicrotask(() => node.focus());
                  }
                }}
                onFocus={() => {
                  focused = item().id;
                }}
                onPress={() => {
                  const choice = item();
                  p.close();
                  if (!choice.checked) p.select(choice.id);
                }}
                style={[eases(), row, {
                  gap: 12,
                  paddingVertical: 9,
                  paddingHorizontal: 12,
                  ...rounding.button,
                  cursor: "pointer",
                }]}
                hoverStyle={{ backgroundColor: ink.hover }}
                focusVisibleStyle={ring()}
              >
                <ChoiceLabel item={item()} />
              </View>
            )}
          </Each>
        </Scroll>
      </View>
    </Dialog>
  );
}

function ChoiceLabel(p: { item: VideoChoice }) {
  return (
    <>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[type.label, { color: p.item.checked ? ink.accent : ink.text }]}>
          {p.item.label}
        </Text>
        {p.item.detail ? <Text style={type.meta}>{p.item.detail}</Text> : null}
      </View>
      {p.item.checked ? <Icon name="check" size={14} color={ink.accent} /> : null}
    </>
  );
}

function VideoMenu(p: {
  id: string;
  label: string;
  value: string;
  open: boolean;
  toggle: (open: boolean) => void;
  items: VideoChoice[];
  select: (id: string) => void;
  badge?: boolean;
  placement: "top" | "bottom";
}) {
  const focus = menuRing();
  if (untracked(handheld)) {
    return (
      <>
        <Tap
          id={p.id}
          label={p.label}
          press={() => p.toggle(!p.open)}
          style={[center, { minWidth: 44, height: 44, paddingHorizontal: 6 }]}
        >
          <Text style={[type.mono, { fontSize: 12, color: p.badge ? ink.accent : ink.text }]}>
            {p.value}
          </Text>
        </Tap>
        {p.open
          ? (
            <PhoneChoices
              title={p.label}
              items={p.items.map((item) => ({
                id: item.id,
                label: item.label,
                note: item.detail,
                checked: item.checked,
              }))}
              choose={p.select}
              close={() => p.toggle(false)}
            />
          )
          : null}
      </>
    );
  }
  const label = (
    <Text
      style={[type.mono, {
        color: p.badge ? ink.accent : ink.text,
        ...(p.badge
          ? {
            backgroundColor: ink.glass,
            ...rounding.button,
            paddingVertical: 6,
            paddingHorizontal: 9,
          }
          : {}),
      }]}
    >
      {p.value}
    </Text>
  );
  const trigger = { minWidth: 44, height: 44, paddingHorizontal: 6, borderRadius: radius.round };
  if (platform.os === "macos" && p.id === "video-quality") {
    return (
      <>
        <Tap id={p.id} label={p.label} style={[center, trigger]} press={() => p.toggle(!p.open)}>
          {label}
        </Tap>
        {p.open
          ? (
            <QualityChoices
              id={p.id}
              items={p.items}
              select={p.select}
              close={() => p.toggle(false)}
            />
          )
          : null}
      </>
    );
  }
  return (
    <Menu
      accessibilityLabel={p.label}
      open={p.open}
      onOpenChange={(e) => p.toggle(e.open)}
      placement={p.placement}
      align="end"
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      popupMacos={popupGlass()}
      popupStyle={[menuSurface(), { minWidth: p.badge ? 224 : 140 }]}
      trigger={<View testID={p.id} style={[center, trigger, focus.style()]}>{label}</View>}
    >
      <Each of={p.items} key={(item) => item.id}>
        {(item) => (
          <MenuRow
            id={p.id + "-" + item().id}
            single
            label={item().label}
            note={item().detail}
            checked={item().checked}
            run={() => p.select(item().id)}
          />
        )}
      </Each>
    </Menu>
  );
}

function ServerUpNext(
  p: {
    remote: ServerPlayback;
    item: Playable | null;
    waiting: boolean;
    focus: (inside: boolean) => void;
    restoreFocus: () => void;
  },
) {
  const offer = () => p.remote.source().up_next;
  const next = () => offer().item;
  const confirm = computed(() => {
    const u = offer();
    return p.remote.asked() === "confirm" || !!u.requires_confirmation ||
      (u.still_watching_after != null && (u.consecutive ?? 0) >= u.still_watching_after);
  });
  return (
    <UpNext
      title={p.item?.subtitle ?? [episodeCode(next()), next()?.title].filter(Boolean).join(" · ")}
      image={next()?.artwork?.still ?? p.item?.image ??
        next()?.artwork?.backdrop ?? undefined}
      confirm={confirm()}
      counting={autoplay() && offer().autoplay && p.remote.asked() !== "manual"}
      waiting={p.waiting || p.remote.busy()}
      focus={p.focus}
      restoreFocus={p.restoreFocus}
      play={(automatic) => void p.remote.next(automatic)}
      cancel={p.remote.cancelNext}
    />
  );
}

/** A menu above its button, so the picture stays in view while choosing. */
function TrackPanel(p: {
  title: string;
  anchor?: ViewRef;
  close: () => void;
  children?: JSX.Element;
}) {
  if (untracked(handheld)) {
    return (
      <PhoneSheet label={p.title} title={p.title} close={p.close} scroll>
        <View style={{ paddingHorizontal: 16, gap: 12 }}>{p.children}</View>
      </PhoneSheet>
    );
  }
  return (
    <Overlay
      anchor={p.anchor}
      placement="top"
      align="end"
      offset={10}
      margin={12}
      accessibilityLabel={p.title}
      onPressOutside={p.close}
      onCancel={p.close}
    >
      <View
        style={{
          minWidth: Math.min(380, windowSize().width - 24),
          maxWidth: windowSize().width - 24,
          maxHeight: windowSize().height * 0.7,
          backgroundColor: ink.surface,
          ...slab(),
          padding: 18,
          gap: 12,
          ...rounding.card,
          borderWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <View style={[row, { justifyContent: "space-between" }]}>
          <Text style={type.section}>{p.title}</Text>
          <Circle
            label={t("Close {title}", { title: inside(p.title) })}
            icon="close"
            press={p.close}
          />
        </View>
        {p.children}
      </View>
    </Overlay>
  );
}

// The server lists a playback's tracks. A change asks it again, and the
// player either keeps its stream or opens the one it sends back.
const playingAudio = (remote: ServerPlayback) =>
  remote.source().audio_tracks.find((entry) => entry.selected)?.id ?? null;

const shownSubtitle = (remote: ServerPlayback) =>
  remote.source().subtitle_tracks.find((entry) => entry.selected)?.id ?? -1;

function chooseTracks(remote: ServerPlayback, audio: number | null, subtitle: number) {
  discardNext(remote.source().playback.id);
  void remote.setTracks(audio, subtitle);
}

function ServerAudioTracks(p: {
  remote: ServerPlayback;
  close: () => void;
}) {
  return (
    <Each of={p.remote.source().audio_tracks} key={(entry) => String(entry.id)}>
      {(entry) => (
        <Option
          id={"audio-track-" + entry().id}
          label={trackLabel(entry(), "audio")}
          note={serverTrackNote(entry())}
          selected={!!entry().selected}
          focus={!!entry().selected}
          press={() => {
            p.close();
            chooseTracks(p.remote, entry().id, shownSubtitle(p.remote));
          }}
        />
      )}
    </Each>
  );
}

function ServerSubtitleTracks(p: { remote: ServerPlayback; close: () => void }) {
  const source = () => p.remote.source();
  const audioId = () => playingAudio(p.remote);
  const subtitleId = () => shownSubtitle(p.remote);
  const choose = (subtitle: number) => {
    p.close();
    chooseTracks(p.remote, audioId(), subtitle);
  };
  const file = () => source().versions.find((v) => v.selected)?.file_id;
  // The first press asks, the second deletes. A new download can use up the quota.
  const asking = signal("");
  const gone = signal<string[]>([]);
  const subtitleTracks = () =>
    source().subtitle_tracks.filter((entry) =>
      !entry.downloaded || !gone().includes(entry.downloaded.id)
    );
  const discard = async (id: string, track: number) => {
    const from = untracked(file);
    if (!from) return;
    if (untracked(asking) !== id) return asking.set(id);
    asking.set("");
    try {
      if (untracked(subtitleId) === track) await p.remote.setTracks(untracked(audioId), -1);
      await deleteSubtitle(from, id);
      gone.update((all) => [...all, id]);
      notify(t("Deleted the subtitle"));
    } catch (e) {
      notify(t("Could not delete the subtitle. {describe}", { describe: describe(e) }), {
        tone: "poor",
      });
    }
  };
  return (
    <View style={{ gap: 4 }}>
      {mayFetchSubtitles()
        ? (
          <View style={{ gap: 4 }}>
            <FindSubtitles target={{ playback: source().playback.id }} select={choose} />
            <View style={{ height: 1, marginVertical: 6, backgroundColor: ink.rule }} />
          </View>
        )
        : null}
      <Option
        id="subtitle-track-off"
        label={t("Off")}
        selected={subtitleId() === -1}
        focus={subtitleId() === -1}
        press={() => choose(-1)}
      />
      <Each of={subtitleTracks()} key={(entry) => String(entry.id)}>
        {(entry) => (
          <View>
            <Option
              id={"subtitle-track-" + entry().id}
              label={trackLabel(entry(), "subtitles")}
              note={serverTrackNote(entry())}
              selected={!!entry().selected}
              focus={!!entry().selected}
              press={() => choose(entry().id)}
            />
            {entry().downloaded?.removable && file()
              ? (
                <Tap
                  id={"subtitle-delete-" + entry().id}
                  label={asking() === entry().downloaded!.id
                    ? t("Confirm: delete {trackLabel}", {
                      trackLabel: trackLabel(entry(), "subtitles"),
                    })
                    : t("Delete {trackLabel}", { trackLabel: trackLabel(entry(), "subtitles") })}
                  press={() => void discard(entry().downloaded!.id, entry().id)}
                  style={{ minHeight: 32, paddingHorizontal: 14, justifyContent: "center" }}
                  hover={{ opacity: 0.7 }}
                >
                  <Text
                    style={[type.meta, {
                      fontSize: 12,
                      color: asking() === entry().downloaded!.id ? ink.accent : ink.muted,
                    }]}
                  >
                    {asking() === entry().downloaded!.id ? t("Delete for everyone?") : t("Delete")}
                  </Text>
                </Tap>
              )
              : null}
          </View>
        )}
      </Each>
    </View>
  );
}

export function VideoPlayer() {
  const win = isAvailable ? currentWindow() : null;
  const savedPeople = signal<WatchPerson[]>([]);
  const saved = (id: string) => savedPeople().some((person) => person.id === id);
  const save = (person: WatchPerson) => {
    if (!untracked(() => saved(person.id))) savedPeople.update((list) => [...list, person]);
  };
  const accountVersion = untracked(sessionVersion);
  cleanup(() => {
    if (win?.state()?.mode === "fullScreen") win.setMode("normal");
    const list = untracked(savedPeople);
    const offer = (at: number) => {
      const person = list[at];
      if (
        !person || untracked(sessionVersion) !== accountVersion || untracked(playing)?.serverVideo
      ) return;
      notify(t("Look at {name} later", { name: person.name }), {
        action: {
          label: t("Open"),
          run: () => {
            openPerson(person.id, null);
            queueMicrotask(() => offer(at + 1));
          },
        },
      });
    };
    if (list.length) queueMicrotask(() => offer(0));
  });
  return (
    <Each of={playing()?.serverVideo ? [playing()] : []} key={(item) => item.id}>
      {(item) => <VideoTitle item={item()} later={save} saved={saved} />}
    </Each>
  );
}

const goesOn = () => t("The video goes on from here by itself when it is back.");

function followVideo(
  remote: ServerPlayback,
  error: Signal<string>,
  buffering: () => boolean,
  waiting: () => boolean,
  height: () => number | undefined,
) {
  const recovering = signal(false);
  // The line delivers less than the video needs, although nothing is broken.
  // A reconnection is a new playback of the same stream.
  const streamOf = (source: ReturnType<ServerPlayback["source"]>) =>
    source.file_id + "/" + (source.playback.plan.quality ?? "auto");
  const streamId = computed(() => streamOf(remote.source()));
  const slow = linkedSignal(() => {
    streamId();
    return false;
  });
  let stream = {
    id: "",
    started: false,
    asked: false,
    waits: [] as { from: number; to: number }[],
  };
  effect(() => {
    const source = remote.source();
    if (stream.id !== streamOf(source)) {
      stream = { id: streamOf(source), started: false, asked: false, waits: [] };
    }
    const { waits } = stream;
    if (!buffering()) stream.started = true;
    // Waiting for the first picture says nothing about the line.
    if (!buffering() || !stream.started || stream.asked) return;
    if (paused() || error() || remote.busy()) return;
    const from = Date.now();
    let counts = true;
    const waited = waits.filter((wait) => wait.to > from - 120_000)
      .reduce((sum, wait) => sum + wait.to - wait.from, 0);
    const timer = setTimeout(async () => {
      const state = await sourceState(source.file_id);
      if (state !== "ready") {
        // The files or the server are away. That says nothing about the line.
        counts = false;
        waits.length = 0;
        return;
      }
      if (!active || stream.asked || untracked(streamId) !== stream.id) return;
      stream.asked = true;
      slow.set(true);
    }, Math.max(0, 8000 - waited));
    return () => {
      clearTimeout(timer);
      if (counts) waits.push({ from, to: Date.now() });
    };
  });
  // Why the player waits: the server is away, or its files are.
  const away = signal<Exclude<SourceState, "ready"> | null>(null);
  const sourceFile = computed(() => remote.source().file_id);
  const recovery = linkedSignal(() => {
    sourceFile();
    return "";
  });
  let failures = 0;
  let failedAt = 0;
  /** Whether the picture of this source has moved. */
  let shown = {
    source: undefined as ReturnType<typeof remote.source> | undefined,
    at: 0,
    moved: false,
  };
  let file = "";
  let active = true;
  cleanup(() => {
    active = false;
  });
  effect(() => {
    const source = remote.source();
    const id = source.playback.id;
    if (source.file_id !== file) {
      file = source.file_id;
      failures = 0;
      failedAt = 0;
    }
    return () => discardNext(id);
  });
  effect(() => {
    const { playback, duration, up_next: next } = remote.source();
    const allowed = next.action === "next_part" ||
      (!inParty() && next.action === "next_episode" && next.autoplay &&
        !next.requires_confirmation &&
        (next.consecutive ?? 0) < (next.still_watching_after ?? Infinity) && !remote.asked());
    if (
      !allowed || (paused() && !remote.episodeEnded?.()) || error() || remote.seekTarget() != null
    ) {
      discardNext(playback.id);
      return;
    }
    if (remote.busy() || buffering()) return;
    const at = Math.max(0, Math.round(position() * 1000));
    const left = Math.round(duration * 1000) - at;
    const episode = next.action === "next_episode" && next.show_at_ms != null &&
      at >= next.show_at_ms - 3000;
    if (left > 0 && (left <= 15_000 || episode) && at > 0) prepareNext(playback.id, at, height());
  });
  effect(() => {
    const source = remote.source();
    if (paused() || error() || remote.busy() || remote.seekTarget() != null) return;
    if (remote.episodeEnded?.()) return;
    // A picture that stands still without a word is no better than one that waits.
    const at = position();
    if (source !== shown.source) shown = { source, at, moved: false };
    else if (at !== shown.at) shown.moved = true;
    // The first picture can wait for a busy disk.
    const patience = !shown.moved ? START_WITHIN : buffering() ? 30_000 : 15_000;
    const timer = setTimeout(() => {
      if (active && untracked(remote.source) === source && untracked(position) === at) {
        error.set(t("The stream stopped receiving data."));
      }
    }, patience);
    return () => clearTimeout(timer);
  });
  // The engine names a lost connection only after many seconds. Ask the server after two,
  // so that the player says early why it waits.
  const stuck = computed(() => waiting() && !error() && !remote.busy());
  effect(() => {
    const source = remote.source();
    if (!stuck()) return;
    let over = false;
    const ask = async () => {
      const state = await sourceState(source.file_id);
      if (over || !active) return;
      if (state === "ready") {
        timer = setTimeout(ask, 2000);
        return;
      }
      away.set(state);
      error.set(t("The connection was lost."));
    };
    let timer = setTimeout(ask, 2000);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  });
  // Keep the existing renewal queue responsible for progress and ticket
  // changes. A second failure on the same original asks for compatible output.
  effect(() => {
    const source = remote.source();
    if (!error() || remote.busy() || remote.seekTarget() != null || recovering()) return;
    if (remote.episodeEnded?.()) return;
    const at = untracked(position);
    if (at >= failedAt + 30) failures = 0;
    if (failures >= 2) return;
    let stopped = false;
    let waited = false;
    const wanted = () =>
      active && !stopped && untracked(remote.source) === source && !!untracked(error) &&
      !untracked(remote.busy);
    const attempt = async () => {
      // A new stream cannot help while nobody can read the file. Ask until the
      // line is back, so that playing goes on without anybody at the controls.
      const state = await sourceState(source.file_id);
      if (!wanted()) return;
      if (state !== "ready") {
        waited = true;
        away.set(state);
        // A server that restarts is asked often. A sleeping disk gets more time.
        timer = setTimeout(attempt, state === "server" ? 1000 : 5000);
        return;
      }
      away.set(null);
      if (!waited) {
        failedAt = at;
        failures++;
      }
      recovering.set(true);
      // A copied stream fails like the original file when the codec does not play.
      const convert = failures === 2 && source.playback.plan.action !== "transcode" &&
        source.playback.plan.quality !== "original";
      if (convert) requestCompatibleStream(source.playback.id);
      recovery.set(
        convert
          ? t("Requested server conversion")
          : t("Requested renewal at {at}", { at: time(at) }),
      );
      try {
        await remote.restartAt(at);
        if (active && untracked(remote.source).playback.id !== source.playback.id) {
          recovery.set(t("Renewed at {at}", { at: time(at) }));
        }
      } finally {
        if (active) recovering.set(false);
      }
    };
    let timer = setTimeout(attempt, failures ? 3000 : 800);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  });
  return {
    recovering,
    recovery,
    away: () => error() ? away() : null,
    slow: () => slow() && !error(),
    keepQuality: () => slow.set(false),
  };
}

function VideoTitle(
  p: { item: Playable; later: (person: WatchPerson) => void; saved: (id: string) => boolean },
) {
  const remote = p.item.serverVideo!;
  const browser = platform.os === "web";
  const web = browser ? webSession(remote) : null;
  const native = browser ? null : nativeSession(remote);
  const rate = signal(1);
  remote.monitor(endRevokedStream);
  cleanup(remote.close);
  effect(() => {
    if (!paused()) remote.resumeEpisode?.();
  });
  if (native) {
    followStore(native);
    effect(() => {
      if (!inParty()) Video.setSpeed(native.id, rate());
    });
  }
  const marker = computed(() => {
    const at = position() * 1000;
    return remote.source().playback.markers.find((m) => at >= m.start_ms && at < m.end_ms);
  });
  const menu = signal<"audio" | "captions" | "speed" | "quality" | "version" | null>(null);
  const stats = signal(false);
  const muted = native?.muted ?? signal(false);
  const toggleMute = () => muted.update((m) => !m);
  const changeVolume = (by: number) => {
    muted.set(false);
    nudgeVolume(by);
  };
  const opening = () => !!native?.opening();
  const buffering = native ? () => native.opening() || native.buffering() : web?.buffering;
  const error = native?.error ?? web?.error;
  const reliability = error && buffering
    ? followVideo(
      remote,
      error,
      buffering,
      () => buffering() || !!native?.jumping(),
      () => native?.preferredHeight,
    )
    : undefined;
  const win = isAvailable ? currentWindow() : null;
  const full = () => win?.state()?.mode === "fullScreen";
  const toggleFull = () => win?.setMode(full() ? "normal" : "fullScreen");
  const length = () => native?.duration() ?? web?.duration() ?? p.item.duration;
  const upNext = computed(() => {
    if (inParty()) return false;
    const offer = remote.source().up_next;
    if (offer.action !== "next_episode") return false;
    if (remote.episodeEnded?.()) return true;
    if (autoplay() && offer.autoplay) return false;
    return (offer.show_at_ms != null && position() * 1000 >= offer.show_at_ms) ||
      (length() > 0 && position() >= length() - 0.5);
  });
  const showMarker = computed(() =>
    !!(native || web) && !menu() && !remote.busy() && !remote.episodeEnded?.() && !!marker()
  );
  // Only the renderer's end event commits a multipart transition. A slider
  // seek or late clock tick from the old part cannot advance the new one.
  const seekRenderer: ((seconds: number, near?: boolean) => void) | undefined = native
    ? (seconds, near) => seekNative(native, seconds, near)
    : web?.seek;
  const go = seek;
  if (seekRenderer) {
    const transport = {
      duration: length,
      rate,
      seek(seconds: number, near?: boolean) {
        if (remote.qualitySwitch?.()) return;
        remote.resumeEpisode?.();
        seekRenderer(seconds, near);
      },
    };
    videoTransport.set(transport);
    cleanup(() => {
      if (untracked(videoTransport) === transport) videoTransport.set(null);
    });
  }
  const audioCount = () => remote.source().audio_tracks.length;
  // Bitmap and styled subtitles bring their own look.
  const plainSubtitles = () => {
    const codec = remote.source().subtitle_tracks.find((entry) => entry.selected)?.codec;
    return !/pgs|dvd_sub|dvb|xsub|ass|ssa/.test(codec ?? "");
  };
  // Other versions of the playing part; a multipart work lists each part's own.
  const versions = () => {
    const source = remote.source();
    return source ? source.versions.filter((v) => v.part_index === source.part_index) : [];
  };
  const captioned = () =>
    !!remote.source().playback.plan.burn_subtitle ||
    remote.source().subtitle_tracks.some((entry) => entry.selected);
  const plan = () => remote.source().playback.plan;
  const output = () => plan()?.output;
  const activeHeight = computed(() => {
    const current = plan();
    const singleStreamHeight = (current?.renditions?.length ?? 0) <= 1
      ? current?.output?.height
      : undefined;
    return native?.liveStats()?.height || web?.dimensions()?.height || singleStreamHeight;
  });
  const currentMode = () => plan()?.quality ?? "auto";
  const qualityOptions = () => plan()?.quality_options ?? [];
  const switchingQuality = () => !!remote.qualitySwitch?.();
  /** The best quality that needs clearly less than what plays now. */
  const lighter = () => {
    const now = plan()?.kbps ?? 0;
    const current = qualityOptions().find((option) => option.id === currentMode())?.max_kbps;
    const limit = Math.min(now || Infinity, current || Infinity) * 0.8;
    return qualityOptions().find((option) => !!option.max_kbps && option.max_kbps <= limit);
  };
  const tooSlow = computed(() => !!reliability?.slow() && !switchingQuality());
  const activePicture = () => {
    const height = activeHeight();
    return height ? height + "p" : "";
  };
  const qualityBadge = () => {
    const mode = currentMode();
    const label = mode === "auto" ? t("Auto") : mode === "original" ? t("Original") : mode;
    const picture = activePicture();
    return !compact() && picture && mode !== picture ? label + " · " + picture : label;
  };
  // Snapshot the bitrate on opening. Live measurements belong in Stats and
  // must not rebuild a menu while the pointer or keyboard is moving over it.
  const qualityItems = computed(() => {
    const live = menu() === "quality" && native
      ? bitrate(untracked(native.liveStats)?.videoBitrate)
      : "";
    return qualityOptions().map((option) => {
      const checked = option.id === currentMode();
      const measured = checked ? live : "";
      const planned = option.max_kbps
        ? t("{maxKbps} cap", { maxKbps: bitrate(option.max_kbps * 1000) })
        : "";
      return {
        id: option.id,
        label: fromServer(option.label),
        checked,
        detail: [
          checked && activePicture()
            ? t("Playing {activePicture}", { activePicture: activePicture() })
            : "",
          measured || planned,
          !checked && option.output?.dynamic_range !== "unknown"
            ? dynamicRangeLabel(option.output?.dynamic_range)
            : "",
        ].filter(Boolean).join(" · "),
      };
    });
  });
  const details = computed(() => {
    const stats = native?.liveStats();
    const displayedRange = stats?.outputRange;
    return [
      stats?.videoFormat || output()?.video_codec,
      stats?.audioCodecName || output()?.audio_codec,
      displayedRange,
    ]
      .filter((value) => value && value !== "Unknown").join("  ·  ");
  });
  // Skip each intro and recap once, so going back to watch one works.
  const skipped = signal<SkipMarker | null>(null);
  const passed = new Set<string>();
  let skippedTimer: ReturnType<typeof setTimeout> | undefined;
  const forgetSkip = () => {
    clearTimeout(skippedTimer);
    skipped.set(null);
  };
  cleanup(() => clearTimeout(skippedTimer));
  effect(() => {
    const m = marker();
    const skips = m?.kind === "preview" ? skipPreviews() : m?.kind !== "credits" && skipIntros();
    if (!m || !skips || !showMarker() || paused()) return;
    // The native renderer can lose a seek that arrives before the file opens.
    if (native?.buffering()) return;
    const file = untracked(() => remote.source().versions.find((v) => v.selected)?.file_id);
    const key = [file, m.kind, m.start_ms].join(":");
    if (passed.has(key)) return;
    passed.add(key);
    queueMicrotask(() => {
      go(m.end_ms / 1000);
      skipped.set(m);
      clearTimeout(skippedTimer);
      skippedTimer = setTimeout(forgetSkip, 8000);
    });
  });
  const topFocus = signal(false);
  const bottomFocus = signal(false);
  const statsFocus = signal(false);
  const nextFocus = signal(false);
  const markerFocus = linkedSignal(() => {
    marker();
    menu();
    return false;
  });
  const height = signal(0);
  const width = signal(0);
  const footerHeight = signal(106);
  let stage: ViewRef | undefined;
  let audioButton: ViewRef | undefined;
  let captionButton: ViewRef | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backButton: ViewRef | undefined;
  let hiddenAtPress = false;
  const hasKeyboardFocus = () =>
    inputModality() === "keyboard" &&
    (topFocus() || bottomFocus() || statsFocus() || nextFocus() || markerFocus());
  // The party's menu and its field for a message, both over the picture.
  const partyOpen = signal(false);
  const writing = signal(false);
  const watchOffered = live(() => accountAi());
  const activePlayback = computed(() => remote.source().playback.id);
  const watchPlayback = linkedSignal<string | undefined>(() => {
    activePlayback();
    return undefined;
  });
  const watchOpen = () => watchPlayback() === activePlayback();
  let watchButton: ViewRef | undefined;
  let pausedForWatch: string | undefined;
  readWatchPause();
  function watchPause(on: boolean) {
    const id = untracked(() => remote.source().playback.id);
    if (on && !untracked(paused)) {
      pausedForWatch = id;
      togglePause();
    } else if (!on && pausedForWatch === id) {
      pausedForWatch = undefined;
      if (untracked(paused)) togglePause();
    }
  }
  function closeWatch() {
    watchPause(false);
    watchPlayback.set(undefined);
    queueMicrotask(() => watchButton && returnFocus(watchButton));
  }
  const held = () =>
    paused() || !!menu() || partyOpen() || watchOpen() || hasKeyboardFocus() || !!error?.();
  // Pause, menu and keyboard focus changes start a fresh idle interval.
  const idle = linkedSignal(() => {
    held();
    return false;
  });
  const controls = () => held() || !idle();
  const faded = linkedSignal(() => {
    controls();
    return false;
  });
  const scheduleHide = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (topFocus() || bottomFocus() || markerFocus()) stage?.focus();
      idle.set(true);
    }, 3000);
  };
  const activity = () => {
    // Menu, pause and keyboard focus already pin the controls on screen.
    if (untracked(held)) return;
    if (untracked(idle)) idle.set(false);
    scheduleHide();
  };
  effect(() => {
    if (!held()) scheduleHide();
    return () => clearTimeout(timer);
  });
  effect(() => {
    if (controls() || reduceMotion()) return;
    const timer = setTimeout(() => faded.set(true), controlsFadeMs);
    return () => clearTimeout(timer);
  });
  const chromeVisible = () => controls() || (!reduceMotion() && !faded());
  // Keep the controls in the accessibility tree while their opacity fades.
  const chrome = (): ViewStyle => ({
    opacity: controls() ? 1 : 0,
    pointerEvents: controls() ? "auto" : "none",
    transitionProperty: "opacity",
    transitionDuration: reduceMotion() ? 0 : controlsFadeMs,
  });
  // Every file has its own timing, so the next one starts at zero.
  const timing = signal({ id: "", subtitle: 0, audio: 0 });
  const timed = () => timing().id === playing().id ? timing() : { subtitle: 0, audio: 0 };
  const subtitleDelay = () => timed().subtitle;
  const audioDelay = () => timed().audio;
  const setTiming = (change: { subtitle?: number; audio?: number }) =>
    timing.set({ ...timed(), ...change, id: playing().id });
  /** How far the captions move up to clear the controls, in points. */
  const subtitleLift = (stage: number) => {
    const codec = native?.tracks().find((entry) => entry.kind === "sub" && entry.selected)?.codec ??
      "";
    // Bitmap and styled subtitles stay inside the picture, so a black bar below
    // it and their own margin already clear some of the controls. Plain text is
    // drawn at the bottom of the window, where libmpv leaves a smaller margin.
    if (!/pgs|dvd_sub|dvb|xsub|ass|ssa/.test(codec)) {
      return Math.max(0, footerHeight() - stage * 0.03);
    }
    const stats = native?.liveStats();
    const picture = stats?.width && stats.height ? width() * stats.height / stats.width : stage;
    return Math.max(
      0,
      footerHeight() - Math.max(0, (stage - picture) / 2) - Math.min(stage, picture) * 0.05,
    );
  };
  if (native) {
    effect(() => {
      const stage = height() || 750;
      Video.setSubtitlePosition(
        native.id,
        chromeVisible() ? Math.max(0, 100 - 100 * subtitleLift(stage) / stage) : 100,
      );
    });
    // The same sizes as Heya's own captions (17, 22 and 30 points), with
    // Medium as libmpv's own.
    effect(() => {
      Video.setSubtitleScale(
        native.id,
        { Small: 17 / 22, Medium: 1, Large: 30 / 22 }[subtitleSize()],
      );
    });
    effect(() => Video.setSubtitleStyle(native.id, shownSubtitleStyle()));
    effect(() => Video.setSubtitleDelay(native.id, subtitleDelay()));
    effect(() => Video.setAudioDelay(native.id, audioDelay()));
  }
  // In the audio and subtitle menus the arrow keys walk the tracks and settings, as
  // the ten-foot layout does elsewhere, instead of seeking: a remote has no Tab.
  effect(() => {
    if (menu() !== "captions" && menu() !== "audio") return;
    const move = (direction: Direction) => () => {
      void moveFocus(direction, { x: 0, y: 0, w: windowSize().width, h: windowSize().height });
    };
    return keymap.bind(
      { up: move("up"), down: move("down"), left: move("left"), right: move("right") },
      { when: "notEditing" },
    );
  });
  const setMenu = (id: "speed" | "quality" | "version", open: boolean) => {
    if (!open && menu() === id) closedAt = Date.now();
    if (open || menu() === id) menu.set(open ? id : null);
  };
  let closedAt = 0;
  const closeMenu = () => {
    closedAt = Date.now();
    const open = menu();
    menu.set(null);
    const button = open === "captions" ? captionButton : open === "audio" ? audioButton : undefined;
    if (button) queueMicrotask(() => returnFocus(button));
  };
  // A click on the picture closes an open menu, and pauses or plays otherwise.
  // The second click of a double click takes the first one's pause back.
  const taps = phoneTaps({
    width,
    shown: () => !hiddenAtPress,
    hide: () => {
      if (!untracked(held)) idle.set(true);
    },
    jump: (seconds) => go(position() + seconds),
  });
  const pressPicture = (event?: PressEvent) => {
    if (untracked(watchOpen)) return closeWatch();
    stage?.focus();
    if (untracked(menu)) return closeMenu();
    if (event?.clickCount && untracked(handheld)) return taps.tap(event.position.x);
    // The controls take clicks a moment after they appear. A quick click on one
    // lands here: it never pauses, and on Back it goes back.
    if (
      event?.clickCount && !hiddenAtPress &&
      (event.position.y < barHeight || event.position.y > height() - footerHeight())
    ) {
      const { x, y } = event.pagePosition;
      void backButton?.measure().then((m) => {
        if (!m) return;
        const { x: left, y: top } = m.pagePosition;
        const { width: w, height: h } = m.bounds.size;
        if (x >= left && x <= left + w && y >= top && y <= top + h) stop();
      });
      return;
    }
    // Space on the focused picture arrives here as a press without a click.
    if (!event?.clickCount && platform.os !== "ios" && platform.os !== "android") {
      activity();
      return togglePause();
    }
    // The same click may have closed the menu already.
    if (
      Date.now() - closedAt < 300 || !event?.clickCount || platform.os === "ios" ||
      platform.os === "android"
    ) return;
    togglePause();
    if (event.clickCount === 2 && win) toggleFull();
  };
  const shortcut = (action: () => void) => () => {
    activity();
    if (!menu() && !watchOpen()) action();
  };
  onEscape(
    () => (watchOpen() ? closeWatch() : menu() ? closeMenu() : full() ? toggleFull() : stop()),
  );
  // A button that was clicked leaves Space to this, as in the music player.
  keymap.bind("space", shortcut(togglePause), { when: "notEditing", overFocused: "pointer" });
  keymap.bind(
    {
      left: shortcut(() => go(position() - 10)),
      right: shortcut(() => go(position() + 10)),
      k: shortcut(togglePause),
      j: shortcut(() => go(position() - 10)),
      l: shortcut(() => go(position() + 10)),
      // The ten-foot layout moves the focus with these.
      ...(tv() ? {} : {
        up: shortcut(() => changeVolume(0.05)),
        down: shortcut(() => changeVolume(-0.05)),
      }),
    },
    { when: "notEditing", repeat: true },
  );
  keymap.bind(
    {
      home: shortcut(() => go(0)),
      end: shortcut(() => go(length())),
      i: shortcut(() => {
        statsFocus.set(false);
        stats.update((v) => !v);
      }),
      m: shortcut(toggleMute),
      t: shortcut(() => {
        if (inParty()) writing.set(true);
      }),
      ...(win ? { f: shortcut(toggleFull) } : {}),
    },
    { when: "notEditing" },
  );
  const heading = (
    <View style={[row, { flex: 1, gap: 12, paddingHorizontal: compact() ? 6 : 22 }]}>
      <Circle
        id="close-player"
        label={t("Close player")}
        icon="back"
        node={(node) => {
          backButton = node;
        }}
        press={stop}
      />
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{playing().title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {native
            ? [playing().subtitle, chapterAt(native)?.title].filter(Boolean).join("  ·  ")
            : playing().subtitle}
        </Text>
      </View>
      {!compact() && details()
        ? <Text style={[type.mono, { color: ink.secondary }]}>{capitals(details())}</Text>
        : null}
      {(native || web) && qualityOptions().length > 0
        ? (
          <VideoMenu
            label={t("Video quality, {qualityBadge}", { qualityBadge: qualityBadge() })}
            id="video-quality"
            value={qualityBadge()}
            badge
            placement="bottom"
            open={menu() === "quality"}
            toggle={(open) => setMenu("quality", open && !remote.busy())}
            items={qualityItems()}
            select={(id) => {
              const option = qualityOptions().find((item) => item.id === id);
              if (option) void remote.setQuality?.(option.id, position);
            }}
          />
        )
        : native && remote.source().renditions.length > 1
        ? (
          <VideoMenu
            label={t("Video quality")}
            id="video-quality"
            value={native.rendition() === null
              ? t("Auto")
              : (remote.source().renditions[native.rendition()!]?.height ??
                native.preferredHeight) + "p"}
            placement="bottom"
            open={menu() === "quality"}
            toggle={(open) => setMenu("quality", open)}
            items={[
              { id: "auto", label: t("Automatic"), checked: native.rendition() === null },
              ...remote.source().renditions.map((r, i) => ({
                id: String(i),
                label: r.height + "p · " + bitrate(r.kbps * 1000),
                checked: native.rendition() === i,
              })),
            ]}
            select={(id) => setNativeRendition(native, id === "auto" ? null : Number(id))}
          />
        )
        : handheld()
        ? null
        : <Text style={type.eyebrow}>{capitals(t("Heya server"))}</Text>}
    </View>
  );
  return (
    <View
      testID="video-player"
      style={{ flex: 1, backgroundColor: ink.stage, cursor: controls() ? "default" : "none" }}
      focusable
      ref={(node) => {
        stage = node;
        queueMicrotask(() => node.focus());
      }}
      onPress={pressPicture}
      onPressDown={() => {
        hiddenAtPress = !untracked(controls);
        activity();
      }}
      onMouseMove={activity}
      onKeyDown={activity}
      onLayout={(e) => {
        height.set(e.bounds.size.height);
        width.set(e.bounds.size.width);
      }}
    >
      <View style={fill}>
        {!native && !web ? <ArtView src={p.item.image} fit="contain" transparent /> : null}
        {native ? <NativeVideo session={native} /> : null}
        {web ? web.render(rate, muted, p.item.title) : null}
        <View
          style={[
            fill,
            chrome(),
            native || web
              ? { top: "auto", height: footerHeight(), backgroundImage: ink.videoScrim }
              : { backgroundImage: ink.bottom },
            { pointerEvents: "none" },
          ]}
        />
      </View>
      {web?.renderCaptions(height, () => chromeVisible() ? footerHeight() : 0)}
      <View
        style={chrome()}
        onFocusIn={() => topFocus.set(true)}
        onFocusOut={() => topFocus.set(false)}
      >
        {win
          ? (
            <TitleBar style={{ height: barHeight, backgroundColor: ink.darkGlass }}>
              {heading}
            </TitleBar>
          )
          : (
            <View
              style={[row, { height: barHeight, backgroundColor: ink.darkGlass }, sideInsets()]}
            >
              {heading}
            </View>
          )}
      </View>
      {/* A note about the server stays in the corner, clear of the picture. */}
      {remote.warning()
        ? (
          <View
            testID="video-warning"
            accessibilityLiveRegion="polite"
            style={{
              position: "absolute",
              // The Up next card takes the right corner. A narrow window has room below it.
              top: barHeight + 12 + (upNext() && compact() ? 160 : 0),
              ...(upNext() ? { left: compact() ? 12 : 22 } : { right: compact() ? 12 : 22 }),
              maxWidth: Math.min(360, width() - 24),
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: radius.round,
              backgroundColor: ink.darkGlass,
              pointerEvents: "none",
            }}
          >
            <Text style={type.meta}>{remote.warning()}</Text>
          </View>
        )
        : null}
      <View style={[center, { flex: 1 }]}>
        {!native && !web
          ? (
            <Text style={type.body}>
              {t("The native player could not start. Close the player and try again.")}
            </Text>
          )
          : null}
        {(buffering?.() || native?.jumping() || remote.busy()) && !error?.()
          ? (
            <View
              // On a phone it stands below the big buttons.
              style={{ pointerEvents: "none", marginTop: handheld() ? 140 : 0 }}
              accessibilityLiveRegion="polite"
            >
              <Text
                style={[type.mono, { color: ink.text, backgroundColor: ink.darkGlass, padding: 8 }]}
              >
                {switchingQuality()
                  ? t("Changing video quality…")
                  : opening()
                  ? capitals(t("Opening…"))
                  : native?.jumping()
                  ? capitals(t("Jumping…"))
                  : capitals(t("Buffering…"))}
              </Text>
            </View>
          )
          : null}
        {reliability?.recovering()
          ? <Text style={type.meta}>{t("Reconnecting…")}</Text>
          : error?.()
          ? (
            <View
              accessibilityLiveRegion="assertive"
              style={{
                maxWidth: 460,
                margin: 18,
                padding: 18,
                gap: 10,
                ...rounding.card,
                backgroundColor: ink.glass,
                borderWidth: 1,
                borderColor: ink.rule,
              }}
            >
              <Text style={type.title}>
                {reliability?.away()
                  ? t("Waiting for the connection")
                  : t("{title} could not play", { title: playing().title })}
              </Text>
              <Text style={type.meta}>
                {reliability?.away() === "server"
                  ? sentences(t("The server does not answer."), goesOn())
                  : reliability?.away() === "files"
                  ? sentences(t("The server cannot reach its files."), goesOn())
                  : error()}
              </Text>
              <View style={[row, { gap: 8 }]}>
                <Button
                  small
                  primary
                  id="retry-playback"
                  icon="restart"
                  label={t("Try again")}
                  press={() => native ? retry(native) : web?.retry()}
                />
                <Button small label={t("Close player")} press={stop} />
              </View>
            </View>
          )
          : null}
      </View>
      {tooSlow()
        ? (
          <View
            testID="slow-line"
            accessibilityLiveRegion="polite"
            style={[row, {
              alignSelf: "center",
              maxWidth: "92%",
              flexWrap: "wrap",
              gap: 10,
              marginBottom: 12,
              paddingVertical: 8,
              paddingHorizontal: 14,
              ...rounding.card,
              backgroundColor: ink.glass,
              borderWidth: 1,
              borderColor: ink.rule,
            }]}
          >
            <Text style={[type.label, { flexShrink: 1 }]}>
              {t("The connection is too slow for this quality.")}
            </Text>
            {lighter()
              ? (
                <Button
                  small
                  primary
                  id="lower-quality"
                  label={t("Use {label}", { label: lighter()!.label })}
                  press={() => {
                    const option = lighter();
                    stage?.focus();
                    if (option) void remote.setQuality?.(option.id, position);
                  }}
                />
              )
              : null}
            <Button
              small
              id="keep-quality"
              label={lighter() ? t("Keep quality") : t("Close")}
              press={() => {
                stage?.focus();
                reliability?.keepQuality();
              }}
            />
          </View>
        )
        : null}
      {showMarker()
        ? (
          <View
            style={[row, { justifyContent: "flex-end", paddingRight: inset(), paddingBottom: 12 }]}
            accessibilityLiveRegion="polite"
            onFocusIn={() => markerFocus.set(true)}
            onFocusOut={() => markerFocus.set(false)}
          >
            <Button
              primary
              id="skip-marker"
              label={said(skips[marker()!.kind]!)}
              press={() => {
                const m = marker();
                if (!m) return;
                stage?.focus();
                // Credits before a preview lead to the preview, unless previews are skipped too.
                const preview = !skipPreviews() &&
                  remote.source().playback.markers.some((other) =>
                    other.kind === "preview" && other.start_ms >= m.end_ms - 1000
                  );
                if (
                  (m.kind === "preview" || (m.kind === "credits" && !preview)) &&
                  remote.source().up_next.action === "next_episode"
                ) {
                  paused.set(true);
                  remote.update(length(), true);
                  remote.ended();
                } else go(m.end_ms / 1000);
              }}
            />
          </View>
        )
        : null}
      {skipped() && !showMarker() && !menu()
        ? (
          <View
            style={[row, { justifyContent: "flex-end", paddingRight: inset(), paddingBottom: 12 }]}
            accessibilityLiveRegion="polite"
            onFocusIn={() => markerFocus.set(true)}
            onFocusOut={() => markerFocus.set(false)}
          >
            <Button
              id="watch-marker"
              icon="restart"
              label={said(watches[skipped()!.kind]!)}
              press={() => {
                const m = skipped();
                forgetSkip();
                stage?.focus();
                if (m) go(m.start_ms / 1000);
              }}
            />
          </View>
        )
        : null}
      {upNext()
        ? (
          <ServerUpNext
            remote={remote}
            item={upNextItem()}
            waiting={!!error?.()}
            focus={nextFocus.set}
            restoreFocus={() => stage?.focus()}
          />
        )
        : null}

      {handheld()
        ? (
          <>
            {taps.mark()}
            {(native || web) && !error?.() && !reliability?.recovering() && !taps.jumping()
              ? <PhoneTransport chrome={chrome()} jump={(seconds) => go(position() + seconds)} />
              : null}
          </>
        )
        : null}
      <View
        style={[chrome(), {
          ...sideInsets(inset()),
          paddingBottom: handheld() ? low() ? 2 : 8 : 18,
        }]}
        // Clicks on the timeline and between the buttons must not reach the
        // picture, where a click pauses.
        focusable={false}
        onPress={() => {}}
        onLayout={(e) => footerHeight.set(e.bounds.size.height)}
        onFocusIn={() => bottomFocus.set(true)}
        onFocusOut={() => bottomFocus.set(false)}
      >
        <View style={[row, { height: 44 }]}>
          <VideoTimeline
            session={native}
            fileId={remote.source().file_id}
            duration={length()}
            move={(seconds) => go(seconds, true)}
            offset={remote.source().offset}
            total={remote.source().total}
          />
        </View>
        <View
          style={[row, {
            gap: compact() ? 2 : 10,
            justifyContent: "space-between",
            flexWrap: "wrap",
          }]}
        >
          <View style={[row, { gap: compact() ? 2 : 10 }]}>
            {remote.source().previous
              ? (
                <Circle
                  id="previous-episode"
                  label={t("Previous episode")}
                  icon="prev"
                  disabled={remote.busy()}
                  press={() => void remote.previous?.()}
                />
              )
              : null}
            {handheld() ? null : <Play />}
            {remote.source().up_next.action === "next_episode"
              ? (
                <Circle
                  id="next-episode"
                  label={remote.source().up_next.item?.kind === "movie"
                    ? t("Next title")
                    : t("Next episode")}
                  icon="next"
                  disabled={remote.busy()}
                  press={() => void remote.next(false)}
                />
              )
              : null}
            {handheld() ? null : (
              <>
                <Button label="−10 s" small press={() => go(position() - 10)} />
                <Button label="+10 s" small press={() => go(position() + 10)} />
              </>
            )}
            {queue().length > 1 ? <Skip by={1} /> : null}
          </View>
          <View style={[row, { gap: compact() ? 2 : 10, marginLeft: "auto" }]}>
            <View
              style={[row, { gap: 2 }]}
              onWheel={(e) => changeVolume(-e.delta.y * (e.deltaMode === "lines" ? 0.05 : 0.004))}
            >
              <Circle
                id="video-mute"
                label={muted() ? t("Unmute") : t("Mute")}
                icon={muted() || !volume() ? "mute" : "volume"}
                selected={muted()}
                press={toggleMute}
              />
              {compact() || tv() ? null : (
                <VolumeSlider
                  value={muted() ? 0 : volume()}
                  width={84}
                  change={(value) => {
                    muted.set(false);
                    volume.set(value);
                  }}
                />
              )}
            </View>
            <Circle
              id="cast"
              label={castShown() ? t("Hide who is on screen") : t("Who is on screen?")}
              icon="users"
              selected={castShown()}
              press={() => {
                stats.set(false);
                statsFocus.set(false);
                castShown.update((v) => !v);
              }}
            />
            <Circle
              id="stats"
              label={stats() ? t("Hide statistics") : t("Show statistics")}
              icon="info"
              selected={stats()}
              press={() => {
                statsFocus.set(false);
                castShown.set(false);
                stats.update((v) => !v);
              }}
            />
            {inParty() ? null : (
              <VideoMenu
                id="video-speed"
                label={t("Playback speed, {rate}", { rate: speedLabel(rate()) })}
                value={speedLabel(rate())}
                placement="top"
                open={menu() === "speed"}
                toggle={(open) => setMenu("speed", open)}
                items={videoRates.map((value) => ({
                  id: String(value),
                  label: speedLabel(value),
                  checked: rate() === value,
                }))}
                select={(id) => rate.set(Number(id))}
              />
            )}
            {!inParty() && versions().length > 1
              ? (
                <VideoMenu
                  id="video-version"
                  label={t("Play version")}
                  value={capitals(t("Version"))}
                  placement="top"
                  open={menu() === "version"}
                  toggle={(open) => setMenu("version", open)}
                  items={versions().map((v) => ({
                    id: v.file_id,
                    label: versionLabel(v),
                    checked: v.selected,
                  }))}
                  select={(id) => {
                    if (!versions().find((v) => v.file_id === id)?.selected) {
                      discardNext(remote.source().playback.id);
                      void remote.playVersion(id);
                    }
                  }}
                />
              )
              : null}
            {audioCount()
              ? (
                <Circle
                  id="audio"
                  label={t("Audio")}
                  icon="audio"
                  node={(v) => {
                    audioButton = v;
                  }}
                  press={() => menu.set("audio")}
                />
              )
              : null}
            <Circle
              id="captions"
              label={t("Subtitles")}
              icon="captions"
              selected={captioned()}
              node={(v) => {
                captionButton = v;
              }}
              press={() => menu.set("captions")}
            />
            {watchOffered.data()?.watch
              ? (
                <Tap
                  id="video-ask-heya"
                  label={t("Ask Heya")}
                  tip
                  selected={watchOpen()}
                  node={(node) => watchButton = node}
                  style={[center, { width: 44, height: 44, borderRadius: radius.round }]}
                  press={() => {
                    if (untracked(watchOpen)) return closeWatch();
                    menu.set(null);
                    castShown.set(false);
                    stats.set(false);
                    watchPlayback.set(untracked(() => remote.source().playback.id));
                    watchPause(untracked(pauseWhileAsking));
                  }}
                >
                  <AssistantMark id="video-assistant-flow" moves={watchOpen()} />
                </Tap>
              )
              : null}
            <PartyButton place={() => position() * 1000} opened={partyOpen.set} />
            {win
              ? (
                <Circle
                  id="fullscreen"
                  label={full() ? t("Exit full screen") : t("Full screen")}
                  icon="expand"
                  selected={full()}
                  press={toggleFull}
                />
              )
              : null}
          </View>
        </View>
      </View>
      <FilmChat
        place={() => position() * 1000}
        controls={controls()}
        lift={(chromeVisible() ? footerHeight() : 0) + (showMarker() || skipped() ? 58 : 0)}
        writing={writing()}
        write={writing.set}
        back={() => stage?.focus()}
      />
      {watchOpen() && watchOffered.data()?.watch
        ? (
          <WatchAssistant
            playback={watchPlayback()!}
            position={position}
            height={height()}
            sheet={handheld()}
            above={footerHeight() + (captioned() ? 82 : 14)}
            close={closeWatch}
            pause={watchPause}
            later={p.later}
            saved={p.saved}
          />
        )
        : null}
      {castShown() && chromeVisible()
        ? (
          <OnScreenPanel
            item={playing()}
            file={remote.source().file_id}
            chrome={chrome}
            below={footerHeight}
          />
        )
        : null}
      {stats()
        ? (
          <Stats
            session={native?.id ?? null}
            nativeStats={native?.liveStats()}
            rate={rate()}
            web={!!web}
            webDimensions={web?.dimensions()}
            server={{ plan: remote.source().playback.plan, summary: remote.source().summary }}
            recovery={reliability?.recovery()}
            duration={length()}
            focus={statsFocus.set}
            close={() => {
              statsFocus.set(false);
              stats.set(false);
            }}
          />
        )
        : null}
      {menu() === "audio"
        ? (
          <TrackPanel title={t("Audio")} anchor={audioButton} close={closeMenu}>
            <Scroll
              style={{ flexShrink: 1 }}
              contentStyle={{ gap: 4 }}
              keyboardShouldPersistTaps="handled"
            >
              <ServerAudioTracks remote={remote} close={closeMenu} />
            </Scroll>
            {native
              ? (
                <Timing
                  name="audio"
                  label={t("Audio timing")}
                  steps={[0.05]}
                  value={audioDelay()}
                  choose={(audio) => setTiming({ audio })}
                />
              )
              : null}
          </TrackPanel>
        )
        : null}
      {menu() === "captions"
        ? (
          <TrackPanel title={t("Subtitles")} anchor={captionButton} close={closeMenu}>
            <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              <ServerSubtitleTracks remote={remote} close={closeMenu} />
            </Scroll>
            {/* Keep the menu open so the viewer can compare the choices. */}
            <SubtitleChoice
              name="size"
              choices={subtitleSizes}
              value={subtitleSize()}
              choose={subtitleSize.set}
            />
            {plainSubtitles()
              ? (
                <SubtitleChoice
                  name="style"
                  choices={subtitleStyles}
                  value={shownSubtitleStyle()}
                  choose={subtitleStyle.set}
                />
              )
              : null}
            {native
              ? (
                <Timing
                  name="subtitle"
                  label={t("Subtitle timing")}
                  steps={[0.1, 1]}
                  value={subtitleDelay()}
                  choose={(subtitle) => setTiming({ subtitle })}
                />
              )
              : null}
          </TrackPanel>
        )
        : null}
    </View>
  );
}

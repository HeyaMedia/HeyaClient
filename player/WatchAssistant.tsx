import {
  cleanup,
  computed,
  Scroll,
  signal,
  Storage,
  Text,
  untracked,
  View,
  type ViewRef,
} from "nsh";
import { t } from "../i18n";
import { fromServer } from "../i18n/server";
import {
  question,
  running,
  stopAnswer,
  type WatchAnswer,
  type WatchIntent,
  watchOptions,
  type WatchPerson,
  watchTurns,
} from "../api/assistant";
import { live } from "../api/live";
import { ArtView, Button, Circle, Tap } from "../components/Controls";
import { initials } from "../components/Details";
import { onEscape } from "../components/Escape";
import { PanelHead, panelSurface } from "../components/Panel";
import { PhoneSheet } from "../components/PhoneSheet";
import { Knob } from "../pages/settings/controls";
import { Line } from "../shell/AssistantLine";
import { focusTarget } from "../shell/focus";
import {
  center,
  handheld,
  ink,
  inset,
  pane,
  radius,
  ring,
  rounding,
  row,
  tv,
  type,
} from "../theme";

const pauseKey = "heya.video.pause-while-asking";
export const pauseWhileAsking = signal(false);
let readingPause = false;
let changedPause = false;
const dialogueChoice = signal<{ playback: string; allowed: boolean } | undefined>();

export function readWatchPause() {
  if (readingPause) return;
  readingPause = true;
  void Storage.getItem(pauseKey).then((value) => {
    if (!changedPause) pauseWhileAsking.set(value === "1");
  }).catch(() => undefined);
}

function keepWatchPause(on: boolean) {
  changedPause = true;
  pauseWhileAsking.set(on);
  void Storage.setItem(pauseKey, on ? "1" : "0").catch(() => undefined);
}

const labels: Record<WatchIntent, () => string> = {
  scene: () => t("Who is in this scene?"),
  about: () => t("What is it about?"),
  dialogue: () => t("What did they just say?"),
  catch_up: () => t("What have I missed?"),
  known_from: () => t("Where do I know them from?"),
  locations: () => t("Where was this filmed?"),
  ending: () => t("Tell me the ending"),
};

function SwitchRow(p: { id: string; name: string; on: boolean; change: () => void }) {
  const target = focusTarget();
  return (
    <View
      {...target}
      testID={p.id}
      role="switch"
      accessibilityLabel={p.name}
      accessibilityState={{ checked: p.on }}
      focusable
      onPress={p.change}
      focusVisibleStyle={ring()}
      style={[row, { justifyContent: "space-between", gap: 12, minHeight: 44 }]}
    >
      <Text style={[type.label, { flex: 1 }]}>{p.name}</Text>
      <Knob on={p.on} />
    </View>
  );
}

export function WatchAssistant(p: {
  playback: string;
  position: () => number;
  above: number;
  height: number;
  sheet: boolean;
  close: () => void;
  pause: (on: boolean) => void;
  later: (person: WatchPerson) => void;
  saved: (id: string) => boolean;
}) {
  const options = live(() => watchOptions(p.playback));
  const settings = signal(false);
  const dialoguePermission = () => {
    const saved = dialogueChoice();
    return saved?.playback === p.playback ? saved.allowed : undefined;
  };
  const chooseDialogue = (allowed: boolean) =>
    dialogueChoice.set({ playback: p.playback, allowed });
  const text = signal("");
  let field: ViewRef | undefined;
  const title = () => {
    const data = options.data();
    const episode = data?.season != null && data.episode != null
      ? t("Season {season}, Episode {episode}", { season: data.season, episode: data.episode })
      : undefined;
    return [data?.series, data?.title, episode].filter(Boolean).join(" · ");
  };
  const busy = computed(() => running()?.playback === p.playback);
  const latest = computed(() => watchTurns(p.playback).at(-1));
  const answer = computed(() => latest()?.parts.find((part) => part.kind === "watch")?.result);
  const ask = (
    said: string,
    choice?: WatchIntent,
    confirm?: string,
    position = Math.max(0, Math.floor(p.position() * 1000)),
  ) => {
    if (!said.trim() || untracked(running)) return;
    const understood = choice ??
      (Object.keys(labels) as WatchIntent[]).find((key) =>
        labels[key]().toLocaleLowerCase().replace(/[?.!]$/u, "") ===
          said.trim().toLocaleLowerCase().replace(/[?.!]$/u, "")
      );
    text.set("");
    void question(said, {
      playback_id: p.playback,
      position_ms: position,
      intent: understood,
      share_dialogue: untracked(dialoguePermission) === true,
      confirm_ending: confirm,
    });
  };
  const permission = () =>
    answer()?.status === "recap_permission" ||
    answer()?.status === "dialogue_permission";
  const privacy = () =>
    t("The AI provider can read your question and up to five minutes of earlier subtitles.");
  const allowAndRetry = () => {
    if (untracked(running)) return;
    const retry = untracked(latest);
    chooseDialogue(true);
    if (retry?.watch) {
      ask(retry.question, retry.watch.intent ?? undefined, undefined, retry.watch.position_ms);
    }
  };
  const gear = (
    <Circle
      id="watch-settings"
      label={t("Settings")}
      icon="settings"
      size={16}
      selected={settings()}
      press={() => settings.update((open) => !open)}
    />
  );
  onEscape(() => settings() ? settings.set(false) : p.close());
  cleanup(() => {
    if (untracked(running)?.playback === p.playback) stopAnswer();
  });
  const hasSubtitles = () => options.data()?.questions.includes("catch_up");
  const choices = () => (
    <Each of={options.data()?.questions ?? []} key={(key) => key}>
      {(key) => (
        <Tap
          id={"watch-question-" + key()}
          label={labels[key()]()}
          disabled={!!running()}
          press={() => ask(labels[key()](), key())}
          style={[center, {
            minHeight: handheld() || tv() ? 44 : 36,
            paddingHorizontal: 12,
            flexShrink: 0,
            borderRadius: radius.round,
            backgroundColor: ink.glass,
          }]}
        >
          <Text style={type.label}>{labels[key()]()}</Text>
        </Tap>
      )}
    </Each>
  );
  const cards = (
    <View style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 7 }}>
      {p.sheet && title() ? <Text style={type.label}>{title()}</Text> : null}
      {settings()
        ? (
          <>
            <SwitchRow
              id="watch-pause"
              name={t("Pause while I ask")}
              on={pauseWhileAsking()}
              change={() => {
                const on = !untracked(pauseWhileAsking);
                keepWatchPause(on);
                p.pause(on);
              }}
            />
            {hasSubtitles()
              ? (
                <View style={{ gap: 3 }}>
                  <SwitchRow
                    id="watch-share"
                    name={t("Share subtitles for answers")}
                    on={dialoguePermission() === true}
                    change={() => chooseDialogue(untracked(dialoguePermission) !== true)}
                  />
                  <Text style={type.meta}>{privacy()}</Text>
                </View>
              )
              : null}
          </>
        )
        : (
          <>
            {latest()?.question
              ? (
                <View
                  testID="watch-answer"
                  style={{ gap: 7, ...rounding.button, backgroundColor: ink.ghost, padding: 12 }}
                >
                  <Text style={type.label}>{latest()?.question}</Text>
                  {answer()
                    ? (
                      <Result
                        value={answer()!}
                        later={p.later}
                        saved={p.saved}
                        confirm={() => ask(labels.ending(), "ending", latest()?.answer)}
                      />
                    )
                    : (
                      <Text style={type.meta}>
                        {latest()?.state === "failed"
                          ? t("Could not answer this question.")
                          : latest()?.state === "stopped"
                          ? t("Stopped")
                          : t("Looking…")}
                      </Text>
                    )}
                  {permission() && dialoguePermission() === undefined
                    ? (
                      <View style={{ gap: 4 }}>
                        <Text style={type.meta}>{privacy()}</Text>
                        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                          <Button
                            id="watch-share-allow"
                            small
                            label={t("Allow")}
                            disabled={busy()}
                            press={allowAndRetry}
                          />
                          <Button
                            id="watch-share-dismiss"
                            small
                            quiet
                            label={t("Not now")}
                            press={() => chooseDialogue(false)}
                          />
                        </View>
                      </View>
                    )
                    : answer()?.status === "dialogue_permission"
                    ? <Text style={type.meta}>{t("Share subtitles for answers")}</Text>
                    : null}
                </View>
              )
              : null}
            {options.error()
              ? <Text style={type.meta}>{t("Could not load this video’s questions.")}</Text>
              : null}
            {options.data()
              ? latest()
                ? (
                  <Scroll
                    testID="watch-question-row"
                    horizontal
                    scrollbar={false}
                    style={{ flexShrink: 0 }}
                    contentStyle={{ flexDirection: "row", gap: 5 }}
                  >
                    {choices()}
                  </Scroll>
                )
                : <View style={[row, { gap: 4, flexWrap: "wrap" }]}>{choices()}</View>
              : !options.error()
              ? <Text style={type.meta}>{t("Loading…")}</Text>
              : null}
          </>
        )}
    </View>
  );
  const input = (
    <View style={{ paddingHorizontal: 16, paddingBottom: 14, paddingTop: 4 }}>
      <Line
        id="watch-input"
        label={t("Your question")}
        placeholder={t("Ask something")}
        value={text()}
        change={text.set}
        send={() => ask(untracked(text))}
        stop={busy() ? stopAnswer : undefined}
        node={(node) => {
          field = node;
          if (!p.sheet && !untracked(tv)) queueMicrotask(() => field?.focus());
        }}
      />
    </View>
  );
  if (p.sheet) {
    return (
      <PhoneSheet
        label={t("Ask Heya")}
        title={t("Ask Heya")}
        closeId="watch-close"
        close={p.close}
        actions={gear}
      >
        <Scroll style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled">
          {cards}
        </Scroll>
        {!settings() ? input : null}
      </PhoneSheet>
    );
  }
  return (
    <View
      testID="watch-panel"
      style={[
        panelSurface(430),
        pane("panel"),
        {
          position: "absolute",
          bottom: p.above,
          right: inset(),
          overflow: "hidden",
          maxHeight: Math.max(195, p.height - p.above - 52),
        },
      ]}
    >
      <PanelHead title={t("Ask Heya")} line={title() || undefined}>
        {gear}
        <Circle
          id="watch-close"
          icon="close"
          size={16}
          label={t("Close")}
          press={p.close}
          node={(node) => {
            if (untracked(tv)) queueMicrotask(() => node.focus());
          }}
        />
      </PanelHead>
      <Scroll
        style={{ flexShrink: 1 }}
        contentStyle={{ flexGrow: 0 }}
        keyboardShouldPersistTaps="handled"
      >
        {cards}
      </Scroll>
      {!settings() ? input : null}
    </View>
  );
}

function Result(p: {
  value: WatchAnswer;
  confirm: () => void;
  later: (person: WatchPerson) => void;
  saved: (id: string) => boolean;
}) {
  const message = () => {
    switch (p.value.status) {
      case "scene_learning":
        return t("Heya is still learning the faces.");
      case "scene_unknown":
        return p.value.people?.length
          ? t("Heya hasn’t recognized anyone in this scene yet. Here’s the cast.")
          : t("Heya hasn’t recognized anyone in this scene yet.");
      case "role_unknown":
        return t("Heya doesn’t know who plays that role.");
      case "book":
        return t("Based on");
      case "book_unknown":
        return t("Heya doesn’t know what book this is based on.");
      case "dialogue_insufficient":
        return t("The dialogue so far doesn’t answer this question.");
      case "answer_unavailable":
        return t("Could not answer this question.");
      case "dialogue_unknown":
        return t("There are no readable subtitles for this part.");
      case "locations_unknown":
        return t("Heya doesn’t know where this was filmed.");
      case "ending_unavailable":
        return t("Heya doesn’t have an ending for this title.");
      case "ending_details":
        return t("This description may reveal the ending.");
      case "confirm_ending":
        return t("Show information that may reveal the ending?");
      case "recap_permission":
      case "catch_up":
        return t("From the last five minutes of dialogue");
      case "topics":
        return t("Try one of the suggested questions.");
    }
  };
  return (
    <View style={{ gap: 7 }}>
      {message() ? <Text style={type.meta}>{message()}</Text> : null}
      {p.value.title
        ? <Text style={type.body}>{[p.value.title, p.value.year].filter(Boolean).join(" · ")}</Text>
        : null}
      {p.value.lines?.length
        ? (
          <Text style={type.body}>
            {p.value.lines.map((line) => p.value.status === "about" ? fromServer(line) : line).join(
              p.value.status === "about" || p.value.status === "locations" ? ", " : "\n",
            )}
          </Text>
        )
        : null}
      {p.value.status === "confirm_ending"
        ? <Button id="watch-confirm-ending" small label={t("Show the ending")} press={p.confirm} />
        : null}
      {p.value.status === "scene_learning" && p.value.people?.length
        ? <Text style={type.label}>{t("Cast")}</Text>
        : null}
      <Each of={p.value.people ?? []} key={(one) => one.id}>
        {(one) => (
          <View style={[row, { gap: 8, minHeight: 44 }]}>
            <View
              style={[center, {
                width: 36,
                height: 36,
                borderRadius: 18,
                overflow: "hidden",
                backgroundColor: ink.raised,
              }]}
            >
              {one().photo
                ? <ArtView src={one().photo ?? undefined} position="50% 20%" />
                : <Text style={[type.meta, { color: ink.muted }]}>{initials(one().name)}</Text>}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={type.label}>{one().name}</Text>
              {one().role ? <Text style={type.meta}>{one().role}</Text> : null}
              {one().titles?.length
                ? (
                  <Text style={type.meta}>
                    {one().titles?.map((title) => title.title).join(", ")}
                  </Text>
                )
                : null}
            </View>
            <Tap
              id={"watch-later-" + one().id}
              label={t("Look at {name} later", { name: one().name })}
              selected={p.saved(one().id)}
              disabled={p.saved(one().id)}
              press={() => p.later(one())}
              style={[center, fillLater, { minWidth: 44, minHeight: 44 }]}
            >
              <Text style={type.meta}>
                {p.saved(one().id) ? t("Saved") : t("Look at this later")}
              </Text>
            </Tap>
          </View>
        )}
      </Each>
    </View>
  );
}

const fillLater = { paddingHorizontal: 6, ...rounding.button };

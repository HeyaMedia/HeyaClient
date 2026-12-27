// The assistant: a button in the top bar and its panel, which answers questions about the library.
// It shows only where an administrator allowed AI and the account did not turn it off.
import {
  computed,
  effect,
  Scroll,
  type ScrollRef,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  windowSize,
} from "nsh";
import { Input, Popover } from "nsh/base";
import { capitals, later, plural, said, t } from "../i18n";
import { accountAi } from "../api/ai";
import { aiTrouble } from "../api/aiTrouble";
import {
  assistantOpen,
  newConversation,
  question,
  running,
  stopAnswer,
  type Turn,
  turns,
} from "../api/assistant";
import { signedIn } from "../api/client";
import type { AssistantPart } from "../api/events";
import { live } from "../api/live";
import { saveSongs } from "../components/Cards";
import { Button, Circle, iconTip, menuRing, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { start } from "../store";
import {
  center,
  eases,
  ink,
  pane,
  popupGlass,
  radius,
  rounding,
  row,
  slab,
  type,
  width,
} from "../theme";
import { Found, found } from "./AssistantHits";
import { FindTitle } from "./AssistantTitles";
import { enterPage } from "./focus";

export function AssistantButton() {
  return <>{signedIn() ? <Offered /> : null}</>;
}

const tabs = [
  { task: "assistant", name: later("Ask") },
  { task: "titles", name: later("Which movie was it?") },
];
const tab = signal("assistant");

function Offered() {
  const state = live(() => accountAi());
  const tasks = computed(() => {
    const now = state.data();
    return now?.on && now.state === "ready" ? now.tasks ?? [] : [];
  });
  const offered = computed(() => tabs.filter(({ task }) => tasks().includes(task)));
  const some = computed(() => offered().length > 0);
  // Not a fragment: the condition around it would then build this anew after each answer, which
  // asks again, without end.
  return <View>{some() ? <Panel tabs={offered()} /> : null}</View>;
}

function Panel(p: { tabs: typeof tabs }) {
  const tip = iconTip(() => t("Ask Heya"));
  const focus = menuRing();
  let field: ViewRef | undefined;
  const chosen = computed(() => p.tabs.some(({ task }) => task === tab()) ? tab() : p.tabs[0].task);
  const several = computed(() => p.tabs.length > 1);
  const leave = (open: () => void) => {
    assistantOpen.set(false);
    enterPage(open);
  };
  return (
    <Popover
      testID="assistant"
      accessibilityLabel={t("Ask Heya")}
      tooltip={assistantOpen() ? undefined : tip.tooltip()}
      onFocusIn={() => {
        tip.focus();
        focus.focus();
      }}
      onFocusOut={() => {
        tip.blur();
        focus.blur();
      }}
      hoverStyle={{ backgroundColor: ink.hover }}
      style={[eases(), { flexShrink: 0, borderRadius: radius.round }]}
      open={assistantOpen()}
      onOpenChange={(event) => assistantOpen.set(event.open)}
      onOpen={() => field?.focus()}
      placement="bottom"
      align="end"
      offset={8}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={{
        width: Math.min(470, Math.max(260, width() - 24)),
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        ...pane("panel", true),
      }}
      trigger={
        <View
          testID="assistant-button"
          style={[center, {
            width: 44,
            height: 44,
            borderRadius: radius.round,
            backgroundColor: assistantOpen() ? ink.selected : ink.clear,
          }, focus.style()]}
        >
          <Icon
            name="autopilot"
            size={21}
            color={assistantOpen() || running() ? ink.accent : ink.text}
          />
        </View>
      }
    >
      <View testID="assistant-panel" style={{ padding: 18, gap: 14 }}>
        <View style={[row, { gap: 8, minHeight: 34 }]}>
          <Text style={[type.title, { flex: 1, fontSize: 18 }]}>{t("Ask Heya")}</Text>
          {chosen() === "assistant" && turns().length
            ? (
              <Button
                small
                quiet
                id="assistant-new"
                label={t("New conversation")}
                press={() => {
                  newConversation();
                  field?.focus();
                }}
              />
            )
            : null}
          <Circle
            id="assistant-close"
            icon="close"
            size={16}
            label={t("Close")}
            press={() => assistantOpen.set(false)}
          />
        </View>
        {several()
          ? (
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              <Each of={p.tabs} key={(one) => one.task}>
                {(one) => (
                  <Tap
                    id={"assistant-tab-" + one().task}
                    label={said(one().name)}
                    selected={chosen() === one().task}
                    press={() => tab.set(one().task)}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 8,
                      ...rounding.button,
                      backgroundColor: chosen() === one().task ? ink.selected : ink.clear,
                    }}
                  >
                    <Text
                      style={[type.label, {
                        fontSize: 13,
                        color: chosen() === one().task ? ink.accent : ink.secondary,
                      }]}
                    >
                      {said(one().name)}
                    </Text>
                  </Tap>
                )}
              </Each>
            </View>
          )
          : null}
        {chosen() === "titles"
          ? <FindTitle leave={leave} node={(node) => (field = node)} />
          : <Conversation leave={leave} node={(node) => (field = node)} />}
      </View>
    </Popover>
  );
}

/** The line to write in, with one button at its end. */
export function Line(p: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  change: (text: string) => void;
  send: () => void;
  /** While something runs, the button ends it. */
  stop?: () => void;
  node: (node: ViewRef) => void;
}) {
  return (
    <View
      style={[row, {
        gap: 2,
        minHeight: 46,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: radius.round,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.ghost,
      }]}
    >
      <Input
        testID={p.id}
        accessibilityLabel={p.label}
        placeholder={p.placeholder}
        value={p.value}
        ref={p.node}
        onChange={(e) => p.change(e.value.slice(0, 2000))}
        onSubmit={() => p.send()}
        submitBehavior="submit"
        style={{
          flex: 1,
          height: 40,
          fontSize: 14.5,
          color: ink.text,
          caretColor: ink.accent,
          placeholderColor: ink.muted,
        }}
      />
      {p.stop
        ? (
          <Circle
            id={p.id + "-stop"}
            icon="close"
            size={16}
            filled
            label={t("Stop")}
            press={p.stop}
          />
        )
        : (
          <Circle
            id={p.id + "-send"}
            icon="right"
            size={18}
            filled
            disabled={!p.value.trim()}
            label={t("Send")}
            press={p.send}
          />
        )}
    </View>
  );
}

const ideas = [
  later("Make me two hours of 90s trance that gets calmer towards the end"),
  later("What can I watch in an hour and a half that is funny?"),
  later("Which albums have I not played for a long time?"),
  later("Songs that sound like the one I play most"),
];

type Leave = (open: () => void) => void;
function Conversation(p: { leave: Leave; node: (node: ViewRef) => void }) {
  const text = signal("");
  let list: ScrollRef | undefined;
  // It follows the answer only while its end is in sight.
  let atEnd = true;
  const follow = () =>
    setTimeout(() => {
      if (atEnd) list?.scrollTo({ y: 1e6, animated: false });
    }, 30);
  effect(() => {
    turns();
    follow();
  });
  const empty = computed(() => !turns().length);
  const busy = computed(() => !!running());
  const send = (said: string) => {
    if (!said.trim() || untracked(busy)) return;
    atEnd = true;
    text.set("");
    void question(said);
  };
  return (
    <>
      {empty()
        ? (
          <View style={{ gap: 8 }}>
            <Text style={[type.meta, { lineHeight: 19 }]}>
              {t("Ask about your movies, shows and music, or let Heya make a playlist.")}
            </Text>
            <Each of={ideas}>
              {(idea, at) => (
                <Tap
                  id={"assistant-idea-" + at()}
                  label={said(idea())}
                  press={() => send(said(idea()))}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 11,
                    ...rounding.button,
                    backgroundColor: ink.surface,
                    ...slab(),
                  }}
                >
                  <Text style={[type.body, { fontSize: 13.5 }]}>{said(idea())}</Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : (
          <Scroll
            testID="assistant-turns"
            ref={(node) => {
              list = node;
              follow();
            }}
            style={{ maxHeight: Math.max(180, windowSize().height - 330) }}
            contentStyle={{ gap: 20, paddingHorizontal: 2, paddingBottom: 4 }}
            onScroll={(e) => {
              atEnd = e.offset.y + e.size.height >= e.contentSize.height - 40;
            }}
          >
            <Each of={turns()} key={(turn) => String(turn.id)}>
              {(turn) => <Answer turn={turn()} leave={p.leave} />}
            </Each>
          </Scroll>
        )}
      <Line
        id="assistant-text"
        label={t("Your question")}
        placeholder={t("Ask something")}
        value={text()}
        change={(value) => text.set(value)}
        send={() => send(untracked(text))}
        stop={busy() ? stopAnswer : undefined}
        node={p.node}
      />
      <Text style={[type.meta, { fontSize: 11.5, color: ink.muted }]}>
        {t("AI makes mistakes. Your question goes to the AI provider of this server.")}
      </Text>
    </>
  );
}

type Block =
  | { kind: "text"; text: string }
  | Extract<AssistantPart, { kind: "found" | "proposal" }>;
/** The pieces of text as one, and what lies between them. */
function blocksOf(parts: AssistantPart[]): Block[] {
  const blocks: Block[] = [];
  for (const part of parts) {
    const last = blocks.at(-1);
    if (part.kind === "text") {
      if (last?.kind === "text") {
        blocks[blocks.length - 1] = { ...last, text: last.text + part.text };
      } else if (part.text) blocks.push(part);
    } else if (part.kind === "found" ? part.items.length : part.kind === "proposal") {
      blocks.push(part as Block);
    }
  }
  return blocks;
}

function Answer(p: { turn: Turn; leave: Leave }) {
  const blocks = computed(() => blocksOf(p.turn.parts));
  const source = {
    get name() {
      return untracked(() => p.turn.question);
    },
    open: () => assistantOpen.set(true),
  };
  const runs = computed(() => p.turn.state === "running");
  const looking = computed(() => p.turn.parts.at(-1)?.kind === "looking");
  const failed = computed(() => p.turn.state === "failed");
  return (
    <View style={{ gap: 11 }}>
      <View
        style={{
          alignSelf: "flex-end",
          maxWidth: "88%",
          paddingHorizontal: 13,
          paddingVertical: 9,
          ...rounding.button,
          backgroundColor: ink.selected,
        }}
      >
        <Text style={[type.body, { fontSize: 14, color: ink.text, userSelect: "text" }]}>
          {p.turn.question}
        </Text>
      </View>
      <View accessibilityLiveRegion="polite" style={{ gap: 11 }}>
        <Each of={blocks()} key={(block, at) => at + block.kind}>
          {(block) => {
            const it = untracked(block);
            if (it.kind === "found") {
              return <Found items={it.items} source={source} leave={p.leave} />;
            }
            if (it.kind === "proposal") return <Proposal it={it} leave={p.leave} />;
            return (
              <Text
                style={[type.body, {
                  fontSize: 14,
                  lineHeight: 21,
                  color: ink.text,
                  userSelect: "text",
                }]}
              >
                {(block() as Extract<Block, { kind: "text" }>).text.trim()}
              </Text>
            );
          }}
        </Each>
      </View>
      {runs()
        ? (
          <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
            {capitals(looking() ? t("Looking in your library…") : t("Thinking…"))}
          </Text>
        )
        : p.turn.state === "stopped"
        ? <Text style={type.meta}>{t("Stopped.")}</Text>
        : null}
      {failed()
        ? (
          <View style={[row, { gap: 10, alignItems: "flex-start" }]}>
            <Icon name="info" size={16} color={ink.poor} />
            <Text testID="assistant-error" style={[type.meta, { flex: 1, color: ink.text }]}>
              {aiTrouble(p.turn.code)}
            </Text>
          </View>
        )
        : null}
    </View>
  );
}

/** A playlist that is only an idea until somebody saves it. */
function Proposal(p: { it: Extract<AssistantPart, { kind: "proposal" }>; leave: Leave }) {
  const { it } = p;
  const { songs, state } = found(it.song_ids);
  const saved = signal<"" | "saving" | "saved">("");
  const problem = signal("");
  const first = computed(() => songs().slice(0, 4));
  const more = computed(() => songs().length - first().length);
  const source = { name: it.name, open: () => assistantOpen.set(true) };
  const save = async () => {
    saved.set("saving");
    problem.set("");
    const failed = await saveSongs(it.name, untracked(songs), () => assistantOpen.set(false));
    problem.set(failed ? failed.text : "");
    saved.set(failed ? "" : "saved");
  };
  return (
    <View
      testID="assistant-proposal"
      style={{
        gap: 12,
        padding: 15,
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.surface,
        ...slab(),
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={[type.title, { fontSize: 16 }]}>{it.name}</Text>
        <Text style={type.meta}>
          {state() === "loading"
            ? t("Loading songs…")
            : state() === "ready"
            ? plural(songs().length, "{n} song", "{n} songs")
            : state()}
        </Text>
        {it.why ? <Text style={[type.meta, { lineHeight: 19 }]}>{it.why}</Text> : null}
      </View>
      <View style={{ marginHorizontal: -8 }}>
        <Each of={first()} key={(song) => song.id}>
          {(song, at) => (
            <TrackLine
              title={song().title}
              artist={song().artist?.title ?? ""}
              press={() => start(untracked(songs), at(), true, { source })}
            />
          )}
        </Each>
        {more() > 0
          ? (
            <Text style={[type.meta, { paddingHorizontal: 8, paddingTop: 6 }]}>
              {plural(more(), "and {n} more song", "and {n} more songs")}
            </Text>
          )
          : null}
      </View>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          small
          primary
          id="proposal-play"
          icon="play"
          label={t("Play")}
          disabled={!songs().length}
          press={() => start(untracked(songs), 0, true, { source })}
        />
        <Button
          small
          id="proposal-save"
          icon={saved() === "saved" ? "check" : "plus"}
          label={saved() === "saved" ? t("Saved") : t("Save as playlist")}
          disabled={!songs().length || saved() !== ""}
          press={() => void save()}
        />
      </View>
      {problem() ? <Text style={[type.meta, { color: ink.poor }]}>{problem()}</Text> : null}
    </View>
  );
}

function TrackLine(p: { title: string; artist: string; press: () => void }) {
  return (
    <Tap
      label={t("Play {title}", { title: p.title })}
      press={p.press}
      style={[row, { gap: 10, paddingHorizontal: 8, paddingVertical: 6, ...rounding.button }]}
    >
      <Text
        style={[type.body, { flexShrink: 1, fontSize: 13.5, color: ink.text, numberOfLines: 1 }]}
      >
        {p.title}
      </Text>
      <Text style={[type.meta, { flex: 1, minWidth: 60, numberOfLines: 1 }]}>{p.artist}</Text>
    </Tap>
  );
}

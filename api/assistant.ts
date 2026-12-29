// The conversation with the assistant. A question goes out as a request; its answer comes in
// numbered parts over the open connection (api/events.ts). Nothing of it is stored on this
// device, and the server forgets it after an hour.
import { computed, linkedSignal, signal, untracked } from "nsh";
import { failure, request, type Schema, sessionVersion } from "./client";
import { type AssistantEvent, type AssistantPart, onAssistant } from "./events";

/** A question and what came of it. */
export interface Turn {
  id: number;
  question: string;
  playback?: string;
  watch?: Pick<WatchContext, "position_ms" | "intent">;
  /** The server's ID of the answer, once it took the question. */
  answer?: string;
  /** In order and without gaps. */
  parts: AssistantPart[];
  state: "running" | "finished" | "stopped" | "failed";
  /** Why it failed, as a code of the server. */
  code?: string;
}
export type TitleIdea = Schema["FoundTitle"];
type WatchContext = Schema["WatchContext"];
export type WatchAnswer = Schema["WatchAnswer"];
export type WatchPerson = Schema["WatchPerson"];
export type WatchIntent = Schema["WatchQuestion"];
export const watchOptions = (id: string) =>
  request("GET", "/v1/assistant/watch/{id}", { path: { id } });

/** The questions of this conversation, oldest first. Another account starts with none. */
const allTurns = linkedSignal<Turn[]>(() => {
  sessionVersion();
  return [];
});
export const turns = computed(() => allTurns().filter((turn) => !turn.playback));
export const watchTurns = (playback: string) =>
  allTurns().filter((turn) => turn.playback === playback);
export const running = () => allTurns().find((turn) => turn.state === "running");
const watching = linkedSignal<{ playback: string; id: string } | undefined>(() => {
  sessionVersion();
  return undefined;
});
const conversation = linkedSignal<string | undefined>(() => {
  sessionVersion();
  return undefined;
});
let count = 0;
/** Parts by number. An answer can begin before the request for it returned. */
const heard = new Map<string, Map<number, AssistantPart>>();
let lost: ReturnType<typeof setTimeout> | undefined;

const change = (id: number, part: Partial<Turn>) =>
  allTurns.set(untracked(allTurns).map((turn) => turn.id === id ? { ...turn, ...part } : turn));

/** Shows what arrived of an answer, up to the first gap. */
function settle(answer: string) {
  const turn = untracked(allTurns).find((one) => one.answer === answer);
  const known = heard.get(answer);
  if (!turn || !known || turn.state !== "running") return;
  const parts: AssistantPart[] = [];
  for (let n = 1; known.has(n); n++) parts.push(known.get(n)!);
  const last = parts.at(-1);
  const state = last?.kind === "finished" || last?.kind === "stopped" || last?.kind === "failed"
    ? last.kind
    : "running";
  change(turn.id, { parts, state, code: last?.kind === "failed" ? last.code : undefined });
  if (state !== "running") heard.delete(answer);
  // A part that went missing comes with the whole answer.
  else if (known.size > parts.length) lost ??= setTimeout(() => void again(), 1500);
}

/** Reads the running answer as a whole, after the connection missed something. */
async function again() {
  clearTimeout(lost);
  lost = undefined;
  const answer = untracked(running)?.answer;
  if (!answer) return;
  try {
    const { parts } = await request("GET", "/v1/assistant/answers/{id}", { path: { id: answer } });
    const known = heard.get(answer) ?? new Map();
    parts.forEach((part, at) => known.set(at + 1, part));
    heard.set(answer, known);
    settle(answer);
  } catch (e) {
    const turn = untracked(running);
    if (turn?.answer !== answer || failure(e).status !== 404) return;
    change(turn.id, { state: "failed", code: "conversation_gone" });
  }
}

onAssistant((event: AssistantEvent | "missed") => {
  if (event === "missed") return void again();
  const { answer_id, number, part } = event;
  const turn = untracked(running);
  // Another device of the account asked, or the answer ended here already.
  if (!turn || (turn.answer && turn.answer !== answer_id)) return;
  const known = heard.get(answer_id) ?? new Map();
  known.set(number, part);
  heard.set(answer_id, known);
  settle(answer_id);
});

/** Asks a question. One at a time: the server refuses a second one. */
export async function question(text: string, watch?: WatchContext) {
  const said = text.trim();
  if (!said || untracked(running)) return;
  const session = untracked(sessionVersion);
  const id = ++count;
  heard.clear();
  const playback = watch?.playback_id;
  const previous = untracked(allTurns).filter((turn) =>
    !turn.playback || turn.playback === playback
  );
  allTurns.set([
    ...previous,
    {
      id,
      question: said,
      playback,
      watch: watch && { position_ms: watch.position_ms, intent: watch.intent },
      parts: [],
      state: "running",
    },
  ]);
  const conversationId = () => {
    if (!playback) return untracked(conversation);
    const active = untracked(watching);
    return active?.playback === playback ? active.id : undefined;
  };
  const send = () =>
    request("POST", "/v1/assistant/answers", {
      body: { question: said, conversation_id: conversationId(), watch },
    });
  try {
    const told = await send().catch((e) => {
      // The server forgot the conversation. The question starts a new one.
      if (failure(e).code !== "conversation_gone") throw e;
      if (playback) watching.set(undefined);
      else conversation.set(undefined);
      return send();
    });
    if (session !== untracked(sessionVersion)) return;
    const turn = untracked(allTurns).find((one) => one.id === id);
    // Stopped, or cleared, before the server had answered.
    if (turn?.state !== "running") {
      return void request("DELETE", "/v1/assistant/answers/{id}", { path: { id: told.answer_id } })
        .catch(
          () => {},
        );
    }
    if (playback) watching.set({ playback, id: told.conversation_id });
    else conversation.set(told.conversation_id);
    change(id, { answer: told.answer_id });
    settle(told.answer_id);
  } catch (e) {
    if (session !== untracked(sessionVersion)) return;
    const { code } = failure(e);
    change(id, { state: "failed", code });
  }
}

/** Ends the running answer, and what it costs. What arrived stays. */
export function stopAnswer() {
  const turn = untracked(running);
  if (!turn) return;
  change(turn.id, { state: "stopped" });
  if (turn.answer) {
    void request("DELETE", "/v1/assistant/answers/{id}", { path: { id: turn.answer } }).catch(
      () => {},
    );
  }
}

/** Forgets the conversation and starts a new one. */
export function newConversation() {
  if (!untracked(running)?.playback) stopAnswer();
  allTurns.set(untracked(allTurns).filter((turn) => turn.playback));
  conversation.set(undefined);
}

/** What a description fits. Without an ID it is not in the libraries of the account. */
export const titlesFrom = (description: string, signal: AbortSignal) =>
  request("POST", "/v1/assistant/titles", { body: { description }, signal, timeout: 60_000 })
    .then(({ titles }) => titles);

/** The accounts that somebody can choose titles together with. */
export const watchers = () => request("GET", "/v1/assistant/people").then(({ people }) => people);
export type TonightTitle = Schema["TonightTitle"];
export const tonight = (
  body: Schema["TonightWish"],
  signal: AbortSignal,
) =>
  request("POST", "/v1/assistant/tonight", { body, signal, timeout: 60_000 })
    .then(({ titles }) => titles);

/** The story of a show up to the last watched episode. */
export const recap = (show: string, language: string, signal: AbortSignal) =>
  request("POST", "/v1/assistant/recaps", { body: { show, language }, signal, timeout: 60_000 });

/** Whether the panel shows. */
export const assistantOpen = signal(false);

// People, their messages and the field to write one, in the menu and over a film.
import { computed, signal, Text, untracked, View, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import { capitals, t } from "../i18n";
import { ArtView, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { notify } from "../components/Toast";
import { describe } from "../api/client";
import {
  center,
  curve,
  fieldText,
  ink,
  light,
  pane,
  radius,
  row,
  tint,
  type TintName,
  type,
} from "../theme";
import {
  partySource,
  type Person,
  type Reaction,
  reactionPictures,
  reactions,
  room,
  type Said,
  takeMessage,
} from "./state";

const colors: TintName[] = [
  "loudness",
  "artwork",
  "scans",
  "books",
  "matching",
  "tv",
  "anime",
  "music",
];
// Colors go round in the order people are seen first, so nobody changes theirs.
const given = new Map<string, TintName>();
export function personColor(id: string) {
  let name = given.get(id);
  if (!name) {
    name = colors[given.size % colors.length];
    given.set(id, name);
  }
  return tint(name);
}

export function Avatar(p: { who: Person; you?: boolean; size?: number }) {
  const size = () => p.size ?? 32;
  return (
    <View
      style={[center, {
        width: size(),
        height: size(),
        borderRadius: size() / 2,
        backgroundColor: p.you ? ink.accent : personColor(p.who.id),
        flexShrink: 0,
      }]}
    >
      {p.who.image_url ? <ArtView src={p.who.image_url} radius={size() / 2} /> : (
        <Text
          style={{
            fontSize: size() * 0.42,
            fontWeight: 680,
            color: light() ? "#ffffff" : ink.stage,
          }}
        >
          {[...p.who.name][0]?.toUpperCase() ?? "?"}
        </Text>
      )}
    </View>
  );
}
export function Faces(p: { people: Person[]; size?: number }) {
  return (
    <View style={row}>
      <Each of={p.people.slice(0, 4)} key={(who) => who.id}>
        {(who, i) => (
          <View
            style={{
              marginLeft: i() ? -9 : 0,
              borderRadius: 20,
              borderCurve: curve(),
              borderWidth: 2,
              borderColor: ink.raised,
            }}
          >
            <Avatar who={who()} size={p.size ?? 30} />
          </View>
        )}
      </Each>
    </View>
  );
}

export async function act<T>(work: () => Promise<T>, failed: string): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    notify(failed + " " + describe(error), { tone: "poor" });
  }
}
/** Sends to the party. False when it did not arrive, so that the text stays. */
export async function say(kind: Said["kind"], text: string, place?: number) {
  const here = untracked(room);
  const source = untracked(partySource);
  if (!here || !source) return false;
  const sent = await act(
    () =>
      source.say(here.id, {
        kind,
        text,
        entry: here.state.entry,
        place_ms: place === undefined ? null : Math.round(place),
      }),
    kind === "text" ? t("Could not send the message.") : t("Could not send the reaction."),
  );
  if (!sent) return false;
  takeMessage(here.id, sent);
  return true;
}

const longest = 500;
/** The field for a message, with the reactions beside it. */
export function Write(p: {
  id: string;
  /** Where in the title it is said, in milliseconds. */
  place?: () => number;
  /** Over a film: the field closes after a message. */
  done?: () => void;
  node?: (node: ViewRef) => void;
  /** Over a picture the field needs a pane of its own. */
  glass?: boolean;
}) {
  const text = signal("");
  const picking = signal(false);
  const sending = signal(false);
  const ready = computed(() => !!text().trim() && !sending());
  const send = async () => {
    const said = untracked(text).trim();
    if (!said || untracked(sending)) return;
    sending.set(true);
    const arrived = await say("text", said, p.place?.());
    sending.set(false);
    if (!arrived) return;
    text.set("");
    p.done?.();
  };
  const react = (reaction: Reaction) => {
    void say("reaction", reaction, p.place?.());
    picking.set(false);
  };
  return (
    <View style={{ flexGrow: 1, gap: 8 }}>
      {picking()
        ? (
          <View
            testID={p.id + "-reactions"}
            style={[row, {
              alignSelf: "flex-end",
              gap: 2,
              padding: 4,
              borderRadius: radius.round,
              borderWidth: 1,
              borderColor: ink.rule,
              backgroundColor: ink.raised.slice(0, 7),
            }]}
          >
            <Each of={[...reactions]}>
              {(reaction) => (
                <Tap
                  id={p.id + "-" + reaction()}
                  label={t("Send {reaction}", { reaction: reaction() })}
                  press={() => react(reaction())}
                  style={[center, { width: 40, height: 40, borderRadius: radius.round }]}
                >
                  <Text style={{ fontSize: 20 }}>{reactionPictures[reaction()]}</Text>
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
      <View
        style={[row, {
          gap: 2,
          minHeight: 44,
          paddingLeft: 14,
          paddingRight: 3,
          borderRadius: radius.round,
          borderWidth: 1,
          borderColor: ink.rule,
          ...(p.glass ? pane("panel") : { backgroundColor: ink.ghost }),
        }]}
      >
        <Input
          testID={p.id}
          accessibilityLabel={t("Message to the party")}
          placeholder={t("Message")}
          value={text()}
          ref={(node) => p.node?.(node)}
          onChange={(e) => text.set(e.value.slice(0, longest))}
          onSubmit={() => void send()}
          submitBehavior="submit"
          style={{
            flex: 1,
            height: 38,
            fontSize: fieldText(14),
            color: ink.text,
            caretColor: ink.accent,
            placeholderColor: ink.muted,
          }}
        />
        {ready()
          ? (
            <Tap
              id={p.id + "-send"}
              label={t("Send")}
              press={() => void send()}
              tip
              style={[center, { width: 38, height: 38, borderRadius: radius.round }]}
            >
              <Icon name="right" size={18} color={ink.accent} />
            </Tap>
          )
          : (
            <Tap
              id={p.id + "-react"}
              label={t("React")}
              selected={picking()}
              press={() => picking.update((v) => !v)}
              tip
              style={[center, { width: 38, height: 38, borderRadius: radius.round }]}
            >
              <Icon name="heart" size={18} color={picking() ? ink.accent : ink.secondary} />
            </Tap>
          )}
      </View>
    </View>
  );
}
export const Head = (p: { text: string }) => (
  <Text role="header" style={type.mono}>{capitals(p.text)}</Text>
);

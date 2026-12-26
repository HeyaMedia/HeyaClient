// What the party says over a film: the newest messages at the bottom right,
// reactions that rise from the same corner, and one key to write.
import { cleanup, computed, effect, signal, Text, untracked, View, type ViewRef } from "nsh";
import { t } from "../i18n";
import { Circle } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon, type SymbolName } from "../components/Icon";
import { curve, ink, reduceMotion, row, width } from "../theme";
import { Avatar, Write } from "./parts";
import {
  actionText,
  comesSoon,
  filmChat,
  inParty,
  memberOf,
  messages,
  type Reaction,
  reactionPictures,
  room,
  type RoomMessage,
  spoils,
} from "./state";

const staysMs = 8000;
const mostLines = 3;
const riseMs = 2600;
const signs: Partial<Record<string, SymbolName>> = {
  paused: "pause",
  played: "play",
  sought: "restart",
  skipped: "next",
  joined: "users",
  left: "users",
};

/** A reaction rises and fades. With reduced motion it stands still. */
function Rising(p: { id: number; text: string }) {
  const up = signal(false);
  const timer = setTimeout(() => up.set(true), 30);
  cleanup(() => clearTimeout(timer));
  return (
    <View
      style={{
        position: "absolute",
        bottom: 0,
        // Neighbors stand a little apart, the same on every device.
        right: 14 + (p.id % 5) * 24,
        opacity: up() ? 0 : 1,
        transform: up() && !reduceMotion() ? [{ translateY: -190 }] : [{ translateY: 0 }],
        transitionProperty: "opacity, transform",
        transitionDuration: riseMs,
        pointerEvents: "none",
      }}
    >
      <Text style={{ fontSize: 30 }}>{p.text}</Text>
    </View>
  );
}

function Line(p: { line: RoomMessage; age: number }) {
  const who = computed(() => memberOf(p.line.account_id));
  const action = () => p.line.kind === "action";
  return (
    <View
      style={[row, {
        gap: 9,
        maxWidth: 340,
        minHeight: 36,
        paddingVertical: 7,
        paddingLeft: action() ? 13 : 8,
        paddingRight: 14,
        borderRadius: 18,
        borderCurve: curve(),
        backgroundColor: ink.artPill,
        opacity: [1, 0.85, 0.6][p.age] ?? 0.6,
      }]}
    >
      {action()
        ? <Icon name={signs[p.line.text] ?? "info"} size={13} color={ink.onArtSoft} />
        : (
          <Avatar
            who={who() ?? { id: p.line.account_id, name: "?", image_url: null }}
            you={!!who()?.you}
            size={26}
          />
        )}
      <Text style={{ flexShrink: 1, fontSize: 14.5, lineHeight: 20, color: ink.onArt }}>
        {action() ? actionText(p.line) : p.line.text}
      </Text>
    </View>
  );
}

export function FilmChat(p: {
  /** This person's own place in the film, in milliseconds. */
  place: () => number;
  /** How far from the bottom, clear of the controls and the buttons to skip. */
  lift: number;
  /** Whether the film's controls show. */
  controls: boolean;
  writing: boolean;
  write: (on: boolean) => void;
  /** The film takes the keys back. */
  back: () => void;
}) {
  return <>{inParty() ? <Corner {...p} /> : null}</>;
}
function Corner(p: Parameters<typeof FilmChat>[0]) {
  const shown = signal<{ line: RoomMessage; until: number }[]>([]);
  const rising = signal<RoomMessage[]>([]);
  // What was said before this film opened stays in the panel.
  const seen = new Set(untracked(messages).map((line) => line.id));
  const later: RoomMessage[] = [];
  const show = (line: RoomMessage) => {
    if (line.kind === "reaction") {
      if (!(line.text in reactionPictures)) return;
      rising.update((all) => [...all, line].slice(-12));
      setTimeout(() => rising.update((all) => all.filter((r) => r !== line)), riseMs + 100);
      return;
    }
    if (line.kind === "action" && !actionText(line)) return;
    shown.update((all) => [...all, { line, until: Date.now() + staysMs }].slice(-mostLines));
  };
  effect(() => {
    const all = messages();
    untracked(() => {
      const entry = room()?.state.entry ?? null;
      const fresh = all.filter((line) => !seen.has(line.id));
      for (const line of fresh) {
        seen.add(line.id);
        // The person who wrote it sees it at once, wherever they are.
        if (memberOf(line.account_id)?.you || !spoils(line, entry, p.place())) {
          queueMicrotask(() => show(line));
        } else if (comesSoon(line, entry, p.place())) later.push(line);
      }
    });
  });
  const timer = setInterval(() =>
    untracked(() => {
      const now = Date.now();
      if (shown().some((s) => s.until <= now || !messages().includes(s.line))) {
        shown.update((all) => all.filter((s) => s.until > now && messages().includes(s.line)));
      }
      const entry = room()?.state.entry ?? null;
      for (let i = later.length - 1; i >= 0; i--) {
        if (later[i].entry !== entry) later.splice(i, 1);
        else if (!spoils(later[i], entry, p.place())) show(later.splice(i, 1)[0]);
      }
    }), 500);
  cleanup(() => clearInterval(timer));
  const visible = computed(() => (filmChat() ? shown() : []));
  return (
    <View
      testID="film-chat"
      style={{
        position: "absolute",
        right: 22,
        // Beside the subtitles where there is room, above them in a small window.
        bottom: p.lift + (width() < 1080 ? 96 : 22),
        width: Math.min(340, width() - 44),
        gap: 8,
        alignItems: "flex-end",
        pointerEvents: "box-none",
      }}
    >
      <View style={{ alignSelf: "stretch", height: 0, overflow: "visible", pointerEvents: "none" }}>
        <Each of={filmChat() ? rising() : []} key={(line) => String(line.id)}>
          {(line) => <Rising id={line().id} text={reactionPictures[line().text as Reaction]} />}
        </Each>
      </View>
      <View
        accessibilityLiveRegion="polite"
        style={{ gap: 8, alignItems: "flex-end", pointerEvents: "none" }}
      >
        <Each of={visible()} key={(s) => String(s.line.id)}>
          {(s, i) => <Line line={s().line} age={visible().length - 1 - i()} />}
        </Each>
      </View>
      {p.writing ? <Field {...p} /> : p.controls
        ? (
          <Circle
            id="film-write"
            icon="edit"
            size={18}
            filled
            label={t("Write to the party (T)")}
            press={() => p.write(true)}
          />
        )
        : null}
    </View>
  );
}
function Field(p: Parameters<typeof FilmChat>[0]) {
  const close = () => {
    p.write(false);
    p.back();
  };
  onEscape(close);
  return (
    <View
      // A press beside the text must not reach the picture, where it pauses.
      focusable={false}
      onPress={() => {}}
      style={{ alignSelf: "stretch", flexDirection: "row" }}
    >
      <Write
        id="film-message"
        glass
        place={p.place}
        done={close}
        node={(node: ViewRef) => queueMicrotask(() => node.focus())}
      />
    </View>
  );
}

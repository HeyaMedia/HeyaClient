// "What are we watching tonight?": a few titles from the library that fit the time and the wish.
import { computed, Scroll, signal, Text, untracked, View, type ViewRef, windowSize } from "nsh";
import { capitals, later, number, said, t } from "../i18n";
import { aiTrouble } from "../api/aiTrouble";
import { tonight, type TonightTitle, watchers } from "../api/assistant";
import type { Schema } from "../api/client";
import { live } from "../api/live";
import { facts } from "../pages/SearchResults";
import { Choices } from "../pages/admin/parts";
import { ink, type } from "../theme";
import { asking } from "./assistantAsking";
import { found, HitRow, openHit } from "./AssistantHits";
import { Line } from "./AssistantLine";

const of = [
  { id: "both", name: later("Both") },
  { id: "films", name: later("Movies") },
  { id: "shows", name: later("Series") },
];
const times = [0, 45, 90, 120, 180];
const timeName = (minutes: number) =>
  minutes ? t("{minutes} min", { minutes: number(minutes) }) : t("Any length");

type Leave = (open: () => void) => void;
export function Tonight(p: { leave: Leave; node: (node: ViewRef) => void }) {
  const kind = signal<Schema["TonightKind"]>("both");
  const minutes = signal("0");
  const person = signal("");
  const mood = signal("");
  const people = live(() => watchers());
  const some = computed(() => !!people.data()?.length);
  const { busy, answer, problem, run, stop } = asking(
    (signal) =>
      tonight({
        of: untracked(kind),
        minutes: Number(untracked(minutes)) || null,
        mood: untracked(mood).trim().slice(0, 300) || null,
        with: untracked(person) || null,
      }, signal),
    aiTrouble,
  );
  const none = computed(() => answer()?.length === 0);
  const any = computed(() => !!answer()?.length);
  return (
    <>
      <View style={{ gap: 12 }}>
        <Choices
          id="tonight-of"
          label={t("What")}
          items={of.map(({ id, name }) => ({ id, label: said(name) }))}
          value={kind()}
          choose={(id) => kind.set(id as Schema["TonightKind"])}
        />
        <Choices
          id="tonight-time"
          label={t("Time you have")}
          items={times.map((n) => ({ id: String(n), label: timeName(n) }))}
          value={minutes()}
          choose={(id) => minutes.set(id)}
        />
        {some()
          ? (
            <Choices
              id="tonight-with"
              label={t("With")}
              items={[
                { id: "", label: t("Only me") },
                ...(people.data() ?? []).map(({ id, name }) => ({ id, label: name })),
              ]}
              value={person()}
              choose={(id) => person.set(id)}
            />
          )
          : null}
      </View>
      {any()
        ? (
          <Scroll
            testID="tonight-titles"
            style={{ maxHeight: Math.max(180, windowSize().height - 560) }}
            contentStyle={{ gap: 4 }}
          >
            <Each of={[answer()!]} key={(list) => list.map(({ id }) => id).join()}>
              {(list) => <Titles titles={untracked(list)} leave={p.leave} />}
            </Each>
          </Scroll>
        )
        : null}
      {busy()
        ? (
          <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
            {capitals(t("Looking in your library…"))}
          </Text>
        )
        : null}
      {none()
        ? <Text style={type.body}>{t("Nothing fits. Try more time or another wish.")}</Text>
        : null}
      {problem() ? <Text style={[type.meta, { color: ink.text }]}>{problem()}</Text> : null}
      <Line
        id="tonight-mood"
        label={t("What you feel like")}
        placeholder={t("What do you feel like? You can leave it empty")}
        value={mood()}
        change={(value) => mood.set(value)}
        send={() => void run()}
        empty
        stop={busy() ? stop : undefined}
        node={p.node}
      />
      <Text style={[type.meta, { fontSize: 11.5, color: ink.muted }]}>
        {t("Ask again for other titles. Names of titles in your library go to the AI provider.")}
      </Text>
    </>
  );
}

function Titles(p: { titles: TonightTitle[]; leave: Leave }) {
  const { hits } = found(p.titles.map(({ id }) => id));
  const rows = computed(() => p.titles.filter(({ id }) => hits().has(id)));
  return (
    <Each of={rows()} key={(one) => one.id}>
      {(one) => {
        const hit = hits().get(one().id)!;
        const about = facts(hit);
        return (
          <HitRow
            id={"tonight-" + one().id}
            title={about.title}
            icon={one().kind === "show" ? "tv" : "movie"}
            about={[said(about.kind), about.note, one().begun ? t("You have begun it") : ""]
              .filter(Boolean).join("  ·  ")}
            note={one().why}
            art={about.art}
            press={() => openHit(hit, p.leave)}
          />
        );
      }}
    </Each>
  );
}

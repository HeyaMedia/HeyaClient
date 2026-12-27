// Finds a movie or show from what somebody remembers of it.
import { cleanup, computed, Scroll, signal, Text, untracked, type ViewRef, windowSize } from "nsh";
import { capitals, t } from "../i18n";
import { aiTrouble } from "../api/aiTrouble";
import { type TitleIdea, titlesFrom } from "../api/assistant";
import { failure } from "../api/client";
import { ink, type } from "../theme";
import { Line } from "./Assistant";
import { found, HitRow, openHit } from "./AssistantHits";
import { facts } from "../pages/SearchResults";

export function FindTitle(
  p: { leave: (open: () => void) => void; node: (node: ViewRef) => void },
) {
  const text = signal("");
  const ideas = signal<TitleIdea[] | undefined>(undefined);
  const problem = signal("");
  const asking = signal<AbortController | undefined>(undefined);
  const stop = () => {
    untracked(asking)?.abort();
    asking.set(undefined);
  };
  cleanup(stop);
  const send = async () => {
    const description = untracked(text).trim();
    if (!description || untracked(asking)) return;
    const mine = new AbortController();
    asking.set(mine);
    problem.set("");
    ideas.set(undefined);
    try {
      const titles = await titlesFrom(description, mine.signal);
      if (untracked(asking) === mine) ideas.set(titles);
    } catch (e) {
      if (untracked(asking) === mine) problem.set(aiTrouble(failure(e).code));
    } finally {
      if (untracked(asking) === mine) asking.set(undefined);
    }
  };
  const busy = computed(() => !!asking());
  const none = computed(() => ideas()?.length === 0);
  const some = computed(() => !!ideas()?.length);
  return (
    <>
      {busy() || some() || none() || problem()
        ? null
        : (
          <Text style={[type.meta, { lineHeight: 19 }]}>
            {t(
              "Describe what you remember, such as “the one where a man lives the same day again and again”.",
            )}
          </Text>
        )}
      {some()
        ? (
          <Scroll
            testID="assistant-titles"
            style={{ maxHeight: Math.max(180, windowSize().height - 330) }}
            contentStyle={{ gap: 4 }}
          >
            <Ideas titles={ideas()!} leave={p.leave} />
          </Scroll>
        )
        : null}
      {busy()
        ? (
          <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
            {capitals(t("Thinking…"))}
          </Text>
        )
        : null}
      {none()
        ? <Text style={type.body}>{t("Nothing fits. Describe another scene or an actor.")}</Text>
        : null}
      {problem() ? <Text style={[type.meta, { color: ink.text }]}>{problem()}</Text> : null}
      <Line
        id="titles-text"
        label={t("What you remember")}
        placeholder={t("A scene, an actor, the ending…")}
        value={text()}
        change={(value) => text.set(value)}
        send={() => void send()}
        stop={busy() ? stop : undefined}
        node={p.node}
      />
      <Text style={[type.meta, { fontSize: 11.5, color: ink.muted }]}>
        {t("Only your description goes to the AI provider of this server.")}
      </Text>
    </>
  );
}

function Ideas(p: { titles: TitleIdea[]; leave: (open: () => void) => void }) {
  const { hits } = found(p.titles.flatMap(({ id }) => id ?? []));
  return (
    <Each of={p.titles} key={(one, at) => at + one.title}>
      {(one, at) => {
        const hit = computed(() => hits().get(one().id ?? ""));
        const kind = () => one().kind === "show" ? t("Series") : t("Movie");
        return (
          <HitRow
            id={"idea-" + at()}
            title={one().title}
            icon={one().kind === "show" ? "tv" : "movie"}
            about={[kind(), one().year, one().id ? "" : t("Not in your library")]
              .filter(Boolean).join("  ·  ")}
            note={one().why ?? undefined}
            art={hit() ? facts(hit()!).art : undefined}
            press={hit() ? () => openHit(untracked(hit)!, p.leave) : undefined}
          />
        );
      }}
    </Each>
  );
}

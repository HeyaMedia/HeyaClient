// "Previously on": the story of a show up to the last episode that this account watched.
import { computed, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import { capitals, shownLanguage, t } from "../i18n";
import { aiTasks } from "../api/ai";
import { aiTrouble } from "../api/aiTrouble";
import { recap } from "../api/assistant";
import type { Movie, Series } from "../model";
import { asking } from "../shell/assistantAsking";
import { ink, row, type } from "../theme";
import { Button } from "./Controls";
import { Modal } from "./Modal";

/** After this long, people forget where a story was. */
const LONG = 14 * 86_400_000;

/** For a show that somebody has begun. The button offers itself after some weeks away. */
export function useRecap(title: Movie | Series) {
  const open = signal(false);
  const item = title.server;
  const begun = computed(() =>
    !!item && title.kind !== "movie" && !!item.watched_count &&
    aiTasks().includes("recap")
  );
  const last = item?.last_played_at ?? item?.viewed_at ?? item?.progress_at;
  const away = computed(() =>
    begun() && item!.watched_count! < (item!.total_count ?? Infinity) &&
    !!last && Date.now() - Date.parse(last) > LONG
  );
  return {
    begun,
    show: () => open.set(true),
    button: () => (
      <View>
        {away()
          ? (
            <Button
              id="recap"
              icon="restart"
              label={t("Previously on…")}
              press={() => open.set(true)}
            />
          )
          : null}
        {open()
          ? <Story show={item!.id} title={title.title} close={() => open.set(false)} />
          : null}
      </View>
    ),
  };
}

function Story(p: { show: string; title: string; close: () => void }) {
  const { busy, answer, problem, run } = asking(
    (signal) => recap(p.show, untracked(shownLanguage), signal),
    aiTrouble,
  );
  queueMicrotask(() => void run());
  const until = () => answer()?.until;
  return (
    <Modal
      label={t("Previously on {title}", { title: p.title })}
      title={t("Previously on {title}", { title: p.title })}
      closeId="close-recap"
      close={p.close}
      width={620}
    >
      <View style={{ gap: 16 }}>
        {busy()
          ? (
            <Text accessibilityState={{ busy: true }} style={[type.mono, { color: ink.accent }]}>
              {capitals(t("Going through what you watched…"))}
            </Text>
          )
          : null}
        {answer()
          ? (
            <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 330) }}>
              <Text
                testID="recap-text"
                style={[type.body, {
                  fontSize: 15.5,
                  lineHeight: 25,
                  color: ink.text,
                  userSelect: "text",
                }]}
              >
                {answer()!.text ?? t("Heya does not know enough about the episodes you watched.")}
              </Text>
            </Scroll>
          )
          : null}
        {answer()?.text && until()
          ? (
            <Text testID="recap-until" style={type.meta}>
              {t(
                "Up to season {season}, episode {episode}. Nothing after it is told. Written by AI, so details can be wrong.",
                { season: until()!.season, episode: until()!.episode },
              )}
            </Text>
          )
          : null}
        {problem()
          ? (
            <View style={{ gap: 12, alignItems: "flex-start" }}>
              <Text testID="recap-problem" style={type.body}>{problem()}</Text>
              <View style={row}>
                <Button small label={t("Try again")} press={() => void run()} />
              </View>
            </View>
          )
          : null}
      </View>
    </Modal>
  );
}

// The lyrics of the song that plays, in the side panel and the full-screen player.
// They follow the song until the listener scrolls. Only they scroll, never the page.
import { cleanup, computed, effect, List, type ListRef, openUrl, signal, Text, View } from "nsh";
import { playingTone } from "./playingArt";
import { capitals, number, t, tx } from "../i18n";
import { describe } from "../api/client";
import { Button, Circle, Tap } from "../components/Controls";
import { lyricsRomaji, lyricsTranslation, position, seek } from "../store";
import { center, ink, reduceMotion, row, type } from "../theme";
import { LyricLine } from "./lyrics/Line";
import { type Line, lineAt, type Sheet } from "./lyrics/model";
import { lyricsShift, step } from "./lyrics/offset";
import { OtherLyrics } from "./lyrics/Other";
import { hasRomaji, hasTranslation, Options } from "./lyrics/Options";
import { choose, lyricsSheet } from "./lyrics/source";
import { localTranslation } from "./lyrics/translate";

type Item = { line: Line } | { credit: Sheet["credit"] };

export function Lyrics(
  p: {
    id: string;
    large?: boolean;
    /** The size of the words, where neither of the two usual ones fits. */
    size?: number;
    bare?: boolean;
    /** The buttons above the lyrics. Over a visualizer they come and go with the others. */
    tools?: boolean;
    /** Only the words, which always follow the song: for a screen that nobody sits at. */
    steady?: boolean;
  },
) {
  const source = lyricsSheet(() => p.id);
  const sheet = computed(source.sheet);
  const shift = lyricsShift(() => p.id, sheet, source.loaded);
  /** A choice that the server did not take. */
  const refused = signal("");
  const picking = signal(false);
  const change = (body: Parameters<typeof choose>[1]) => {
    picking.set(false);
    refused.set("");
    void choose(p.id, body).then(source.reload, (error) => refused.set(describe(error)));
  };
  effect(() => {
    void p.id;
    queueMicrotask(() => {
      refused.set("");
      picking.set(false);
      // Who read ahead in one song still wants to follow the next.
      followed.set(true);
    });
  });
  let list: ListRef | undefined;

  const offset = () => shift.value();
  const loaded = computed(() => sheet().lines.length > 0);
  const timed = computed(() => sheet().timing !== "none");
  // The song's clock, moved by the listener's correction.
  const time = computed(() => Math.round(position() * 1000) - offset());
  const current = computed(() => timed() ? lineAt(sheet().lines, time()) : -1);
  const romaji = computed(() => lyricsRomaji() && hasRomaji(sheet()));
  const local = localTranslation(() => p.id, sheet);
  const translate = computed(() => lyricsTranslation() && hasTranslation(sheet(), local.state()));
  const credit = computed(() => [
    ...sheet().credit,
    ...(translate() && sheet().translatedBy
      ? [{
        text: t("Translated by {translatedBy}", { translatedBy: sheet().translatedBy }),
        url: "",
      }]
      : []),
    ...(translate() && local.lines() ? [{ text: t("Translated on this Mac"), url: "" }] : []),
    // Without this, the switch would be on and nothing would happen.
    ...(translate() && !local.lines() && sheet().untranslated === "limit"
      ? [{ text: t("The server has used up its translations for now"), url: "" }]
      : []),
  ]);
  const items = computed((): Item[] => [
    ...sheet().lines.map((line) => ({ line })),
    ...(credit().length ? [{ credit: credit() }] : []),
  ]);
  const size = () => p.size ?? (p.large ? 30 : 20);

  const followed = signal(true);
  const following = () => !!p.steady || followed();
  let ownScrollUntil = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(settle));
  const readAhead = () => followed.set(false);
  const scrolled = () => {
    if (Date.now() > ownScrollUntil) readAhead();
  };
  effect(() => {
    const index = current();
    if (index < 0 || !following()) return;
    const animated = !reduceMotion();
    // Romaji and translation change the rows' heights.
    romaji();
    translate();
    ownScrollUntil = Date.now() + 900;
    const go = () => list?.scrollToIndex({ index, viewPosition: 0.35, animated });
    go();
    // The first time, the rows may not have their sizes yet.
    clearTimeout(settle);
    if (!animated) settle = setTimeout(go, 50);
  });

  const missing = () =>
    sheet().instrumental
      ? t("This song is instrumental.")
      : source.busy()
      ? t("Looking for lyrics…")
      : t("No lyrics are available for this song.");
  const message = (text: () => string) => (
    <View style={[center, { gap: 12, flex: 1 }]}>
      <Text style={type.body}>{text()}</Text>
      {source.busy() ? null : <Button small label={t("Retry")} press={source.reload} />}
    </View>
  );

  return (
    <View style={{ flex: 1, minHeight: 0, alignSelf: "stretch" }}>
      {source.problem()
        ? message(source.problem)
        : !source.loaded()
        ? <Text style={type.body}>{t("Loading lyrics…")}</Text>
        : (
          <View style={{ flex: 1, minHeight: 0 }}>
            {p.steady ? null : (
              <View
                style={[row, {
                  gap: 2,
                  justifyContent: "flex-end",
                  paddingBottom: 4,
                  opacity: p.tools === false ? 0 : 1,
                  pointerEvents: p.tools === false ? "none" : "auto",
                }]}
              >
                {loaded() && timed()
                  ? (
                    <View style={[row, { gap: 2 }]}>
                      {offset()
                        ? (
                          <Button
                            quiet
                            small
                            label={t("Reset")}
                            press={() => shift.set(0)}
                          />
                        )
                        : null}
                      <Circle
                        id="lyrics-earlier"
                        icon="left"
                        size={14}
                        label={t("Show the lyrics earlier")}
                        press={() => shift.set(offset() - step)}
                      />
                      <Text
                        style={[type.mono, {
                          minWidth: 58,
                          textAlign: "center",
                          fontVariant: ["tabular-nums"],
                          color: offset() ? playingTone().accent : ink.muted,
                        }]}
                      >
                        {offset()
                          ? (offset() > 0 ? "+" : "−") + number(Math.abs(offset()) / 1000, 1) + " s"
                          : capitals(t("In sync"))}
                      </Text>
                      <Circle
                        id="lyrics-later"
                        icon="right"
                        size={14}
                        label={t("Show the lyrics later")}
                        press={() => shift.set(offset() + step)}
                      />
                    </View>
                  )
                  : null}
                <Options
                  sheet={sheet()}
                  local={local.state()}
                  other={() => {
                    source.searchAll();
                    picking.set(true);
                  }}
                  wrong={() => change({ hide: sheet().source!.key })}
                  restore={() => change({ reset: true })}
                  download={local.download}
                  opened={local.check}
                />
              </View>
            )}
            {refused() ? <Text style={[type.meta, { padding: 4 }]}>{refused()}</Text> : null}
            {!loaded() ? message(missing) : null}
            <View
              style={{ flex: 1, minHeight: 0, display: loaded() ? "flex" : "none" }}
              onWheel={readAhead}
            >
              <List
                ref={(v) => {
                  list = v;
                }}
                each={items()}
                style={{ flex: 1 }}
                scrollbar={!p.steady}
                estimatedItemSize={p.large ? 64 : 48}
                keyExtractor={(_, index) => p.id + "-" + source.revision() + "-" + index}
                onScroll={scrolled}
              >
                {(item, index) => {
                  const entry = item();
                  if ("credit" in entry) {
                    return (
                      <View
                        style={[row, {
                          flexWrap: "wrap",
                          columnGap: 6,
                          rowGap: 4,
                          padding: 10,
                        }]}
                      >
                        {/* A row is built once, so it reads the credit that changes itself. */}
                        <Each of={credit()}>
                          {(c, i) => (
                            <View style={[row, { gap: 6 }]}>
                              {i() ? <Text style={type.meta}>·</Text> : null}
                              {c().url
                                ? (
                                  <Tap
                                    label={c().text}
                                    press={() => void openUrl(c().url)}
                                    style={{ cursor: "pointer" }}
                                  >
                                    <Text
                                      style={[type.meta, { textDecorationLine: "underline" }]}
                                    >
                                      {c().text}
                                    </Text>
                                  </Tap>
                                )
                                : <Text style={type.meta}>{c().text}</Text>}
                            </View>
                          )}
                        </Each>
                      </View>
                    );
                  }
                  if (entry.line.at_ms === null) {
                    return (
                      <Text
                        style={[type.body, {
                          fontSize: p.large ? 22 : 17,
                          lineHeight: p.large ? 34 : 27,
                          paddingVertical: 4,
                          paddingHorizontal: 10,
                        }]}
                      >
                        {(romaji() && entry.line.romanized?.text) || entry.line.text || " "}
                        {translate() && (entry.line.translation || local.lines()?.[index()]?.line)
                          ? "\n" + (entry.line.translation || local.lines()![index()].line)
                          : ""}
                      </Text>
                    );
                  }
                  const active = computed(() =>
                    index() === current() ||
                    index() < current() && (entry.line.end_ms ?? 0) > time()
                  );
                  return (
                    <LyricLine
                      line={entry.line}
                      index={index()}
                      size={size()}
                      past={index() < current()}
                      sung={{ time, active }}
                      romaji={romaji()}
                      bare={p.bare}
                      translate={translate()}
                      local={local.lines()?.[index()]}
                      press={() => {
                        followed.set(true);
                        seek(Math.max(0, entry.line.at_ms! + offset()) / 1000);
                      }}
                    />
                  );
                }}
              </List>
            </View>
            {!following() && current() >= 0
              ? (
                // A row of its own, so that no line runs behind the button.
                <View style={{ alignItems: "center", paddingVertical: 8 }}>
                  <Button
                    id="lyrics-follow"
                    small
                    label={tx("scroll along by itself", "Follow")}
                    press={() => followed.set(true)}
                  />
                </View>
              )
              : null}
            {picking()
              ? (
                <OtherLyrics
                  sheet={sheet()}
                  searching={source.busy()}
                  pick={(key) => change({ show: key })}
                  close={() => picking.set(false)}
                />
              )
              : null}
          </View>
        )}
    </View>
  );
}

// The lyrics of the song that plays, in the side panel and the full-screen player.
// They follow the song until the listener scrolls. Only they scroll, never the page.
import { cleanup, computed, effect, List, type ListRef, openUrl, signal, Text, View } from "nsh";
import { describe, request, sessionVersion } from "../api/client";
import { Button, Circle, Tap } from "../components/Controls";
import { lyricsRomaji, lyricsTranslation, position, seek } from "../store";
import { center, ink, reduceMotion, row, type } from "../theme";
import { LyricLine } from "./lyrics/Line";
import { type Line, lineAt, read, type Sheet } from "./lyrics/model";
import { offsetOf, shiftLyrics, step } from "./lyrics/offset";
import { hasRomaji, hasTranslation, Options } from "./lyrics/Options";
import { localTranslation } from "./lyrics/translate";

type Item = { line: Line } | { credit: Sheet["credit"] };
const none: Sheet = {
  timing: "none",
  instrumental: false,
  lines: [],
  credit: [],
  language: "",
  translatedBy: "",
  translates: false,
  pending: false,
};

export function Lyrics(p: { id: string; large?: boolean; bare?: boolean }) {
  const sheet = signal<Sheet>(none);
  const problem = signal("");
  const retry = signal(0);
  let list: ListRef | undefined;
  effect(() => {
    const id = p.id;
    sessionVersion();
    retry();
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      sheet.set(none);
      problem.set("");
    });
    void request("GET", "/v1/items/{id}/lyrics", { path: { id } }).then(
      (data) => {
        if (!active) return;
        const found = read(data);
        sheet.set(found);
        if (!found.lines.length) {
          problem.set(
            found.instrumental
              ? "This song is instrumental."
              : "No lyrics are available for this track.",
          );
        }
      },
      (error) => {
        if (active) problem.set(describe(error));
      },
    );
    return () => {
      active = false;
    };
  });

  const offset = () => offsetOf(p.id);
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
      ? [{ text: "Translated by " + sheet().translatedBy, url: "" }]
      : []),
    ...(translate() && local.lines() ? [{ text: "Translated on this Mac", url: "" }] : []),
  ]);
  const items = computed((): Item[] => [
    ...sheet().lines.map((line) => ({ line })),
    ...(credit().length ? [{ credit: credit() }] : []),
  ]);
  const size = () => (p.large ? 30 : 20);

  const following = signal(true);
  let ownScrollUntil = 0;
  let settle: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(settle));
  const readAhead = () => following.set(false);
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

  return (
    <View style={{ flex: 1, minHeight: 0, alignSelf: "stretch" }}>
      {problem()
        ? (
          <View style={[center, { gap: 12, flex: 1 }]}>
            <Text style={type.body}>{problem()}</Text>
            <Button small label="Retry" press={() => retry.update((n) => n + 1)} />
          </View>
        )
        : loaded()
        ? (
          <View style={{ flex: 1, minHeight: 0 }}>
            <View style={[row, { gap: 2, justifyContent: "flex-end", paddingBottom: 4 }]}>
              {timed()
                ? (
                  <View style={[row, { gap: 2 }]}>
                    {offset()
                      ? (
                        <Button
                          quiet
                          small
                          label="Reset"
                          press={() => shiftLyrics(p.id, 0)}
                        />
                      )
                      : null}
                    <Circle
                      id="lyrics-earlier"
                      icon="left"
                      size={14}
                      label="Show the lyrics earlier"
                      press={() => shiftLyrics(p.id, offset() - step)}
                    />
                    <Text
                      style={[type.mono, {
                        minWidth: 58,
                        textAlign: "center",
                        fontVariant: ["tabular-nums"],
                        color: offset() ? ink.accent : ink.muted,
                      }]}
                    >
                      {offset()
                        ? (offset() > 0 ? "+" : "−") + (Math.abs(offset()) / 1000).toFixed(1) + " s"
                        : "IN SYNC"}
                    </Text>
                    <Circle
                      id="lyrics-later"
                      icon="right"
                      size={14}
                      label="Show the lyrics later"
                      press={() => shiftLyrics(p.id, offset() + step)}
                    />
                  </View>
                )
                : null}
              <Options sheet={sheet()} local={local.state()} />
            </View>
            <View style={{ flex: 1, minHeight: 0 }} onWheel={readAhead}>
              <List
                ref={(v) => {
                  list = v;
                }}
                each={items()}
                style={{ flex: 1 }}
                estimatedItemSize={p.large ? 64 : 48}
                keyExtractor={(_, index) => p.id + "-" + index}
                onScroll={scrolled}
              >
                {(item, index) => {
                  const entry = item();
                  if ("credit" in entry) {
                    return (
                      <View
                        style={[row, {
                          flexWrap: "wrap",
                          columnGap: 12,
                          rowGap: 4,
                          padding: 10,
                        }]}
                      >
                        {/* A row is built once, so it reads the credit that changes itself. */}
                        <Each of={credit()}>
                          {(c) =>
                            c().url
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
                        following.set(true);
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
                    label="Follow"
                    press={() => following.set(true)}
                  />
                </View>
              )
              : null}
          </View>
        )
        : <Text style={type.body}>Loading lyrics…</Text>}
    </View>
  );
}

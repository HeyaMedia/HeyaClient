// One line of lyrics. The line that is sung fills word by word, where the words have times.
// The fill runs natively from one sample of the player's clock to the next.
import { computed, createAnimatedValue, effect, signal, Text, type TextStyle, View } from "nsh";
import { playingTone } from "../playingArt";
import { t } from "../../i18n";
import { Tap } from "../../components/Controls";
import { audioRate, paused } from "../../store";
import { ink, reduceMotion, rounding, row, type } from "../../theme";
import { type Line, type Part, rightToLeft, units, type Word } from "./model";
import type { Translated } from "./translate";

/** What moves a line: the clock in the song's own milliseconds, and whether the line is sung. */
export interface Sung {
  time: () => number;
  active: () => boolean;
}

/** The sung part of a word lies over the dim word and opens from where reading starts. */
function Fill(p: { word: Word; style: TextStyle[]; rtl: boolean; sung: Sung }) {
  const progress = createAnimatedValue(0);
  const width = signal(0);
  effect(() => {
    const now = p.sung.time();
    const { at_ms, end_ms } = p.word;
    const length = Math.max(1, end_ms - at_ms);
    // A word that is still to come starts below zero, so that one linear run over the
    // time left opens it when its turn comes.
    const done = Math.min(1, (now - at_ms) / length);
    progress.set(done);
    if (done >= 1 || paused()) return;
    void progress.timing(1, { duration: (end_ms - now) / (audioRate() || 1), easing: "linear" });
  });
  // The cover moves in and the text moves back by as much, so the letters stand still.
  const side = () => (p.rtl ? width() : -width());
  return (
    <View
      onLayout={(e) => width.set(e.bounds.size.width)}
      style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, pointerEvents: "none" }}
    >
      {width() > 0
        ? (
          <View
            style={{
              overflow: "hidden",
              transform: [{
                translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [side(), 0] }),
              }],
            }}
          >
            <Text
              style={[...p.style, {
                color: playingTone().accent,
                transform: [{
                  translateX: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-side(), 0],
                  }),
                }],
              }]}
            >
              {p.word.text.trimEnd()}
            </Text>
          </View>
        )
        : null}
    </View>
  );
}

/** A line as words, which wrap between words and never inside one. */
function Words(p: { words: Word[]; size: number; rtl: boolean; second: boolean; sung: Sung }) {
  const style = () => [type.section, { fontSize: p.size, lineHeight: Math.round(p.size * 1.3) }];
  const filling = computed(() => p.sung.active() && !reduceMotion());
  return (
    <View
      style={[row, {
        flexDirection: p.rtl ? "row-reverse" : "row",
        flexWrap: "wrap",
        // In a reversed row the start is the right side already.
        justifyContent: p.second ? "flex-end" : "flex-start",
        rowGap: 2,
      }]}
    >
      <Each of={units(p.words)}>
        {(unit) => (
          <View
            style={[
              { flexDirection: p.rtl ? "row-reverse" : "row", maxWidth: "100%" },
              unit().space &&
              (p.rtl ? { marginLeft: p.size * 0.27 } : { marginRight: p.size * 0.27 }),
            ]}
          >
            <Each of={unit().words}>
              {(word) => (
                <View style={{ flexShrink: 1 }}>
                  <Text
                    style={[...style(), {
                      color: filling()
                        ? ink.muted
                        : p.sung.active()
                        ? playingTone().accent
                        : ink.text,
                    }]}
                  >
                    {word().text.trimEnd()}
                  </Text>
                  {filling()
                    ? <Fill word={word()} style={style()} rtl={p.rtl} sung={p.sung} />
                    : null}
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}

export function LyricLine(
  p: {
    line: Line;
    index: number;
    size: number;
    /** Whether the line was sung already. */
    past: boolean;
    sung: Sung;
    /** Latin letters as the sung line, with the original small above unless `bare`. */
    romaji?: boolean;
    /** Over a picture, which needs brighter lines than a panel does. */
    bare?: boolean;
    translate?: boolean;
    /** This Mac's translation, for a line that came without one. */
    local?: Translated;
    press: () => void;
  },
) {
  const latin = computed(() => !!p.romaji && !!p.line.romanized);
  const rtl = computed(() => rightToLeft(latin() ? p.line.romanized!.text : p.line.text));
  const align = () => (p.line.second !== rtl() ? "right" : "left");
  /** The original above its Romaji, or the translation below. */
  const beside = (text: string, size: number, color: string) => (
    <Text
      style={[type.body, {
        fontSize: size,
        lineHeight: Math.round(size * 1.35),
        color,
        textAlign: p.line.second ? "right" : "left",
        writingDirection: rightToLeft(text) ? "rtl" : "ltr",
      }]}
    >
      {text}
    </Text>
  );
  const plain = (text: string, size: number) => (
    <Text
      style={[type.section, {
        fontSize: size,
        lineHeight: Math.round(size * 1.3),
        color: p.sung.active() ? playingTone().accent : ink.text,
        textAlign: align(),
        writingDirection: rtl() ? "rtl" : "ltr",
      }]}
    >
      {text || "♪"}
    </Text>
  );
  const shown = (text: string, words: Word[], size: number) =>
    words.length
      ? (
        <Words
          words={words}
          size={size}
          rtl={rtl()}
          second={p.line.second}
          sung={p.sung}
        />
      )
      : plain(text, size);
  const part = (of: Part, size: number, local: () => string | undefined) => (
    <View style={{ gap: 2 }}>
      {latin() && of.romanized && !p.bare
        ? beside(of.text, Math.round(size * 0.6), ink.secondary)
        : null}
      {latin() && of.romanized
        ? shown(of.romanized.text, of.romanized.words, size)
        : shown(of.text, of.words, size)}
      {p.translate && (of.translation || local())
        ? beside(of.translation || local()!, Math.round(size * 0.65), ink.secondary)
        : null}
    </View>
  );
  return (
    <Tap
      id={"lyric-" + p.index}
      label={t("Play from {text}", { text: p.line.text })}
      press={p.press}
      selected={p.sung.active()}
      hover={{ backgroundColor: ink.hover }}
      style={{ ...rounding.card, paddingHorizontal: 10, paddingVertical: p.size * 0.4 }}
    >
      {/* Sized by scale, so that a line wraps the same whether it is sung or not. */}
      <View
        style={{
          gap: 4,
          opacity: p.sung.active() ? 1 : p.bare ? p.past ? 0.6 : 0.82 : p.past ? 0.35 : 0.55,
          transform: [{ scale: p.sung.active() ? 1 : 0.9 }],
          transformOrigin: align() === "right" ? "right center" : "left center",
          transitionProperty: "opacity, transform",
          transitionDuration: reduceMotion() ? 0 : 250,
        }}
      >
        {part(p.line, p.size, () => p.local?.line)}
        {p.line.background
          ? part(p.line.background, Math.round(p.size * 0.7), () => p.local?.background)
          : null}
      </View>
    </Tap>
  );
}

// Party mode: the visualizer fills the screen, over it the lyrics, the song, what comes next and a
// code for guests to scan. It is made to be read from across the room.
import { Canvas, computed, signal, Text, View, type ViewStyle, windowSize } from "nsh";
import { exposed } from "../api/client";
import { capitals, t } from "../i18n";
import { type Playable, songArtist } from "../library";
import { playing, queue, queueIndex } from "../store";
import { compact, ink, inset, radius, rounding, row, type } from "../theme";
import { PlayingCover } from "./PlayingTone";
import { ArtView, Button } from "../components/Controls";
import { toneScope } from "../components/ArtTone";
import { partyGuests } from "./guests";
import { qrCode } from "./qr";
import { pictureShadow } from "./VisualizerStrip";

/** Whether the visualizer is in party mode. */
export const partyMode = signal(false);

/** The size of everything here against a window 900 points high. */
export const partyScale = computed(() => {
  const { width, height } = windowSize();
  return Math.min(1.9, Math.max(0.62, Math.min(height / 900, width / 1300)));
});
/** How many of the next songs fit. */
const following = () => Math.max(1, Math.min(4, Math.floor((windowSize().height - 420) / 110)));

function QrCode(p: { text: string; size: number }) {
  const grid = computed(() => qrCode(p.text));
  return (
    <View
      testID="party-qr"
      accessible
      accessibilityLabel={t("Code to scan with a phone")}
      style={{
        width: p.size,
        height: p.size,
        backgroundColor: "#ffffff",
        ...rounding.art,
        overflow: "hidden",
      }}
    >
      <Canvas
        style={{ flex: 1 }}
        draw={(cx, { width }) => {
          const squares = grid();
          if (!squares) return;
          // Four empty squares around it, as the standard asks.
          const side = width / (squares.length + 8);
          cx.fillStyle = "#000000";
          squares.forEach((line, y) => {
            for (let x = 0; x < line.length; x++) {
              if (!line[x]) continue;
              const from = x;
              while (line[x + 1]) x++;
              // A hair wider, so that no light line shows between two squares.
              cx.fillRect(
                (from + 4) * side,
                (y + 4) * side,
                (x - from + 1) * side + 0.3,
                side + 0.3,
              );
            }
          });
        }}
      />
    </View>
  );
}

function Following(p: { song: Playable; by?: string }) {
  const s = partyScale;
  const artist = () => songArtist(p.song) || p.song.subtitle;
  return (
    <View style={[row, { gap: 14 * s() }]}>
      <View style={{ width: 54 * s(), height: 54 * s(), flexShrink: 0 }}>
        <ArtView src={p.song.image} radius={radius.art} fallbackIcon="music" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 * s() }}>
        <Text
          style={[type.label, {
            fontSize: 18 * s(),
            lineHeight: 24 * s(),
            numberOfLines: 1,
            textShadow: pictureShadow,
          }]}
        >
          {p.song.title}
        </Text>
        <Text
          style={[type.meta, {
            fontSize: 15 * s(),
            lineHeight: 20 * s(),
            numberOfLines: 1,
            color: ink.text,
            opacity: 0.8,
            textShadow: pictureShadow,
          }]}
        >
          {p.by ? t("{artist}  ·  from {name}", { artist: artist(), name: p.by }) : artist()}
        </Text>
      </View>
    </View>
  );
}

/** Darker where the words stand, behind all of them, so that the picture stays bright in the middle. */
export const PartyShade = () => (
  <View
    style={{
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      pointerEvents: "none",
      backgroundImage: compact()
        ? "linear-gradient(to bottom, #00000088 0%, #00000055 40%, #000000aa 100%)"
        : "linear-gradient(to right, #000000a6 0%, #00000066 45%, #00000026 62%, #000000a6 100%)",
    }}
  />
);

/** The song, what follows and the code. The lyrics stand above the song, drawn by the visualizer. */
export function PartyScreen(p: {
  bottom: number;
  /** The right side belongs to a panel now. */
  covered: boolean;
  /** Its button comes and goes with the controls of the visualizer. */
  awake: boolean;
  group: { onFocusIn: () => void; onFocusOut: () => void };
  fade: () => ViewStyle;
}) {
  const tone = toneScope();
  const s = partyScale;
  const next = computed(() => queue().slice(queueIndex() + 1, queueIndex() + 1 + following()));
  const song = () => playing();
  const guests = partyGuests();
  const door = () => (
    <View
      {...p.group}
      style={[{
        alignItems: "flex-start",
        paddingTop: 4,
        pointerEvents: p.awake ? "auto" : "none",
      }, p.fade()]}
    >
      <Button
        id="party-guests"
        small
        label={guests.open() ? t("Stop guests") : t("Let guests add songs")}
        disabled={guests.busy()}
        press={() => guests.set(!guests.open())}
      />
    </View>
  );
  return (
    <>
      <View
        testID="party-song"
        accessibilityLiveRegion="polite"
        style={[row, {
          position: "absolute",
          left: inset(),
          right: compact() ? inset() : undefined,
          width: compact() ? undefined : "54%",
          bottom: p.bottom,
          gap: 24 * s(),
          pointerEvents: "none",
        }]}
      >
        <View style={{ width: 132 * s(), height: 132 * s(), flexShrink: 0 }}>
          <PlayingCover src={song()?.image} radius={radius.card} fallbackIcon="music" />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 4 * s() }}>
          <Text
            style={[type.mono, {
              fontSize: 13 * s(),
              color: tone().accent,
              textShadow: pictureShadow,
            }]}
          >
            {capitals(t("Now playing"))}
          </Text>
          <Text
            testID="party-title"
            style={[type.display, {
              fontSize: 44 * s(),
              lineHeight: 50 * s(),
              numberOfLines: 2,
              textShadow: pictureShadow,
            }]}
          >
            {song()?.title ?? ""}
          </Text>
          <Text
            style={[type.title, {
              fontSize: 24 * s(),
              lineHeight: 31 * s(),
              numberOfLines: 1,
              textShadow: pictureShadow,
            }]}
          >
            {song() ? songArtist(song()!) || song()!.subtitle : ""}
          </Text>
        </View>
      </View>
      {compact() || p.covered ? null : (
        <View
          testID="party-side"
          style={{
            position: "absolute",
            right: inset(),
            bottom: p.bottom,
            width: 330 * s(),
            gap: 26 * s(),
            pointerEvents: "box-none",
          }}
        >
          {guests.address()
            ? (
              <View style={[row, { gap: 18 * s(), pointerEvents: "box-none" }]}>
                <QrCode text={guests.address()!} size={164 * s()} />
                <View style={{ flex: 1, minWidth: 0, gap: 5 * s() }}>
                  <Text
                    style={[type.section, {
                      fontSize: 23 * s(),
                      lineHeight: 29 * s(),
                      textShadow: pictureShadow,
                    }]}
                  >
                    {t("Add your songs")}
                  </Text>
                  <Text
                    style={[type.body, {
                      fontSize: 15 * s(),
                      lineHeight: 21 * s(),
                      color: ink.text,
                      textShadow: pictureShadow,
                    }]}
                  >
                    {exposed(guests.address()!)
                      ? t("Scan with your phone. Use the same Wi-Fi.")
                      : t("Scan with your phone.")}
                  </Text>
                  {door()}
                </View>
              </View>
            )
            : guests.unreachable()
            ? (
              <Text
                style={[type.body, {
                  fontSize: 15 * s(),
                  lineHeight: 21 * s(),
                  color: ink.text,
                  textShadow: pictureShadow,
                }]}
              >
                {t(
                  "Phones cannot reach this address. Connect Heya with the server's address in your network.",
                )}
              </Text>
            )
            : null}
          {guests.known() && !guests.address() ? door() : null}
          {next().length
            ? (
              <View testID="party-next" style={{ gap: 14 * s(), pointerEvents: "none" }}>
                <Text
                  style={[type.mono, {
                    fontSize: 13 * s(),
                    color: tone().accent,
                    textShadow: pictureShadow,
                  }]}
                >
                  {capitals(t("Up next"))}
                </Text>
                <Each of={next()} key={(item, i) => item.id + "-" + i}>
                  {(item) => <Following song={item()} by={guests.by(item())} />}
                </Each>
              </View>
            )
            : null}
        </View>
      )}
    </>
  );
}

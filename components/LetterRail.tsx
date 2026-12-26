import { Text, View, type ViewRef } from "nsh";
import { t } from "../i18n";
import type { Letter } from "../api/libraryQuery";
import { ink, radius, type } from "../theme";
import { Tap } from "./Controls";

/** The rail's width: a whole touch target beside the grid. */
export const railWidth = 44;
const slot = 22;
const pad = 21;

/** The first letters of a library in its order, quiet along the right edge.
 * A press on a letter, or a drag along the rail, jumps to the first title
 * of that letter. `active` is the letter of the first row in view. */
export function LetterRail(
  p: { letters: readonly Letter[]; active?: string; jump: (letter: Letter) => void },
) {
  let node: ViewRef | undefined;
  let box = { top: 0, height: 0 };
  let last: string | undefined;
  const measure = () =>
    void node?.measure().then((m) => {
      if (m) box = { top: m.pagePosition.y, height: m.bounds.size.height };
    });
  // Letters sit in equal slots from the top, smaller when the rail is short.
  const pick = (pageY: number) => {
    const n = p.letters.length;
    if (!n || !box.height) return;
    const size = Math.min(slot, (box.height - pad * 2) / n);
    const letter =
      p.letters[Math.max(0, Math.min(n - 1, Math.floor((pageY - box.top - pad) / size)))];
    if (letter.letter === last) return;
    last = letter.letter;
    p.jump(letter);
  };
  return (
    <View
      testID="letter-rail"
      ref={(n) => (node = n)}
      onLayout={measure}
      onMoveShouldSetResponder={(_, g) => Math.abs(g.dy) > 4}
      onResponderGrant={(e) => {
        last = undefined;
        pick(e.pageY);
        return true;
      }}
      onResponderMove={(e) => pick(e.pageY)}
      style={{ width: railWidth, paddingVertical: pad }}
    >
      <Each of={p.letters} key={(l) => l.letter}>
        {(l) => (
          <Tap
            id={"letter-" + (l().letter === "#" ? "hash" : l().letter)}
            label={t("Jump to {letter}", { letter: l().letter })}
            selected={p.active === l().letter}
            press={() => p.jump(l())}
            hover={{ backgroundColor: ink.hover }}
            style={{
              flex: 1,
              minHeight: 0,
              maxHeight: slot,
              justifyContent: "center",
              alignItems: "flex-end",
              paddingRight: 14,
              borderRadius: radius.button,
            }}
          >
            <Text
              style={[
                type.mono,
                {
                  fontSize: 10,
                  letterSpacing: 0.4,
                  color: p.active === l().letter ? ink.accent : ink.muted,
                  fontWeight: p.active === l().letter ? 760 : 560,
                },
              ]}
            >
              {l().letter}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

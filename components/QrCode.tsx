import { Canvas, computed, View } from "nsh";
import { t } from "../i18n";
import { qrCode } from "../player/qr";
import { rounding } from "../theme";

/** A code that a phone scans. Always black on white: many scanners read nothing else. */
export function QrCode(p: { id: string; text: string; size: number }) {
  const grid = computed(() => qrCode(p.text));
  return (
    <View
      testID={p.id}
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

// The way through a strip that scrolls sideways: whole items at a time, from two arrows.
import { View } from "nsh";
import { t } from "../i18n";
import { row } from "../theme";
import { Circle } from "./Controls";

/** Where the strip goes when it moves by as many whole items as show at once. */
export function stripStop(
  p: { x: number; max: number; step: number; room: number; direction: number },
) {
  const n = Math.max(1, Math.floor(p.room / p.step));
  return Math.max(0, Math.min(p.max, (Math.round(p.x / p.step) + p.direction * n) * p.step));
}

export function StripArrows(p: {
  id: string;
  title: string;
  x: number;
  max: number;
  move: (direction: number) => void;
}) {
  return (
    <View style={row}>
      <Circle
        id={p.id + "-prev"}
        label={t("Previous {title}", { title: p.title })}
        icon="left"
        disabled={p.x < 2}
        press={() => p.move(-1)}
        size={18}
      />
      <Circle
        id={p.id + "-next"}
        label={t("More {title}", { title: p.title })}
        icon="right"
        disabled={p.x >= p.max - 2}
        press={() => p.move(1)}
        size={18}
      />
    </View>
  );
}

// The round play mark on the cards of mixes and stations.
import { View } from "nsh";
import { Icon } from "../../components/Icon";
import { center, ink, radius, reduceMotion } from "../../theme";

export function PlayMark(p: { starting: boolean }) {
  return (
    <View
      style={[center, {
        alignSelf: "flex-end",
        width: 35,
        height: 35,
        borderRadius: radius.round,
        backgroundColor: ink.artPill,
      }]}
    >
      <View
        style={p.starting && !reduceMotion()
          ? {
            animationName: "spin",
            animationDuration: 1000,
            animationTimingFunction: "linear",
            animationIterationCount: "infinite",
            animationFrameRate: 30,
          }
          : undefined}
      >
        <Icon name={p.starting ? "restart" : "play"} size={15} color={ink.onArt} />
      </View>
    </View>
  );
}

// The round play mark on the cards of mixes and stations.
import { View } from "nsh";
import { Icon } from "../../components/Icon";
import { center, ink, radius } from "../../theme";

export function PlayMark() {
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
      <Icon name="play" size={15} color={ink.onArt} />
    </View>
  );
}

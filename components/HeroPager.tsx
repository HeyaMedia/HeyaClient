import { Text, View } from "nsh";
import { ink, inset, row, type, width } from "../theme";
import { TrailerSound } from "./BannerTrailer";
import { Circle, Tap } from "./Controls";

/** A narrow banner has no room for the pager beside its buttons. */
const stacked = () => width() < 1000;

/** The place in the banner's titles, and the way to the others. */
export function HeroPager(p: { index?: number; count?: number; select: (index: number) => void }) {
  const pick = (delta: number) => p.select(((p.index ?? 0) + delta + p.count!) % p.count!);
  return (
    <View
      style={[row, {
        gap: 10,
        position: stacked() ? "relative" : "absolute",
        alignSelf: "flex-end",
        right: inset(),
        bottom: stacked() ? 0 : 29,
        marginTop: stacked() ? 10 : 0,
      }]}
    >
      <TrailerSound />
      <Text style={[type.mono, { color: ink.secondary, marginRight: 6 }]}>
        {String((p.index ?? 0) + 1).padStart(2, "0")}
        {" / "}
        {String(p.count ?? 0).padStart(2, "0")}
      </Text>
      <View style={row}>
        <Each of={Array.from({ length: p.count ?? 0 }, (_, i) => i)}>
          {(i) => (
            <Tap
              label={"Featured title " + (i() + 1)}
              press={() => p.select(i())}
              style={{ paddingHorizontal: 4, height: 44, justifyContent: "center" }}
              hover={{ opacity: 0.7 }}
            >
              <View
                style={{
                  borderRadius: 4,
                  height: 6,
                  width: p.index === i() ? 25 : 6,
                  backgroundColor: p.index === i() ? ink.onArt : ink.track,
                }}
              />
            </Tap>
          )}
        </Each>
      </View>
      <Circle
        id="previous-feature"
        label="Previous featured title"
        icon="left"
        filled
        press={() => pick(-1)}
      />
      <Circle
        id="next-feature"
        label="Next featured title"
        icon="right"
        filled
        press={() => pick(1)}
      />
    </View>
  );
}

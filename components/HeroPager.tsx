import { computed, signal, Text, View } from "nsh";
import { t } from "../i18n";
import { ink, inset, radius, row, type, width } from "../theme";
import { TrailerSound } from "./BannerTrailer";
import { Circle, Tap } from "./Controls";

/** The place in the banner's titles, and the way to the others. */
export function HeroPager(p: { index?: number; count?: number; select: (index: number) => void }) {
  // Measured, as a sidebar or a pinned queue takes its part of the window.
  const room = signal(width());
  /** A narrow banner has no room for the pager beside its buttons. */
  const stacked = computed(() => room() < 1100);
  const pick = (delta: number) => p.select(((p.index ?? 0) + delta + p.count!) % p.count!);
  return (
    <>
      <View
        onLayout={(e) => room.set(e.bounds.size.width)}
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 0 }}
      />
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
        {/* Its own ground, so that it reads on every picture. */}
        <View
          style={[row, {
            height: 44,
            paddingLeft: 14,
            paddingRight: 8,
            borderRadius: radius.round,
            backgroundColor: ink.artPill,
          }]}
        >
          <Text style={[type.mono, { color: ink.onArt, marginRight: 8 }]}>
            {String((p.index ?? 0) + 1).padStart(2, "0")}
            {" / "}
            {String(p.count ?? 0).padStart(2, "0")}
          </Text>
          <Each of={Array.from({ length: p.count ?? 0 }, (_, i) => i)}>
            {(i) => (
              <Tap
                label={t("Featured title {value}", { value: i() + 1 })}
                press={() => p.select(i())}
                style={{ paddingHorizontal: 4, height: 44, justifyContent: "center" }}
                hover={{ opacity: 0.7 }}
              >
                <View
                  style={{
                    borderRadius: 4,
                    height: 6,
                    opacity: p.index === i() ? 1 : 0.45,
                    width: p.index === i() ? 25 : 6,
                    backgroundColor: ink.onArt,
                  }}
                />
              </Tap>
            )}
          </Each>
        </View>
        <Circle
          id="previous-feature"
          label={t("Previous featured title")}
          icon="left"
          filled
          press={() => pick(-1)}
        />
        <Circle
          id="next-feature"
          label={t("Next featured title")}
          icon="right"
          filled
          press={() => pick(1)}
        />
      </View>
    </>
  );
}

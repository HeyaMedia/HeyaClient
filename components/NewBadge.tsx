// The number of new podcast episodes beside a way to them.
import { computed, Text, View } from "nsh";
import { plural } from "../i18n";
import { newCount } from "../api/newEpisodes";
import { curve, ink, type } from "../theme";

export function NewBadge(p: { over?: boolean }) {
  const any = computed(() => !!newCount());
  return (
    <View style={p.over ? { position: "absolute", top: 3, right: 6 } : undefined}>
      {any()
        ? (
          <View
            testID="new-episodes-badge"
            accessibilityLabel={plural(newCount()!, "{n} new episodes", "{n} new episodes")}
            style={{
              minWidth: 18,
              height: 18,
              paddingHorizontal: 5,
              borderRadius: 9,
              borderCurve: curve(),
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: ink.accent,
            }}
          >
            <Text style={[type.label, { fontSize: 11, color: ink.frame }]}>
              {newCount()! > 99 ? "99+" : String(newCount())}
            </Text>
          </View>
        )
        : null}
    </View>
  );
}

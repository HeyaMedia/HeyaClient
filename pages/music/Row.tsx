import { Text, View } from "nsh";
import { ArtView, Tap } from "../../components/Controls";
import type { SymbolName } from "../../components/Icon";
import type { Art } from "../../model";
import { compact, ink, rounding, row, type } from "../../theme";

export const musicRowHeight = 61;

/** An album or an artist as one line of a list. `facts` stand at its right in a wide window. */
export function MusicRow(p: {
  id: string;
  label: string;
  title: string;
  about: string;
  facts: { id: string; text: string; width: number }[];
  art?: Art;
  icon: SymbolName;
  press: () => void;
}) {
  return (
    <View style={{ height: musicRowHeight, paddingBottom: 1 }}>
      <View
        style={{
          position: "absolute",
          left: 12,
          right: 12,
          bottom: 0,
          height: 1,
          opacity: 0.6,
          backgroundImage: ink.ruleFade,
        }}
      />
      <Tap
        id={p.id}
        label={p.label}
        press={p.press}
        hover={{ backgroundColor: ink.hover }}
        style={[row, { flex: 1, gap: 14, paddingHorizontal: 12, ...rounding.button }]}
      >
        <View style={{ width: 44, height: 44 }}>
          <ArtView src={p.art} radius={6} fallbackIcon={p.icon} stands />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>{p.about}</Text>
        </View>
        {compact() ? null : (
          <Each of={p.facts} key={(fact) => fact.id}>
            {(fact) => (
              <Text
                style={[type.meta, {
                  width: fact().width,
                  textAlign: "right",
                  numberOfLines: 1,
                  fontVariant: ["tabular-nums"],
                }]}
              >
                {fact().text}
              </Text>
            )}
          </Each>
        )}
      </Tap>
    </View>
  );
}

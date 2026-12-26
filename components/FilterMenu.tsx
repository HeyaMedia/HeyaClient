// A chip among the filters that opens a list, for choices that are too many for chips.
import { Text, View } from "nsh";
import { eases, ink, radius, row, type } from "../theme";
import { Icon } from "./Icon";
import { MenuButton, type MenuChoice } from "./Menu";

export function FilterMenu(p: {
  id: string;
  /** What shows on the chip: the choice, or what there is to choose. */
  label: string;
  /** For screen readers. */
  about: string;
  /** Something of the list is chosen. */
  on: boolean;
  items: MenuChoice[];
  choose: (id: string) => void;
}) {
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={p.about}
      items={p.items}
      onSelect={(e) => p.choose(e.id)}
      hoverStyle={{ backgroundColor: ink.hover }}
      style={[eases(), row, {
        gap: 8,
        height: 40,
        paddingHorizontal: 16,
        borderRadius: radius.round,
        backgroundColor: p.on ? ink.selected : ink.surface,
      }]}
    >
      <Text style={[type.label, { color: p.on ? ink.accent : ink.secondary }]}>{p.label}</Text>
      <View style={{ transform: [{ rotate: "90deg" }] }}>
        <Icon name="right" size={12} color={ink.muted} />
      </View>
    </MenuButton>
  );
}

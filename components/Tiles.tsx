import { signal, Text, untracked, View } from "nsh";
import { eases, ink, inset, mainWidth, rounding, row, slab, type } from "../theme";
import { capitals } from "../i18n";
import { Tap, Tip } from "./Controls";
import { Icon } from "./Icon";
import { MenuButton, type MenuChoice } from "./Menu";

export interface Cell {
  label: string;
  value: string;
  note?: string;
  color?: string;
  id?: string;
  items?: MenuChoice[];
  choose?: (id: string) => void;
}

/** Short groups of facts on the artwork. Only the choices have a button. */
export function MediaFacts(p: { cells: Cell[]; id?: string }) {
  const content = (c: () => Cell) => (
    <>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(c().label)}</Text>
      <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
        <Text style={[type.label, { color: c().color ?? ink.text }]}>{c().value}</Text>
        {c().note ? <Text style={type.meta}>{c().note}</Text> : null}
        {c().items ? <Icon name="sort" size={13} color={ink.accent} /> : null}
      </View>
    </>
  );
  return (
    <View
      testID={p.id}
      style={[row, { paddingHorizontal: inset(), gap: 28, rowGap: 10, flexWrap: "wrap" }]}
    >
      <Each of={p.cells} key={(c) => c.label + (c.items ? "-menu" : "")}>
        {(c) => {
          const spoken = () => c().label + ": " + c().value + (c().note ? ", " + c().note : "");
          return untracked(c).items
            ? (
              <MenuButton
                testID={c().id}
                accessibilityLabel={spoken()}
                items={c().items!}
                onSelect={(e) => c().choose?.(e.id)}
                boxStyle={{ maxWidth: "100%" }}
                style={[eases(), {
                  gap: 4,
                  paddingVertical: 8,
                  paddingHorizontal: 14,
                  ...rounding.button,
                  backgroundColor: ink.ghost,
                }]}
                hoverStyle={{ backgroundColor: ink.hover }}
              >
                {content(c)}
              </MenuButton>
            )
            : (
              <View accessible accessibilityLabel={spoken()} style={{ gap: 4, maxWidth: "100%" }}>
                {content(c)}
              </View>
            );
        }}
      </Each>
    </View>
  );
}

/** A figure with its unit or comparison. */
export function NumberTile(p: { cell: Cell; press?: () => void; tip?: string; width?: number }) {
  const narrow = () => mainWidth() - inset() * 2 < 680;
  const size = () => ({
    flexGrow: p.width ? 0 : 1,
    flexBasis: p.width ?? (narrow() ? 120 : 155),
    minWidth: 0,
  });
  const box = () => ({
    gap: 4,
    padding: 16,
    ...rounding.card,
    backgroundColor: ink.surface,
    ...slab(),
    borderWidth: 1,
    borderColor: ink.rule,
  });
  const spoken = () => p.cell.label + ": " + p.cell.value + (p.cell.note ? ", " + p.cell.note : "");
  const content = () => (
    <>
      <View style={[row, { gap: 6 }]}>
        <Text style={[type.meta, { flex: 1, fontSize: 14, color: ink.secondary }]}>
          {p.cell.label}
        </Text>
        {p.press ? <Icon name="right" size={14} color={ink.muted} /> : null}
      </View>
      <Text
        style={[type.figure, {
          fontSize: p.cell.value.length > 10 ? (narrow() ? 18 : 22) : narrow() ? 23 : 30,
          color: p.cell.color ?? ink.text,
        }]}
      >
        {p.cell.value}
      </Text>
      {p.cell.note ? <Text style={type.meta}>{p.cell.note}</Text> : null}
    </>
  );
  if (p.press) {
    return (
      <Tap id={p.cell.id} label={spoken()} press={p.press} style={[size(), box()]}>
        {content()}
      </Tap>
    );
  }
  return (
    <View
      accessible
      accessibilityLabel={spoken()}
      testID={p.cell.id}
      tooltip={p.tip ? <Tip label={p.tip} /> : undefined}
      style={[size(), box()]}
    >
      {content()}
    </View>
  );
}

export function Tiles(p: { cells: Cell[]; inside?: boolean; id?: string }) {
  const width = signal(0);
  const gap = 12;
  // The last row keeps the same column widths even when it has only one figure.
  const column = () => {
    if (!width()) return;
    const minimum = width() < 680 ? 132 : 155;
    const fit = Math.floor((width() + gap) / (minimum + gap));
    const columns = Math.max(1, Math.min(p.cells.length, fit));
    return Math.floor((width() + gap) / columns) - gap;
  };
  return (
    <View testID={p.id} style={{ paddingHorizontal: p.inside ? 0 : inset() }}>
      <View
        onLayout={(e) => width.set(e.bounds.size.width)}
        style={{ flexDirection: "row", flexWrap: "wrap", gap, maxWidth: 1280 }}
      >
        <Each of={p.cells} key={(c) => c.label}>
          {(cell) => <NumberTile cell={cell()} width={column()} />}
        </Each>
      </View>
    </View>
  );
}

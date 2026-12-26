// The optional columns of song lists, chosen once for every list on this device.
import { signal, Storage, Text, untracked, View } from "nsh";
import { t } from "../i18n";

import { compact, eases, ink, mainWidth, rounding, row, type } from "../theme";
import { MenuButton } from "./Menu";
import { Icon } from "./Icon";

/** In the order they stand in a row. `width` is a flexible column's least. */
const choices = () => ([
  { id: "album", label: t("Album"), width: 150 },
  { id: "year", label: t("Year"), width: 44 },
  { id: "added", label: t("Date added"), width: 104 },
  { id: "plays", label: t("Plays"), width: 52 },
  { id: "played", label: t("Last played"), width: 104 },
  { id: "rating", label: t("Rating"), width: 88 },
] as const);
export type TrackColumn = (ReturnType<typeof choices>)[number]["id"];
export const columnWidth = (id: TrackColumn) => choices().find((c) => c.id === id)!.width;

const key = "heya.track-columns";
const picked = signal<readonly TrackColumn[]>(["album", "year", "added", "rating"]);
void Storage.getItem(key).catch(() => null).then((saved) => {
  try {
    const ids: unknown = JSON.parse(saved ?? "null");
    if (Array.isArray(ids)) {
      picked.set(choices().map((c) => c.id).filter((id) => ids.includes(id)));
    }
  } catch { /* A damaged value leaves the default columns. */ }
});

/** Whether the lists show a column. Narrow windows leave out the ones that do not fit. */
export function showsColumn(id: TrackColumn) {
  if (compact() || !picked().includes(id)) return false;
  // The number, art, title, heart, menu, time and page edges come first.
  let left = mainWidth() - 540;
  for (const choice of choices()) {
    if (!picked().includes(choice.id)) continue;
    const fits = left >= choice.width + 14;
    if (choice.id === id) return fits;
    if (fits) left -= choice.width + 14;
  }
  return false;
}

export function ColumnsButton() {
  return (
    <>
      {compact() ? null : (
        <MenuButton
          testID="columns"
          accessibilityLabel={t("Columns")}
          several
          stay
          items={choices().map(({ id, label }) => ({ id, label, checked: picked().includes(id) }))}
          onSelect={(e) => {
            const now = untracked(picked);
            const next = choices().map((c) => c.id).filter((id) =>
              id === e.id ? !now.includes(id) : now.includes(id)
            );
            picked.set(next);
            void Storage.setItem(key, JSON.stringify(next)).catch(() => {});
          }}
          hoverStyle={{ backgroundColor: ink.hover }}
          style={[eases(), row, {
            minHeight: 36,
            gap: 8,
            paddingHorizontal: 12,
            ...rounding.button,
            borderWidth: 1,
            borderColor: ink.rule,
          }]}
        >
          <Icon name="grid" size={14} color={ink.secondary} />
          <Text style={[type.label, { fontSize: 13 }]}>{t("Columns")}</Text>
          <View style={{ transform: [{ rotate: "90deg" }] }}>
            <Icon name="right" size={12} color={ink.muted} />
          </View>
        </MenuButton>
      )}
    </>
  );
}

// The one list button of a page: My list and every named list in one menu.
import { cleanup, computed, signal, Text, untracked } from "nsh";
import { toneScope } from "./ArtTone";
import { plural, t } from "../i18n";

import { ensureLists, namedLists, toggleListItem } from "../api/lists";
import { saved } from "../store";
import { center, compact, handheld, ink, radius, raised, rounding, row, type } from "../theme";
import { NewListDialog, toggleList } from "./Cards";
import { MenuButton, type MenuChoice } from "./Menu";
import { Icon } from "./Icon";

/** Whether someone picks or names a list. A page that is still opening waits with its swap. */
export const pickingList = signal(false);

export function ListButton(p: {
  titleId: string;
  titleName: string;
  /** Only the icon, for a narrow bar. */
  small?: boolean;
}) {
  void ensureLists();
  const creating = signal(false);
  cleanup(() => pickingList.set(false));
  const holding = computed(() => [
    ...(saved().includes(p.titleId) ? [t("My list")] : []),
    ...namedLists().filter((l) => l.items.includes(p.titleId)).map((l) => l.name),
  ]);
  const listed = () => holding().length > 0;
  const tone = toneScope();
  const items = computed<MenuChoice[]>(() => [
    { id: "saved", label: t("My list"), checked: saved().includes(p.titleId) },
    // The rules of a smart list decide what it holds.
    ...namedLists().filter((l) => !l.rules).map((l) => ({
      id: "list:" + l.id,
      label: l.name,
      checked: l.items.includes(p.titleId),
    })),
    { id: "new-list", label: t("New list…"), icon: "plus", divided: true },
  ]);
  return (
    <>
      <MenuButton
        testID={p.small ? "bar-add-to-list" : "add-to-list"}
        accessibilityLabel={listed()
          ? t("{titleName} is in {holding}", {
            titleName: p.titleName,
            holding: holding().join(", "),
          })
          : t("Add {titleName} to a list", { titleName: p.titleName })}
        items={items()}
        several
        opened={() => pickingList.set(true)}
        // "New list…" closes the menu and then opens its dialog.
        closed={() => setTimeout(() => pickingList.set(untracked(creating)), 0)}
        onSelect={(e) => {
          if (e.id === "saved") toggleList(p.titleId);
          else if (e.id === "new-list") creating.set(true);
          else void toggleListItem(e.id.slice(5), p.titleId, p.titleName);
        }}
        lit
        style={[row, center, {
          gap: 9,
          minHeight: p.small ? 39 : 46,
          paddingHorizontal: p.small ? 11 : 18,
          ...rounding.button,
          // On a phone it stands in a row of round buttons.
          ...(handheld() && {
            width: 44,
            minHeight: 44,
            paddingHorizontal: 0,
            borderRadius: radius.round,
          }),
          backgroundColor: listed() ? tone().selected : ink.glass,
          ...raised("raised", tone()),
        }]}
      >
        <Icon
          name={listed() ? "queue" : "plus"}
          size={19}
          color={listed() ? tone().accent : ink.text}
        />
        {p.small || compact() ? null : (
          <Text
            style={[type.label, {
              fontSize: 15,
              maxWidth: 200,
              numberOfLines: 1,
              color: listed() ? tone().accent : ink.text,
            }]}
          >
            {holding().length > 1
              ? plural(holding().length, "In {n} lists", "In {n} lists")
              : listed()
              ? t("In {holding}", { holding: holding()[0] })
              : t("Add to list")}
          </Text>
        )}
      </MenuButton>
      {creating()
        ? (
          <NewListDialog
            titleId={p.titleId}
            titleName={p.titleName}
            close={() => {
              creating.set(false);
              pickingList.set(false);
            }}
          />
        )
        : null}
    </>
  );
}

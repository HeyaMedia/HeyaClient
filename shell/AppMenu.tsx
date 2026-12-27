// The application menu on Windows and Linux: one button in the bar with the menus that macOS
// shows in its menu bar. Their shortcuts work without it (`Menu.setApplicationMenu` in App.tsx).
import { currentWindow, Menu, type MenuItem, type MenuRole } from "nsh/desktop";
import { t } from "../i18n";
import { Icon } from "../components/Icon";
import { MenuButton, type MenuChoice } from "../components/Menu";
import { center, ink, radius } from "../theme";
import { appMenu } from "./menus";

const keyNames: Record<string, string> = {
  mod: "Ctrl",
  ctrl: "Ctrl",
  shift: "Shift",
  left: "←",
  right: "→",
  up: "↑",
  down: "↓",
  plus: "+",
  minus: "−",
};
const keys = (shortcut?: string) =>
  shortcut?.split("+").map((key) => keyNames[key] ?? key.toUpperCase()).join(" ");

/** Every field that an item of `appMenu` can have. */
interface Entry {
  type?: string;
  role?: MenuRole;
  label?: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  submenu?: Items;
  onSelect?: () => void;
}
type Items = readonly (MenuItem | null | undefined | false)[];

/** The menus as rows, and what each row does by its ID. */
function rows(items: Items) {
  const runs = new Map<string, () => void>();
  const read = (items: Items, path: string) => {
    const found: MenuChoice[] = [];
    let divided = false;
    items.forEach((one, at) => {
      if (!one) return;
      const item = one as Entry;
      if (item.type === "separator") {
        divided = found.length > 0;
        return;
      }
      const id = path + at;
      const { role } = item;
      const act = item.onSelect ?? (role ? () => Menu.perform(role) : undefined);
      if (act) runs.set(id, () => act());
      found.push({
        id,
        label: item.label ?? "",
        note: keys(item.shortcut),
        checked: item.checked,
        disabled: item.disabled,
        divided,
        items: item.submenu ? read(item.submenu, id + ".") : undefined,
      });
      divided = false;
    });
    return found;
  };
  return { found: read(items, ""), runs };
}

export function AppMenu() {
  const win = currentWindow();
  const menu = () => rows(appMenu(win, win.state()?.mode === "fullScreen", true));
  return (
    <MenuButton
      testID="app-menu"
      accessibilityLabel={t("Menu")}
      items={menu().found}
      several
      onSelect={(e) => menu().runs.get(e.id)?.()}
      boxStyle={{ borderRadius: radius.round }}
      hoverStyle={{ backgroundColor: ink.hover }}
      style={[center, { width: 44, height: 44, borderRadius: radius.round }]}
    >
      <Icon name="menu" size={20} />
    </MenuButton>
  );
}

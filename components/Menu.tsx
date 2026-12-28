// The app's one menu. A button that chooses among things gives its list to `MenuButton`;
// a menu of actions puts `MenuRow`s in a `Menu` with `menuSurface`. Both look the same.
// The toolkit places the menu, keeps it inside the window and hears the keys: arrows,
// Home, End, Return, Escape and typing.
import {
  computed,
  type JSX,
  Scroll,
  signal,
  type StyleProp,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
  windowSize,
} from "nsh";
import { Input, Menu, MenuItem, type MenuProps, MenuSeparator, Submenu } from "nsh/base";
import { t } from "../i18n";
import {
  curve,
  eases,
  handheld,
  ink,
  pane,
  popupGlass,
  radius,
  risen,
  rounding,
  row,
  sheetPane,
  sunken,
  type,
} from "../theme";
import { toneScope } from "./ArtTone";
import { cornersOf, Glow, iconTip, menuRing } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import { PhoneMenuButton } from "./PhoneMenu";

export interface MenuChoice {
  /** What `onSelect` hears. */
  id: string;
  label: string;
  /** Before the label, such as an episode's number. */
  lead?: string;
  icon?: SymbolName;
  /** Small text at the end of the row: a codec, "Forced", "Watched". */
  note?: string;
  /** Chosen, or switched on. Left out for a plain action. */
  checked?: boolean;
  disabled?: boolean;
  /** Deletes or removes something for good. */
  danger?: boolean;
  /** Starts a new group: a line above the row. */
  divided?: boolean;
  /** Opens beside the row. */
  items?: MenuChoice[];
}

/** The box of every menu. Getters read the theme as a menu opens. */
/** A menu's surface. Call it in the prop, so that an open page follows the theme. */
export const menuSurface = (): ViewStyle => ({
  ...pane("menu", true),
  ...rounding.card,
  padding: 6,
  borderWidth: 1,
  borderColor: ink.rule,
  minWidth: 200,
  maxWidth: 420,
  maxHeight: 460,
  // A phone shows it as a sheet at the bottom of the window.
  ...(handheld() && {
    ...sheetPane(),
    maxWidth: undefined,
    maxHeight: Math.round(windowSize().height * 0.8),
    paddingTop: 12,
    paddingBottom: "env(safe-area-inset-bottom)",
    borderBottomWidth: 0,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  }),
});

const searchBox: ViewStyle = {
  height: 36,
  gap: 10,
  marginBottom: 6,
  paddingHorizontal: 12,
  get borderRadius() {
    return radius.button;
  },
  get borderCurve() {
    return curve();
  },
  get backgroundColor() {
    return ink.glass;
  },
  get boxShadow() {
    return sunken().boxShadow;
  },
};
/** From this many rows a list has a field to search it. */
const searchable = 12;

/** What a row shows, also for lists that are not a menu, such as the path's. */
export function MenuLine(p: Omit<MenuChoice, "id">) {
  const tone = toneScope();
  const color = () => p.danger ? ink.poor : p.checked ? tone().accent : ink.text;
  return (
    <>
      {p.lead
        ? (
          <Text
            style={[type.mono, {
              minWidth: 26,
              fontSize: 11,
              color: p.checked ? tone().accent : ink.muted,
            }]}
          >
            {p.lead}
          </Text>
        )
        : null}
      {p.icon
        ? (
          <Icon
            name={p.icon}
            size={handheld() ? 19 : 15}
            color={p.danger ? ink.poor : ink.secondary}
          />
        )
        : null}
      <Text
        style={[type.label, {
          fontSize: handheld() ? 16 : 13,
          flexGrow: 1,
          flexShrink: 1,
          numberOfLines: 1,
          color: color(),
        }]}
      >
        {p.label}
      </Text>
      {p.note
        ? <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>{p.note}</Text>
        : null}
      {p.items
        ? <Icon name="right" size={12} color={ink.muted} />
        : p.checked
        ? <Icon name="check" size={13} color={tone().accent} />
        : null}
    </>
  );
}

/** A row of a menu, or of a list that looks like one. One chosen row is marked by its surface. */
export const lineStyle = (
  p: { checked?: boolean; disabled?: boolean; single?: boolean },
): StyleProp<ViewStyle> => [row, {
  gap: handheld() ? 14 : 10,
  minHeight: handheld() ? 48 : 36,
  paddingVertical: 7,
  paddingHorizontal: handheld() ? 14 : 12,
  ...rounding.button,
  opacity: p.disabled ? 0.45 : 1,
  backgroundColor: p.checked && p.single ? ink.selected : ink.clear,
}];

export function MenuRow(
  p: Omit<MenuChoice, "id"> & {
    id: string;
    /** One of several, of which one is chosen. */
    single?: boolean;
    /** The menu stays open for the next choice. */
    stay?: boolean;
    run?: () => void;
    focused?: () => void;
    node?: (node: ViewRef) => void;
  },
) {
  const tone = toneScope();
  return (
    <MenuItem
      ref={(node) => p.node?.(node)}
      testID={p.id}
      role={p.single && p.checked !== undefined ? "menuitemradio" : undefined}
      accessibilityLabel={[p.label, p.note].filter(Boolean).join(", ")}
      checked={p.items ? undefined : p.checked}
      disabled={p.disabled}
      destructive={p.danger}
      closeOnSelect={!p.stay}
      onSelect={() => p.run?.()}
      onFocusIn={() => p.focused?.()}
      style={[
        eases(),
        lineStyle(p),
        p.checked && p.single && { backgroundColor: tone().selected },
      ]}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusStyle={{ backgroundColor: ink.hover }}
    >
      <MenuLine
        lead={p.lead}
        icon={p.icon}
        label={p.label}
        note={p.note}
        checked={p.checked}
        danger={p.danger}
        items={p.items}
      />
    </MenuItem>
  );
}

export function MenuDivider() {
  return (
    <MenuSeparator
      style={{ height: 1, marginVertical: 5, marginHorizontal: 8, backgroundColor: ink.rule }}
    />
  );
}

function Rows(p: {
  items: MenuChoice[];
  single: boolean;
  stay?: boolean;
  choose: (id: string) => void;
  /** Hears the chosen row, where the menu opens. */
  chosen?: (node: ViewRef) => void;
  focused?: (id: string) => void;
}) {
  const line = (item: () => MenuChoice) => (
    <MenuRow
      {...item()}
      id={"choice-" + item().label}
      single={p.single}
      stay={p.stay}
      run={() => p.choose(item().id)}
      focused={() => p.focused?.(item().id)}
      node={(node) => {
        if (untracked(item).checked) p.chosen?.(node);
      }}
    />
  );
  return (
    // By place: a row that is built again loses the keyboard focus, and with it the menu
    // closes. The rows of an open menu change when a fuller answer arrives.
    <Each of={p.items} key={(_, at) => at}>
      {(item) => (
        <View>
          {item().divided ? <MenuDivider /> : null}
          {item().items
            ? (
              <Submenu trigger={line(item)}>
                <Rows items={item().items!} single={p.single} choose={p.choose} />
              </Submenu>
            )
            : line(item)}
        </View>
      )}
    </Each>
  );
}

export interface MenuButtonProps {
  testID?: string;
  accessibilityLabel: string;
  items: MenuChoice[];
  /** Several rows can be on at once, such as columns. Otherwise one is chosen. */
  several?: boolean;
  /** The menu stays open for the next choice. */
  stay?: boolean;
  onSelect: (e: { id: string }) => void;
  /** Each time the menu opens, for choices that may have changed since. */
  opened?: () => void;
  closed?: () => void;
  placement?: MenuProps["placement"];
  align?: MenuProps["align"];
  style?: StyleProp<ViewStyle>;
  hoverStyle?: StyleProp<ViewStyle>;
  /** An icon alone: its label shows as a tooltip, and it lights up under the pointer. */
  tip?: boolean;
  /** It is raised: light fades in over it, and its own color stays. */
  lit?: boolean;
  /** How the button sits among its neighbors, such as `flexGrow`, and its focus ring's corners. */
  boxStyle?: StyleProp<ViewStyle>;
  ref?: (node: ViewRef) => void;
  children: JSX.Element;
}

/**
 * A button that opens a list to choose from, under its left edge. The list opens at the
 * chosen row, and has a search field when it is long.
 */
export function MenuButton(p: MenuButtonProps) {
  if (untracked(handheld)) return <PhoneMenuButton {...p} />;
  const query = signal("");
  const open = signal(false);
  const focus = menuRing();
  const tip = iconTip(() => p.accessibilityLabel);
  const over = signal(false);
  const tone = toneScope();
  // A text field takes the arrow keys and typing from the menu, so it is there only once
  // it is asked for.
  const searching = signal(false);
  let chosen: ViewRef | undefined;
  /** The row that has the keyboard focus. */
  let at: string | undefined;
  // One submenu alone needs no step of its own.
  const items = computed(() => (p.items.length === 1 && p.items[0].items) || p.items);
  const long = computed(() => items().length > searchable);
  const found = computed(() => {
    const text = query().trim().toLowerCase();
    return text
      ? items().filter((i) =>
        [i.lead, i.label, i.note].filter(Boolean).join(" ").toLowerCase().includes(text)
      )
      : items();
  });
  const shut = () => {
    open.set(false);
    query.set("");
    searching.set(false);
    p.closed?.();
  };
  /** Return in the search field takes the row under the pointer, else the first one found. */
  const take = () => {
    const rows = untracked(found);
    const hit = rows.find((i) => i.id === at) ??
      (untracked(query).trim() ? rows[0] : undefined);
    if (!hit || hit.disabled || hit.items) return;
    shut();
    p.onSelect({ id: hit.id });
  };
  return (
    <Menu
      accessibilityLabel={p.accessibilityLabel}
      tooltip={p.tip && !open() ? tip.tooltip() : undefined}
      placement={p.placement}
      align={p.align ?? "start"}
      offset={4}
      margin={10}
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      open={open()}
      style={[{ ...rounding.button }, p.boxStyle]}
      onFocusIn={() => {
        focus.focus();
        tip.focus();
      }}
      onFocusOut={() => {
        focus.blur();
        tip.blur();
      }}
      onOpenChange={(e) => {
        at = undefined;
        if (e.open) {
          open.set(true);
          p.opened?.();
        } else shut();
      }}
      onOpen={() => {
        chosen?.reveal({ vertical: "center", animated: false });
        chosen?.focus();
      }}
      trigger={
        <View
          ref={(node) => p.ref?.(node)}
          testID={p.testID}
          accessibilityLabel={p.accessibilityLabel}
          style={[eases(), p.style, focus.style()]}
          onMouseEnter={() => over.set(true)}
          onMouseLeave={() => over.set(false)}
          hoverStyle={p.lit
            ? risen("raised", tone())
            : p.hoverStyle ?? (p.tip ? { backgroundColor: ink.hover } : undefined)}
        >
          {p.lit ? <Glow on={over()} color={tone().light} shape={cornersOf(p.style)} /> : null}
          {p.children}
        </View>
      }
    >
      {long() && !searching()
        ? (
          <MenuItem
            testID="menu-search"
            accessibilityLabel={t("Search this list")}
            closeOnSelect={false}
            onSelect={() => searching.set(true)}
            style={[eases(), row, searchBox]}
            hoverStyle={{ backgroundColor: ink.hover }}
            focusStyle={{ backgroundColor: ink.hover }}
          >
            <Icon name="search" size={14} color={ink.muted} />
            <Text style={[type.label, { fontSize: 13, color: ink.muted }]}>{t("Search")}</Text>
          </MenuItem>
        )
        : null}
      {long() && searching()
        ? (
          <Input
            ref={(node) => queueMicrotask(() => node.focus())}
            testID="menu-query"
            accessibilityLabel={t("Search this list")}
            placeholder={t("Search")}
            value={query()}
            onChange={(e) => {
              at = undefined;
              query.set(e.value);
            }}
            onSubmit={take}
            style={[type.label, searchBox, {
              fontSize: 13,
              color: ink.text,
              placeholderColor: ink.muted,
            }]}
          />
        )
        : null}
      <Scroll style={{ maxHeight: long() ? 380 : 440 }}>
        <Rows
          items={found()}
          single={!p.several}
          stay={p.stay}
          choose={(id) => p.onSelect({ id })}
          chosen={(node) => {
            chosen = node;
          }}
          focused={(id) => {
            at = id;
          }}
        />
        {query() && !found().length
          ? <Text style={[type.meta, { padding: 12 }]}>{t("Nothing found.")}</Text>
          : null}
      </Scroll>
    </Menu>
  );
}

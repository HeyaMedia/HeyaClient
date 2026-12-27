// A menu of the phone layout: a sheet with rows for a thumb. A row with more choices opens them
// in the same sheet, with a way back.
import { computed, type JSX, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { t } from "../i18n";
import { center, ink, radius, row, sunken, type } from "../theme";
import { toneScope } from "./ArtTone";
import { Tap } from "./Controls";
import { onEscape } from "./Escape";
import { Icon } from "./Icon";
import type { MenuButtonProps, MenuChoice } from "./Menu";
import { PhoneSheet } from "./PhoneSheet";

/** From this many rows a list has a field to search it. */
const searchable = 12;

export function PhoneMenuButton(p: MenuButtonProps) {
  const open = signal(false);
  const shut = () => {
    open.set(false);
    p.closed?.();
  };
  return (
    <>
      <View
        ref={(node) => p.ref?.(node)}
        role="button"
        focusable
        testID={p.testID}
        accessibilityLabel={p.accessibilityLabel}
        accessibilityState={{ expanded: open() }}
        onPress={() => {
          p.opened?.();
          open.set(true);
        }}
        activeStyle={{ opacity: 0.72 }}
        style={[p.style, p.boxStyle]}
      >
        {p.children}
      </View>
      {open()
        ? (
          <PhoneChoices
            title={p.accessibilityLabel}
            items={p.items}
            several={p.several}
            stay={p.stay}
            choose={(id) => p.onSelect({ id })}
            close={shut}
          />
        )
        : null}
    </>
  );
}

/** The sheet of a menu. */
export function PhoneChoices(p: {
  title: string;
  /** Stands above the rows, such as the cover and name of what they are about. */
  head?: JSX.Element;
  items: MenuChoice[];
  several?: boolean;
  stay?: boolean;
  choose: (id: string) => void;
  close: () => void;
}) {
  const inside = signal<string[]>([]);
  const query = signal("");
  onEscape(p.close);
  const parent = computed(() => {
    let found: MenuChoice | undefined;
    let rows = p.items.length === 1 && p.items[0].items ? p.items[0].items : p.items;
    for (const id of inside()) {
      found = rows.find((item) => item.id === id);
      rows = found?.items ?? [];
    }
    return { title: found?.label, rows };
  });
  const long = computed(() => parent().rows.length > searchable);
  const shown = computed(() => {
    const text = query().trim().toLowerCase();
    return text
      ? parent().rows.filter((i) =>
        [i.lead, i.label, i.note].filter(Boolean).join(" ").toLowerCase().includes(text)
      )
      : parent().rows;
  });
  const pick = (item: MenuChoice) => {
    if (item.items) {
      query.set("");
      inside.update((path) => [...path, item.id]);
      return;
    }
    // Closing takes this sheet and what it was given away, so it tells first.
    p.choose(item.id);
    if (!p.stay) p.close();
  };
  return (
    <PhoneSheet
      label={p.title}
      title={parent().title ?? (p.head ? undefined : p.title)}
      close={p.close}
      tall={long()}
      scroll
      notice={
        <>
          {!inside().length && p.head ? p.head : null}
          {inside().length
            ? (
              <Tap
                id="menu-back"
                label={t("Back")}
                press={() => inside.update((path) => path.slice(0, -1))}
                style={[row, { gap: 10, minHeight: 44, paddingHorizontal: 20 }]}
              >
                <Icon name="left" size={16} color={ink.secondary} />
                <Text style={[type.label, { color: ink.secondary }]}>{t("Back")}</Text>
              </Tap>
            )
            : null}
          {long()
            ? (
              <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
                <Input
                  testID="menu-query"
                  accessibilityLabel={t("Search this list")}
                  placeholder={t("Search")}
                  value={query()}
                  onChange={(e) => query.set(e.value)}
                  style={[type.label, {
                    height: 46,
                    fontSize: 16,
                    paddingHorizontal: 16,
                    borderRadius: radius.button,
                    backgroundColor: ink.glass,
                    boxShadow: sunken().boxShadow,
                    color: ink.text,
                    placeholderColor: ink.muted,
                  }]}
                />
              </View>
            )
            : null}
        </>
      }
    >
      <View style={{ paddingHorizontal: 8 }}>
        <Each of={shown()} key={(item) => item.id}>
          {(item) => (
            <>
              {item().divided
                ? (
                  <View
                    style={{
                      height: 1,
                      marginVertical: 6,
                      marginHorizontal: 14,
                      backgroundColor: ink.rule,
                    }}
                  />
                )
                : null}
              <SheetRow {...item()} single={!p.several} press={() => pick(item())} />
            </>
          )}
        </Each>
        {query() && !shown().length
          ? <Text style={[type.body, { padding: 14 }]}>{t("Nothing found.")}</Text>
          : null}
      </View>
    </PhoneSheet>
  );
}

export function SheetRow(p: Omit<MenuChoice, "id"> & { single?: boolean; press: () => void }) {
  const tone = toneScope();
  const color = () => p.danger ? ink.poor : p.checked ? tone().accent : ink.text;
  return (
    <Tap
      id={"choice-" + p.label}
      label={[p.label, p.note].filter(Boolean).join(", ")}
      selected={p.checked}
      disabled={p.disabled}
      press={p.press}
      style={[row, {
        gap: 14,
        minHeight: 50,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: 14,
        backgroundColor: p.checked && p.single ? tone().selected : ink.clear,
      }]}
    >
      {p.lead ? <Text style={[type.mono, { minWidth: 28, fontSize: 12 }]}>{p.lead}</Text> : null}
      {p.icon
        ? (
          <View style={[center, { width: 24 }]}>
            <Icon name={p.icon} size={19} color={p.danger ? ink.poor : ink.secondary} />
          </View>
        )
        : null}
      <Text
        style={[type.label, {
          fontSize: 16,
          fontWeight: 560,
          flexGrow: 1,
          flexShrink: 1,
          numberOfLines: 2,
          color: color(),
        }]}
      >
        {p.label}
      </Text>
      {p.note ? <Text style={[type.meta, { numberOfLines: 1 }]}>{p.note}</Text> : null}
      {p.items
        ? <Icon name="right" size={15} color={ink.muted} />
        : p.checked
        ? <Icon name="check" size={17} color={tone().accent} />
        : null}
    </Tap>
  );
}

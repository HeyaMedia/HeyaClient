import {
  cleanup,
  computed,
  fontScale,
  type JSX,
  platform,
  signal,
  Storage,
  Text,
  untracked,
  View,
} from "nsh";
import { capitals, number, t } from "../i18n";
import { FrameTint } from "./FrameTint";
import { WidthHandle } from "./WidthHandle";
import type { Art } from "../model";
import { useBackdrop } from "./Backdrop";
import { openSection, type Tab } from "../store";
import {
  center,
  compact,
  curve,
  handheld,
  ink,
  radius,
  reduceMotion,
  rounding,
  row,
  shownSide,
  sidebarHidden,
  sideWidth,
  sunken,
  type TintName,
  tv,
  type,
} from "../theme";
import { ArtView, Tap } from "./Controls";
import { LiquidArt, type LiquidMark } from "./PlaylistArt";
import { Icon, KindIcon, type SymbolName } from "./Icon";
import { FilterBar, Page } from "./Layout";
import { enterPage, pageArea } from "../shell/focus";
import { offerLinks } from "./sideLinks";

export interface SideLink {
  /** Stays the same in every language, for test IDs and as the key when there is none. */
  name: string;
  /** What stands on the screen; the name when absent. */
  label?: string;
  /** What `active` matches and `onSelect` receives, such as a library's UUID; the name when absent. */
  key?: string;
  icon?: SymbolName;
  /** The icon's own color, for a kind that has one. */
  tint?: TintName;
  cover?: Art;
  /** Drawn art in place of a cover, for a built-in playlist. */
  liquid?: { id: string; covers: readonly Art[]; mark: LiquidMark };
  /** Another link in the sidebar stands for the same page and shows it as chosen. */
  again?: boolean;
  count?: number;
  note?: string;
  id?: string;
  /** Puts the link in a menu for a secondary click. */
  menu?: (link: JSX.Element) => JSX.Element;
  /** Takes songs that are dragged onto the link. */
  drop?: (songs: string[]) => void;
  /** Shown but not pressable, with `note` saying why. */
  disabled?: boolean;
}
export interface SideGroup {
  /** Stays the same in every language, for test IDs and as the page's name. */
  heading?: string;
  /** What stands on the screen; the heading when absent. */
  label?: string;
  /** Shown beside a plain heading, such as the number of playlists. */
  count?: number;
  /** Show the heading as an expandable parent row with this icon. */
  icon?: SymbolName;
  /** The heading opens a page of its own name, and only the chevron folds the links. */
  page?: boolean;
  /** An expandable group starts closed. */
  folded?: boolean;
  /** Stands between the heading and the links while the group is open, such as a search field. */
  tools?: () => JSX.Element;
  links: SideLink[];
}
// Expandable groups stay as the viewer left them on this device.
const closedKey = "heya.sidebar.closed";
const closed = signal<Record<string, boolean>>({});
void Storage.getItem(closedKey).catch(() => null).then((saved) => {
  try {
    const kept: unknown = JSON.parse(saved ?? "null");
    if (!kept || typeof kept !== "object") return;
    const groups = Object.entries(kept).filter(([, shut]) => typeof shut === "boolean");
    closed.update((now) => ({ ...Object.fromEntries(groups), ...now }));
  } catch { /* A damaged value leaves the groups as they start. */ }
});
/** Rows are as tall as a finger needs, and closer together where a pointer picks them. */
const pointed = platform.desktop || platform.os === "web";
const rowHeight = () => (tv() ? 56 : pointed ? 38 : 44);
const linkHeight = () => (tv() ? 56 : pointed ? 33 : 38);
// Each page draws its own sidebar. A section's sidebars share one scroll place,
// so the links stay where they are while the page beside them changes.
const places: Partial<Record<Tab, Record<string, number>>> = {};
/** The narrower column of a small window. */
const slim = () => sideWidth() < 200;
// The bar's sidebar button and View › Hide sidebar act on the page's sidebar.
// The count settles after the render that mounts or removes one.
let count = 0;
const mounted = signal(0);
const settle = () => queueMicrotask(() => mounted.set(count));
/** Whether the page shows a sidebar (reactive). */
export const hasSidebar = () => mounted() > 0;
/** Where a page's own area starts from the left: past the sidebar, on pages with one. */
export const pageStart = () => (hasSidebar() ? sideWidth() : 0);

const shut = (group: SideGroup) => closed()[group.heading!] ?? !!group.folded;
const fold = (group: SideGroup) => {
  const all = { ...untracked(closed), [group.heading!]: !untracked(() => shut(group)) };
  closed.set(all);
  void Storage.setItem(closedKey, JSON.stringify(all)).catch(() => {});
};

const titleOf = (group: SideGroup) => group.label ?? group.heading ?? "";
const labelOf = (link: SideLink) => link.label ?? link.name;

/** The mark at the left of the chosen link. */
export function ChosenBar(p: { left?: number }) {
  return (
    <View
      style={{
        position: "absolute",
        left: p.left ?? 0,
        top: "50%",
        marginTop: -10,
        width: 3,
        height: 20,
        backgroundColor: ink.accent,
        borderRadius: 2,
        boxShadow: ink.chosenGlow,
      }}
    />
  );
}

/** An icon on a tile, which takes no more room in its row than the icon alone. */
export function TileIcon(p: { name: SymbolName; chosen?: boolean; disabled?: boolean }) {
  return (
    <View
      style={[center, {
        width: 27,
        height: 27,
        marginHorizontal: -4,
        borderRadius: 8,
        borderCurve: curve(),
        backgroundImage: p.chosen ? ink.tileChosen : ink.tile,
        boxShadow: p.chosen ? ink.tileGlow : ink.tileShadow,
        opacity: p.disabled ? 0.45 : 1,
      }]}
    >
      <Icon name={p.name} size={15} color={p.chosen ? ink.accent : ink.secondary} />
    </View>
  );
}

/**
 * Whether the number leaves the longest word of the name its room. Without it a word such as
 * "Τραγούδια" would break in the middle. The parts are the padding, the icon and the gaps.
 */
function fits(name: string, value: number, indented: boolean) {
  const word = Math.max(...name.split(/\s/).map((part) => part.length)) * 8.2;
  const figure = number(value).length * 7 + 14;
  const parts = indented ? (slim() ? 78 : 95) : 88;
  return parts + (word + figure) * Math.max(1, fontScale()) <= sideWidth();
}

/** How many there are. Nothing to count stays quiet. */
export function Count(p: { value: number }) {
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: radius.round,
        backgroundColor: p.value ? ink.ghost : ink.clear,
        ...(p.value ? sunken() : {}),
      }}
    >
      <Text style={[type.time, { fontSize: 11, color: p.value ? ink.secondary : ink.muted }]}>
        {number(p.value)}
      </Text>
    </View>
  );
}

function Chevron(p: { shut: boolean }) {
  return (
    <View
      style={{
        transform: [{ rotate: p.shut ? "0deg" : "90deg" }],
        transitionProperty: "transform",
        transitionDuration: reduceMotion() ? 0 : 140,
      }}
    >
      <Icon name="right" size={14} color={ink.muted} />
    </View>
  );
}

/** A group's heading that opens its page, with a chevron beside it that folds the group. */
function PageHeading(p: {
  group: SideGroup;
  /** The group's page is open, or one of the links that it hides. */
  selected: boolean;
  press: () => void;
}) {
  const heading = () => p.group.heading!;
  const color = () => (p.selected ? ink.text : ink.secondary);
  return (
    <View
      style={[row, {
        ...rounding.button,
        backgroundImage: p.selected ? ink.chosen : undefined,
      }]}
    >
      <Tap
        id={"side-" + heading()}
        label={titleOf(p.group)}
        selected={p.selected}
        start={p.selected}
        press={p.press}
        hover={p.selected ? { backgroundColor: ink.clear } : undefined}
        style={[row, {
          flex: 1,
          gap: 12,
          paddingLeft: 12,
          minHeight: rowHeight(),
          ...rounding.button,
        }]}
      >
        {p.selected ? <ChosenBar /> : null}
        <TileIcon name={p.group.icon!} chosen={p.selected} />
        <Text style={[type.label, { flex: 1, color: color() }]}>{titleOf(p.group)}</Text>
      </Tap>
      <Tap
        id={"group-" + heading()}
        label={shut(p.group)
          ? t("Show {name} links", { name: titleOf(p.group) })
          : t("Hide {name} links", { name: titleOf(p.group) })}
        press={() => fold(p.group)}
        style={[center, {
          width: tv() ? 56 : 38,
          minHeight: rowHeight(),
          ...rounding.button,
        }]}
      >
        <Chevron shut={shut(p.group)} />
      </Tap>
    </View>
  );
}

export function Sidebar(p: {
  tab: Tab;
  onSelect?: (name: string, id?: string) => void;
  groups: SideGroup[];
  active: string;
  art?: Art;
  /** Stands above the links, such as a search field. */
  top?: JSX.Element;
  children: JSX.Element;
}) {
  useBackdrop(() => p.art);
  const links = (): SideLink[] =>
    p.groups.flatMap((g) =>
      g.page && g.heading ? [{ name: g.heading, label: g.label }, ...g.links] : g.links
    )
      .filter((link) => !link.again);
  // A link opens a new page with a new sidebar. The chosen link there takes
  // the focus, so Tab and Shift+Tab continue along the list.
  const select = (name: string, id?: string) =>
    enterPage(() =>
      p.onSelect
        ? p.onSelect(name, id)
        : openSection(p.tab, name === (links()[0].key ?? links()[0].name) ? "" : name)
    );
  // The menu that slides out on a phone shows the links of the page's section.
  offerLinks({ tab: p.tab, groups: () => p.groups, active: () => p.active, select });
  const narrow = computed(() => compact() || handheld());
  const area = pageArea();
  count++;
  settle();
  cleanup(() => {
    count--;
    settle();
  });
  return (
    <View style={{ flex: 1, minHeight: 0, flexDirection: narrow() ? "column" : "row" }}>
      {narrow()
        // On a phone the menu leads to the pages of Music.
        ? handheld() && p.tab === "Music" ? null : (
          <View style={{ height: 52 }}>
            <FilterBar
              items={links().map(labelOf)}
              keys={links().map((l) => l.key ?? l.name)}
              active={p.active}
              choose={(key) => select(key, links().find((l) => (l.key ?? l.name) === key)?.id)}
            />
          </View>
        )
        : sidebarHidden()
        ? null
        : (
          <View testID="side-column" style={{ width: shownSide() }}>
            <FrameTint side="left" />
            <Page id="sidebar" flush places={places[p.tab] ??= {}}>
              <View style={{ padding: 13, gap: pointed ? 14 : 18 }}>
                {p.top ?? null}
                {/* By position, so a field in a group keeps its focus while links change. */}
                <Each of={p.groups} key="index">
                  {(group) => {
                    // A yes or no keeps a group's field, and its focus, while the links change.
                    const tools = computed(() => !!group().tools && !shut(group()));
                    return (
                      <View style={{ gap: 2 }}>
                        {group().heading && group().icon && group().page
                          ? (
                            <PageHeading
                              group={group()}
                              selected={group().heading === p.active ||
                                (shut(group()) &&
                                  group().links.some((link) =>
                                    !link.again && (link.key ?? link.name) === p.active
                                  ))}
                              press={() => select(group().heading!)}
                            />
                          )
                          : group().heading && group().icon
                          ? (
                            <Tap
                              id={"group-" + group().heading}
                              label={titleOf(group())}
                              selected={!shut(group())}
                              press={() => fold(group())}
                              style={[
                                row,
                                {
                                  gap: 12,
                                  paddingHorizontal: 12,
                                  minHeight: rowHeight(),
                                  ...rounding.button,
                                },
                              ]}
                            >
                              <TileIcon name={group().icon!} />
                              <Text style={[type.label, { flex: 1, color: ink.secondary }]}>
                                {titleOf(group())}
                              </Text>
                              <Chevron shut={shut(group())} />
                            </Tap>
                          )
                          : group().heading
                          ? (
                            <View
                              style={[row, {
                                paddingHorizontal: 12,
                                paddingVertical: pointed ? 7 : 9,
                              }]}
                            >
                              <Text
                                style={[type.eyebrow, {
                                  color: ink.muted,
                                  flexShrink: titleOf(group()).includes(" ") ? 1 : 0,
                                }]}
                              >
                                {capitals(titleOf(group()))}
                              </Text>
                              <View
                                style={{
                                  flex: 1,
                                  height: 1,
                                  marginHorizontal: 10,
                                  backgroundImage: ink.ruleFade,
                                }}
                              />
                              {group().count != null ? <Count value={group().count!} /> : null}
                            </View>
                          )
                          : null}
                        <View>
                          {tools() ? untracked(() => group().tools!()) : null}
                        </View>
                        <Each
                          of={group().icon && shut(group()) ? [] : group().links}
                          key={(link) => link.id ?? link.name}
                        >
                          {(link) => {
                            const selected = () =>
                              !link().again && (link().key ?? link().name) === p.active;
                            // A yes or no keeps the drawn art while its count and colors change.
                            const liquid = computed(() => !!link().liquid);
                            const over = signal(false);
                            const takes = (value: unknown) =>
                              !!link().drop && typeof value === "object" && value !== null &&
                              "songs" in value;
                            const drawn = (
                              <View
                                canDrop={takes}
                                onDragEnter={() => over.set(true)}
                                onDragLeave={() => over.set(false)}
                                onDrop={(e) => {
                                  over.set(false);
                                  if (takes(e.value)) {
                                    link().drop?.((e.value as { songs: string[] }).songs);
                                  }
                                }}
                                style={{
                                  ...rounding.button,
                                  backgroundColor: over() ? ink.selected : ink.clear,
                                }}
                              >
                                {/* The links of a group hang on a line below its icon. */}
                                {group().icon
                                  ? (
                                    <View
                                      style={{
                                        position: "absolute",
                                        left: 21,
                                        top: -1,
                                        bottom: -1,
                                        width: 1,
                                        backgroundColor: ink.rule,
                                      }}
                                    />
                                  )
                                  : null}
                                {selected() ? <ChosenBar left={group().icon ? 20 : 0} /> : null}
                                <Tap
                                  id={link().id ?? "side-" + link().name}
                                  label={labelOf(link())}
                                  selected={selected()}
                                  start={selected()}
                                  disabled={link().disabled}
                                  press={() => select(link().key ?? link().name, link().id)}
                                  style={[
                                    row,
                                    {
                                      gap: slim() ? 8 : 12,
                                      marginLeft: group().icon ? (slim() ? 25 : 30) : 0,
                                      paddingLeft: group().icon ? (slim() ? 7 : 13) : 12,
                                      paddingRight: 12,
                                      minHeight: group().icon ? linkHeight() : rowHeight(),
                                      paddingVertical: pointed ? 5 : 6,
                                      ...rounding.button,
                                      backgroundImage: selected() ? ink.chosen : undefined,
                                    },
                                  ]}
                                >
                                  {liquid()
                                    ? (
                                      <View
                                        style={{
                                          height: 34,
                                          width: 34,
                                          borderRadius: 6,
                                          borderCurve: curve(),
                                          overflow: "hidden",
                                          boxShadow: ink.coverShadow,
                                        }}
                                      >
                                        <LiquidArt
                                          id={link().liquid?.id ?? ""}
                                          covers={link().liquid?.covers ?? []}
                                          collage={link().liquid?.covers ?? []}
                                          mark={link().liquid?.mark}
                                          still
                                        />
                                      </View>
                                    )
                                    : link().cover
                                    ? (
                                      <View style={{ height: 34, width: 34 }}>
                                        <ArtView src={link().cover} radius={6} stands />
                                      </View>
                                    )
                                    : group().icon
                                    ? null
                                    : link().tint
                                    ? (
                                      <View
                                        style={{
                                          marginHorizontal: -4,
                                          opacity: link().disabled ? 0.45 : 1,
                                        }}
                                      >
                                        <KindIcon
                                          name={link().icon!}
                                          tint={link().tint!}
                                          size={27}
                                        />
                                      </View>
                                    )
                                    : link().icon
                                    ? (
                                      <TileIcon
                                        name={link().icon!}
                                        chosen={selected()}
                                        disabled={link().disabled}
                                      />
                                    )
                                    : <View style={{ width: 19 }} />}
                                  <View style={{ flex: 1, gap: pointed ? 2 : 3 }}>
                                    <Text
                                      style={[
                                        type.label,
                                        {
                                          color: selected()
                                            ? ink.text
                                            : link().disabled
                                            ? ink.muted
                                            : ink.secondary,
                                          numberOfLines: 2,
                                        },
                                      ]}
                                    >
                                      {labelOf(link())}
                                    </Text>
                                    {link().note
                                      ? (
                                        <Text
                                          style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}
                                        >
                                          {link().note}
                                        </Text>
                                      )
                                      : null}
                                  </View>
                                  {link().count != null &&
                                      fits(labelOf(link()), link().count!, !!group().icon)
                                    ? <Count value={link().count!} />
                                    : null}
                                </Tap>
                              </View>
                            );
                            const menu = untracked(() => link().menu);
                            return menu ? menu(drawn) : drawn;
                          }}
                        </Each>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </Page>
            {tv() ? null : <WidthHandle of="side" />}
          </View>
        )}
      <View
        ref={area.ref}
        focusable={area.focusable()}
        onBlur={area.onBlur}
        style={{ flex: 1, minHeight: 0, minWidth: 0 }}
      >
        {p.children}
      </View>
    </View>
  );
}

import { cleanup, computed, type JSX, platform, signal, Storage, Text, untracked, View } from "nsh";
import type { Art } from "../model";
import { useBackdrop } from "./Backdrop";
import { openSection, type Tab } from "../store";
import {
  center,
  compact,
  ink,
  radius,
  row,
  sidebarHidden,
  sideWidth,
  type TintName,
  tv,
  type,
} from "../theme";
import { ArtView, Tap } from "./Controls";
import { LiquidArt, type LiquidMark } from "./PlaylistArt";
import { Icon, KindIcon, type SymbolName } from "./Icon";
import { FilterBar, Page } from "./Layout";
import { enterPage, pageArea } from "../shell/focus";

export interface SideLink {
  name: string;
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
  /** Takes songs that are dragged onto the link. */
  drop?: (songs: string[]) => void;
  /** Shown but not pressable, with `note` saying why. */
  disabled?: boolean;
}
export interface SideGroup {
  heading?: string;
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
const rowHeight = () => (tv() ? 56 : pointed ? 32 : 44);
const linkHeight = () => (tv() ? 56 : pointed ? 28 : 38);
const coverSize = () => (tv() || !pointed ? 34 : 28);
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

/** A group's heading that opens its page, with a chevron beside it that folds the group. */
function PageHeading(p: {
  group: SideGroup;
  /** The group's page is open, or one of the links that it hides. */
  selected: boolean;
  press: () => void;
}) {
  const heading = () => p.group.heading!;
  const color = () => (p.selected ? ink.accent : ink.secondary);
  return (
    <View
      style={[row, {
        borderRadius: radius.button,
        backgroundColor: p.selected ? ink.selected : ink.clear,
      }]}
    >
      <Tap
        id={"side-" + heading()}
        label={heading()}
        selected={p.selected}
        start={p.selected}
        press={p.press}
        hover={p.selected ? { backgroundColor: ink.clear } : undefined}
        style={[row, {
          flex: 1,
          gap: 12,
          paddingLeft: 12,
          minHeight: rowHeight(),
          borderRadius: radius.button,
        }]}
      >
        {p.selected
          ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                width: 3,
                height: 18,
                backgroundColor: ink.accent,
                borderRadius: 2,
              }}
            />
          )
          : null}
        <Icon name={p.group.icon!} color={color()} />
        <Text style={[type.label, { flex: 1, color: color() }]}>{heading()}</Text>
      </Tap>
      <Tap
        id={"group-" + heading()}
        label={(shut(p.group) ? "Show " : "Hide ") + heading() + " links"}
        press={() => fold(p.group)}
        style={[center, {
          width: tv() ? 56 : 38,
          minHeight: rowHeight(),
          borderRadius: radius.button,
        }]}
      >
        <View style={{ transform: [{ rotate: shut(p.group) ? "0deg" : "90deg" }] }}>
          <Icon name="right" size={14} color={ink.muted} />
        </View>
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
    p.groups.flatMap((g) => g.page && g.heading ? [{ name: g.heading }, ...g.links] : g.links)
      .filter((link) => !link.again);
  // A link opens a new page with a new sidebar. The chosen link there takes
  // the focus, so Tab and Shift+Tab continue along the list.
  const select = (name: string, id?: string) =>
    enterPage(() =>
      p.onSelect
        ? p.onSelect(name, id)
        : openSection(p.tab, name === (links()[0].key ?? links()[0].name) ? "" : name)
    );
  const area = pageArea();
  count++;
  settle();
  cleanup(() => {
    count--;
    settle();
  });
  return (
    <View style={{ flex: 1, minHeight: 0, flexDirection: compact() ? "column" : "row" }}>
      {compact()
        ? (
          <View style={{ height: 52 }}>
            <FilterBar
              items={links().map((l) => l.name)}
              keys={links().map((l) => l.key ?? l.name)}
              active={p.active}
              choose={(key) => select(key, links().find((l) => (l.key ?? l.name) === key)?.id)}
            />
          </View>
        )
        : sidebarHidden()
        ? null
        : (
          <View testID="side-column" style={{ backgroundColor: ink.frame, width: sideWidth() }}>
            <Page id="sidebar" flush places={places[p.tab] ??= {}}>
              <View style={{ paddingHorizontal: 13, paddingVertical: 10, gap: pointed ? 10 : 18 }}>
                {p.top ?? null}
                {/* By position, so a field in a group keeps its focus while links change. */}
                <Each of={p.groups} key="index">
                  {(group) => {
                    // A yes or no keeps a group's field, and its focus, while the links change.
                    const tools = computed(() => !!group().tools && !shut(group()));
                    return (
                      <View style={{ gap: 1 }}>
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
                              label={group().heading!}
                              selected={!shut(group())}
                              press={() => fold(group())}
                              style={[
                                row,
                                {
                                  gap: 12,
                                  paddingHorizontal: 12,
                                  minHeight: rowHeight(),
                                  borderRadius: radius.button,
                                },
                              ]}
                            >
                              <Icon name={group().icon!} color={ink.secondary} />
                              <Text style={[type.label, { flex: 1, color: ink.secondary }]}>
                                {group().heading}
                              </Text>
                              <View
                                style={{
                                  transform: [{
                                    rotate: shut(group()) ? "0deg" : "90deg",
                                  }],
                                }}
                              >
                                <Icon name="right" size={14} color={ink.muted} />
                              </View>
                            </Tap>
                          )
                          : group().heading
                          ? (
                            <View
                              style={[row, {
                                paddingHorizontal: 12,
                                paddingVertical: pointed ? 5 : 9,
                              }]}
                            >
                              <Text style={[type.eyebrow, { flex: 1, color: ink.muted }]}>
                                {group().heading?.toUpperCase()}
                              </Text>
                              {group().count != null
                                ? (
                                  <Text style={[type.time, { color: ink.muted }]}>
                                    {group().count?.toLocaleString()}
                                  </Text>
                                )
                                : null}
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
                            return (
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
                                  borderRadius: radius.button,
                                  backgroundColor: over() ? ink.selected : ink.clear,
                                }}
                              >
                                <Tap
                                  id={link().id ?? "side-" + link().name}
                                  label={link().name}
                                  selected={selected()}
                                  start={selected()}
                                  disabled={link().disabled}
                                  press={() => select(link().key ?? link().name, link().id)}
                                  style={[
                                    row,
                                    {
                                      gap: slim() ? 8 : 12,
                                      paddingLeft: group().icon ? (slim() ? 32 : 43) : 12,
                                      paddingRight: 12,
                                      minHeight: group().icon ? linkHeight() : rowHeight(),
                                      paddingVertical: pointed ? 3 : 6,
                                      borderRadius: radius.button,
                                      backgroundColor: selected() ? ink.selected : ink.clear,
                                    },
                                  ]}
                                >
                                  {selected()
                                    ? (
                                      <View
                                        style={{
                                          position: "absolute",
                                          left: 0,
                                          width: 3,
                                          height: 18,
                                          backgroundColor: ink.accent,
                                          borderRadius: 2,
                                        }}
                                      />
                                    )
                                    : null}
                                  {liquid()
                                    ? (
                                      <View
                                        style={{
                                          height: coverSize(),
                                          width: coverSize(),
                                          borderRadius: 6,
                                          overflow: "hidden",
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
                                      <View style={{ height: coverSize(), width: coverSize() }}>
                                        <ArtView src={link().cover} radius={6} />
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
                                          size={pointed ? 24 : 27}
                                        />
                                      </View>
                                    )
                                    : link().icon
                                    ? (
                                      <Icon
                                        name={link().icon!}
                                        color={selected()
                                          ? ink.accent
                                          : link().disabled
                                          ? ink.muted
                                          : ink.secondary}
                                      />
                                    )
                                    : <View style={{ width: 19 }} />}
                                  <View style={{ flex: 1, gap: pointed ? 1 : 3 }}>
                                    <Text
                                      style={[
                                        type.label,
                                        {
                                          color: selected()
                                            ? ink.accent
                                            : link().disabled
                                            ? ink.muted
                                            : ink.secondary,
                                          numberOfLines: 2,
                                        },
                                      ]}
                                    >
                                      {link().name}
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
                                  {link().count != null
                                    ? (
                                      <Text style={type.time}>
                                        {link().count?.toLocaleString()}
                                      </Text>
                                    )
                                    : null}
                                </Tap>
                              </View>
                            );
                          }}
                        </Each>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </Page>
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

import { Image, Text, View, cleanup, signal, type JSX } from "nsh";
import type { Art } from "../model";
import { useArt } from "../api/artwork";
import { ambient, openSection, type Tab } from "../store";
import { compact, fill, ink, radius, reduceTransparency, row, sideWidth, sidebarHidden, tv, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import { FilterBar, Page } from "./Layout";
import { enterPage } from "../shell/focus";

export interface SideLink {
  name: string;
  /** What `active` matches and `onSelect` receives, such as a library's UUID; the name when absent. */
  key?: string;
  icon?: SymbolName;
  cover?: Art;
  count?: number;
  note?: string;
  id?: string;
  /** Shown but not pressable, with `note` saying why. */
  disabled?: boolean;
}
export interface SideGroup {
  heading?: string;
  /** Show the heading as an expandable parent row with this icon. */
  icon?: SymbolName;
  links: SideLink[];
}
// Expandable groups stay as the viewer left them for the session.
const closed = signal<Record<string, boolean>>({});
// The bar's sidebar button and View › Hide sidebar act on the page's sidebar.
// The count settles after the render that mounts or removes one.
let count = 0;
const mounted = signal(0);
const settle = () => queueMicrotask(() => mounted.set(count));
/** Whether the page shows a sidebar (reactive). */
export const hasSidebar = () => mounted() > 0;

export function Sidebar(p: {
  tab: Tab;
  onSelect?: (name: string, id?: string) => void;
  groups: SideGroup[];
  active: string;
  art?: Art;
  children: JSX.Element;
}) {
  const art = useArt(() => p.art);
  const links = () => p.groups.flatMap((g) => g.links);
  // A link opens a new page with a new sidebar. The chosen link there takes
  // the focus, so Tab and Shift+Tab continue along the list.
  const select = (name: string, id?: string) =>
    enterPage(() =>
      p.onSelect ? p.onSelect(name, id) : openSection(p.tab, name === (links()[0].key ?? links()[0].name) ? "" : name),
    );
  count++;
  settle();
  cleanup(() => {
    count--;
    settle();
  });
  return (
    <View style={{ flex: 1, minHeight: 0, flexDirection: compact() ? "column" : "row" }}>
      {ambient() && !reduceTransparency() && art() ? (
        <View style={[fill, { pointerEvents: "none", overflow: "hidden" }]}>
          <Image src={art()} blurRadius={42} style={[fill, { objectFit: "cover" }]} />
          <View style={[fill, { backgroundImage: ink.wash }]} />
        </View>
      ) : null}
      {compact() ? (
        <View style={{ height: 52 }}>
          <FilterBar
            items={links().map((l) => l.name)}
            keys={links().map((l) => l.key ?? l.name)}
            active={p.active}
            choose={(key) => select(key, links().find((l) => (l.key ?? l.name) === key)?.id)}
          />
        </View>
      ) : sidebarHidden() ? null : (
        <View testID="side-column" style={{ backgroundColor: ink.sidebar, width: sideWidth() }}>
          <Page id="sidebar" flush>
            <View style={{ padding: 13, gap: 18 }}>
              <Each of={p.groups}>
                {(group) => (
                  <View style={{ gap: 3 }}>
                    {group().heading && group().icon ? (
                      <Tap
                        id={"group-" + group().heading}
                        label={group().heading!}
                        selected={!closed()[group().heading!]}
                        press={() =>
                          closed.update((all) => ({ ...all, [group().heading!]: !all[group().heading!] }))
                        }
                        style={[
                          row,
                          { gap: 12, paddingHorizontal: 12, minHeight: tv() ? 56 : 44, borderRadius: radius.button },
                        ]}
                      >
                        <Icon name={group().icon!} color={ink.secondary} />
                        <Text style={[type.label, { flex: 1, color: ink.secondary }]}>{group().heading}</Text>
                        <View style={{ transform: [{ rotate: closed()[group().heading!] ? "0deg" : "90deg" }] }}>
                          <Icon name="right" size={14} color={ink.muted} />
                        </View>
                      </Tap>
                    ) : group().heading ? (
                      <Text
                        style={[type.eyebrow, { paddingHorizontal: 12, paddingVertical: 9, color: ink.muted }]}
                      >
                        {group().heading?.toUpperCase()}
                      </Text>
                    ) : null}
                    <Each
                      of={group().icon && closed()[group().heading!] ? [] : group().links}
                      key={(link) => link.id ?? link.name}
                    >
                      {(link) => {
                        const selected = () => (link().key ?? link().name) === p.active;
                        return (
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
                                gap: 12,
                                paddingLeft: group().icon ? 43 : 12,
                                paddingRight: 12,
                                minHeight: tv() ? 56 : group().icon ? 38 : 44,
                                paddingVertical: 6,
                                borderRadius: radius.button,
                                backgroundColor: selected() ? ink.selected : ink.clear,
                              },
                            ]}
                          >
                            {selected() ? (
                              <View
                                style={{
                                  position: "absolute",
                                  left: 0,
                                  width: 3,
                                  height: 24,
                                  backgroundColor: ink.accent,
                                  borderRadius: 2,
                                }}
                              />
                            ) : null}
                            {link().cover ? (
                              <View style={{ height: 34, width: 34 }}>
                                <ArtView src={link().cover} radius={6} />
                              </View>
                            ) : group().icon ? null : link().icon ? (
                              <Icon
                                name={link().icon!}
                                color={selected() ? ink.accent : link().disabled ? ink.muted : ink.secondary}
                              />
                            ) : (
                              <View style={{ width: 19 }} />
                            )}
                            <View style={{ flex: 1, gap: 3 }}>
                              <Text
                                style={[
                                  type.label,
                                  {
                                    color: selected() ? ink.accent : link().disabled ? ink.muted : ink.secondary,
                                    numberOfLines: 2,
                                  },
                                ]}
                              >
                                {link().name}
                              </Text>
                              {link().note ? (
                                <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{link().note}</Text>
                              ) : null}
                            </View>
                            {link().count != null ? <Text style={type.time}>{link().count}</Text> : null}
                          </Tap>
                        );
                      }}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          </Page>
        </View>
      )}
      <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>{p.children}</View>
    </View>
  );
}

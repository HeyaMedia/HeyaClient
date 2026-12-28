// The frame of the phone layout: a slim bar above the pages, the main sections at the bottom, and
// a menu with everything else that slides in from the left.
import { computed, effect, Image, type JSX, Scroll, Text, View, type ViewStyle } from "nsh";
import mark from "../assets/mark.svg";
import { capitals, said, t, tx } from "../i18n";
import { signedIn, username } from "../api/client";
import { pageWindow } from "../api/page";
import { ArtView, Circle, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { FrameTint } from "../components/FrameTint";
import { Icon, KindIcon, sectionIcons, type SymbolName } from "../components/Icon";
import { NewBadge } from "../components/NewBadge";
import { LiquidArt } from "../components/PlaylistArt";
import { ChosenBar, Count, type SideGroup, type SideLink, TileIcon } from "../components/Sidebar";
import { sideLinks } from "../components/sideLinks";
import { createSlide } from "../components/slide";
import { musicLink, sections } from "../pages/Music";
import { PartyButton } from "../party/Menu";
import {
  activeSection,
  back,
  current,
  nav,
  openSection,
  type Screen,
  type Tab,
  tabs,
} from "../store";
import {
  center,
  curve,
  fill,
  ink,
  phoneBarHeight,
  radius,
  reduceMotion,
  rounding,
  row,
  sheetPane,
  type,
  width,
} from "../theme";
import { AssistantButton } from "./Assistant";
import { enterPage, topBar } from "./focus";
import { barAway, showBar } from "./scrollAway";
import { ServerActivity } from "./ServerActivity";

const menuWidth = () => Math.min(330, width() - 48);
/** The menu from the left. */
export const menu = createSlide("left", menuWidth);

const go = (name: Screen, area = "") => {
  menu.hide();
  enterPage(() => openSection(name, area));
};

/** A page that a section opened, with a way back. Sections have the menu there. */
const inside = computed(() => {
  const { route, area, adminLibrary } = current();
  if (!nav.canBack()) return false;
  return route.page !== "section" || !!adminLibrary ||
    (!!area && (route.name === "Settings" || route.name === "Profile" || route.name === "My list"));
});

function Avatar(p: { size: number }) {
  return (
    <View
      style={[center, {
        width: p.size,
        height: p.size,
        borderRadius: p.size / 2,
        borderCurve: curve(),
        backgroundColor: ink.accent,
        backgroundImage: ink.avatar,
      }]}
    >
      <Text style={[type.title, { fontWeight: 750, color: ink.onPrimary }]}>
        {username().slice(0, 1).toUpperCase() || "?"}
      </Text>
    </View>
  );
}

/** What stands in the slim bar: the section. A title's page names itself. */
const heading = () => {
  const { route } = current();
  if (route.page !== "section") return "";
  return route.name === "Search" ? t("Search") : said(route.name);
};

/** The browser's own bar takes the color of the page, also on a phone that is set to light. */
function useBrowserColor() {
  type Tags = { querySelectorAll(tags: string): Iterable<{ content: string }> };
  const tags = pageWindow<{ document: Tags }>()?.document as Tags | undefined;
  effect(() => {
    const color = ink.page;
    for (const tag of tags?.querySelectorAll("meta[name=theme-color]") ?? []) tag.content = color;
  });
}

export function PhoneBar() {
  useBrowserColor();
  effect(() => {
    current();
    queueMicrotask(showBar);
  });
  return (
    <View ref={topBar} style={{ zIndex: 2, height: phoneBarHeight }}>
      <FrameTint side="top" />
      <View style={[row, { flex: 1, paddingHorizontal: 6, gap: 2 }]}>
        {inside() || !signedIn()
          ? (
            <Circle
              id="back"
              label={t("Back")}
              icon="left"
              disabled={!nav.canBack()}
              press={back}
            />
          )
          : (
            <Tap
              id="open-menu"
              label={t("Menu")}
              press={menu.show}
              style={[center, { width: 48, height: 48, borderRadius: radius.round }]}
            >
              <View style={{ gap: 5 }}>
                <View
                  style={{ width: 20, height: 2, borderRadius: 1, backgroundColor: ink.text }}
                />
                <View
                  style={{ width: 13, height: 2, borderRadius: 1, backgroundColor: ink.text }}
                />
              </View>
            </Tap>
          )}
        <View style={[row, { flex: 1, minWidth: 0, gap: 8 }]}>
          {activeSection() === "Home" && !inside()
            ? (
              <>
                <Image src={mark} style={{ width: 24, height: 24 }} />
                <Text style={{ fontWeight: 810, fontSize: 21, color: ink.text, letterSpacing: -1 }}>
                  Heya
                </Text>
              </>
            )
            : (
              <Text role="header" style={[type.section, { fontSize: 19, numberOfLines: 1 }]}>
                {heading()}
              </Text>
            )}
        </View>
        {signedIn()
          ? (
            <>
              <ServerActivity />
              <PartyButton />
              <AssistantButton />
              <Tap
                id="profile"
                label={t("Profile")}
                selected={activeSection() === "Profile"}
                press={() => go("Profile")}
                style={[center, { width: 44, height: 44, borderRadius: radius.round }]}
              >
                <Avatar size={30} />
              </Tap>
            </>
          )
          : (
            <Circle
              id="settings"
              icon="settings"
              label={t("Settings")}
              press={() => go("Settings")}
            />
          )}
      </View>
    </View>
  );
}

const places = ["Home", "Movies", "TV", "Music", "Search"] as const;

/** The five main places along the bottom, clear of the home indicator. */
export function PhoneTabs(p: { flat: boolean }) {
  const active = (name: Screen) => activeSection() === name;
  return (
    <View testID="tab-bar" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <FrameTint side="bottom" />
      <View style={[row, { height: p.flat ? 46 : 56, paddingHorizontal: 6 }]}>
        <Each of={places}>
          {(name) => (
            <Tap
              label={name() === "Search" ? t("Search") : said(name())}
              id={"tab-" + name()}
              press={() => go(name())}
              selected={active(name())}
              hover={{}}
              style={[center, { flex: 1, minWidth: 0, height: "100%", gap: 3 }]}
            >
              <View
                style={[center, {
                  width: 52,
                  height: 28,
                  borderRadius: 14,
                  borderCurve: curve(),
                  backgroundColor: active(name()) ? ink.selected : ink.clear,
                  transitionProperty: "background-color",
                  transitionDuration: reduceMotion() ? 0 : 200,
                }]}
              >
                <Icon
                  name={iconOf(name())}
                  size={20}
                  color={active(name()) ? ink.accent : ink.secondary}
                />
              </View>
              {p.flat ? null : (
                <Text
                  style={[type.label, {
                    fontSize: 11,
                    numberOfLines: 1,
                    color: active(name()) ? ink.text : ink.muted,
                  }]}
                >
                  {name() === "Search" ? t("Search") : said(name())}
                </Text>
              )}
            </Tap>
          )}
        </Each>
      </View>
    </View>
  );
}
const iconOf = (name: Screen): SymbolName =>
  name === "Search" ? "search" : sectionIcons[name as Tab] ?? "grid";

/** Takes a swipe from the left edge of the window, which pulls the menu in. */
export function MenuEdge() {
  return (
    <View
      {...menu.puller}
      style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 16, zIndex: 3 }}
    />
  );
}

function MenuRow(p: {
  id: string;
  label: string;
  note?: string;
  count?: number;
  chosen?: boolean;
  disabled?: boolean;
  lead: JSX.Element;
  end?: JSX.Element;
  press: () => void;
}) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      selected={p.chosen}
      disabled={p.disabled}
      press={p.press}
      style={[row, {
        gap: 14,
        minHeight: 48,
        paddingHorizontal: 14,
        paddingVertical: 6,
        ...rounding.button,
        backgroundImage: p.chosen ? ink.chosen : undefined,
      }]}
    >
      {p.chosen ? <ChosenBar /> : null}
      <View style={[center, { width: 34 }]}>{p.lead}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={[type.label, {
            fontSize: 15,
            numberOfLines: 2,
            color: p.chosen ? ink.text : ink.secondary,
          }]}
        >
          {p.label}
        </Text>
        {p.note
          ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
          : null}
      </View>
      {p.count != null ? <Count value={p.count} /> : null}
      {p.end ?? null}
    </Tap>
  );
}

/** Icons of links that have none in the sidebar, where they hang below one icon as a group. */
const ownIcons: Record<string, SymbolName> = {
  Playlists: "queue",
  "Loved songs": "heart",
  "Loved albums": "grid",
  "Loved artists": "user",
  "My sound": "activity",
};
/** The picture or icon before a link of a section. */
function Lead(p: { link: SideLink; icon?: SymbolName; chosen: boolean }) {
  const liquid = computed(() => !!p.link.liquid);
  return (
    <>
      {liquid()
        ? (
          <View style={{ width: 34, height: 34, borderRadius: 7, overflow: "hidden" }}>
            <LiquidArt
              id={p.link.liquid?.id ?? ""}
              covers={p.link.liquid?.covers ?? []}
              collage={p.link.liquid?.covers ?? []}
              mark={p.link.liquid?.mark}
              still
            />
          </View>
        )
        : p.link.cover
        ? (
          <View style={{ width: 34, height: 34 }}>
            <ArtView src={p.link.cover} radius={7} stands />
          </View>
        )
        : p.link.tint
        ? <KindIcon name={p.link.icon!} tint={p.link.tint} size={27} />
        : (
          <TileIcon
            name={p.link.icon ?? ownIcons[p.link.name] ?? p.icon ?? "right"}
            chosen={p.chosen}
          />
        )}
    </>
  );
}

function MenuHeading(p: { children: string }) {
  return (
    <Text
      role="header"
      style={[type.eyebrow, { color: ink.muted, paddingHorizontal: 14, paddingBottom: 6 }]}
    >
      {capitals(p.children)}
    </Text>
  );
}

/** Pages without a section of their own, such as Home, offer the listener's music. */
const usual = {
  tab: "Music" as Tab,
  groups: (): SideGroup[] => sections().filter((group) => group.links.length > 1).slice(-2),
  active: () => "",
  select: musicLink,
};

function MenuContent() {
  onEscape(menu.hide);
  const links = computed(() => {
    const given = sideLinks();
    return given && given.tab === current().tab && activeSection() !== "Home" ? given : usual;
  });
  const groups = computed(() => links().groups().filter((group) => group.links.length));
  const active = (name: Screen) => activeSection() === name;
  return (
    <View
      style={{
        flex: 1,
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
      }}
    >
      <View style={[row, { gap: 10, height: 64, paddingLeft: 20, paddingRight: 8 }]}>
        <Image src={mark} style={{ width: 30, height: 30 }} />
        <Text
          style={{ flex: 1, fontWeight: 810, fontSize: 23, color: ink.text, letterSpacing: -1 }}
        >
          Heya
        </Text>
        <Circle id="close-menu" label={t("Close menu")} icon="close" size={18} press={menu.hide} />
      </View>
      <Scroll
        testID="phone-menu"
        style={{ flex: 1, minHeight: 0 }}
        scrollbar={false}
        contentStyle={{ paddingHorizontal: 10, paddingBottom: 20, gap: 18 }}
      >
        <View
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4 }}
        >
          <Each of={tabs}>
            {(tab) => (
              <Tap
                id={"menu-" + tab()}
                label={said(tab())}
                selected={active(tab())}
                press={() => go(tab())}
                style={[center, {
                  width: Math.floor((menuWidth() - 28 - 24) / 4),
                  height: 66,
                  gap: 6,
                  ...rounding.button,
                  backgroundColor: active(tab()) ? ink.selected : ink.ghost,
                }]}
              >
                <Icon
                  name={sectionIcons[tab()]}
                  size={21}
                  color={active(tab()) ? ink.accent : ink.secondary}
                />
                <Text
                  style={[type.label, {
                    fontSize: 11,
                    numberOfLines: 1,
                    maxWidth: "94%",
                    color: active(tab()) ? ink.text : ink.secondary,
                  }]}
                >
                  {tab() === "Podcasts"
                    ? tx("in the narrow bar at the bottom of a phone", "Podcasts")
                    : said(tab())}
                </Text>
                <View style={{ position: "absolute", top: 4, right: 4 }}>
                  {tab() === "Podcasts" ? <NewBadge /> : null}
                </View>
              </Tap>
            )}
          </Each>
        </View>
        <Each of={groups()} key="index">
          {(group) => (
            <View style={{ gap: 2 }}>
              {group().heading
                ? <MenuHeading>{group().label ?? group().heading!}</MenuHeading>
                : null}
              {group().page
                ? (
                  <MenuRow
                    id={"menu-side-" + group().heading}
                    label={t("Overview")}
                    lead={
                      <TileIcon
                        name={group().icon ?? "grid"}
                        chosen={links().active() === group().heading}
                      />
                    }
                    chosen={links().active() === group().heading}
                    press={() => {
                      menu.hide();
                      links().select(group().heading!);
                    }}
                  />
                )
                : null}
              <Each of={group().links} key={(link) => link.id ?? link.name}>
                {(link) => {
                  const chosen = () =>
                    !link().again && links().active() === (link().key ?? link().name);
                  return (
                    <MenuRow
                      id={"menu-" + (link().id ?? "side-" + link().name)}
                      label={link().label ?? link().name}
                      note={link().note}
                      count={link().count}
                      chosen={chosen()}
                      disabled={link().disabled}
                      lead={<Lead link={link()} icon={group().icon} chosen={chosen()} />}
                      press={() => {
                        menu.hide();
                        links().select(link().key ?? link().name, link().id);
                      }}
                    />
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
      </Scroll>
      <View
        style={[row, {
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 8,
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Tap
          id="menu-profile"
          label={t("Profile")}
          about={username()}
          selected={active("Profile")}
          press={() => go("Profile")}
          style={[row, {
            flex: 1,
            minWidth: 0,
            gap: 12,
            minHeight: 48,
            paddingHorizontal: 10,
            ...rounding.button,
          }]}
        >
          <Avatar size={32} />
          <Text style={[type.label, { fontSize: 15, flexShrink: 1, numberOfLines: 1 }]}>
            {username()}
          </Text>
        </Tap>
        <Circle
          id="settings"
          label={t("Settings")}
          icon="settings"
          selected={active("Settings")}
          press={() => go("Settings")}
        />
      </View>
    </View>
  );
}

/** The menu with its dimmed page behind it. It lies over everything. */
export function PhoneMenu() {
  return (
    <>
      {menu.mounted()
        ? (
          <View style={[fill, { zIndex: 20 }, menu.touch()]} {...menu.pusher}>
            <View
              testID="menu-backdrop"
              accessibilityLabel={t("Close menu")}
              onPress={menu.hide}
              style={[fill, { backgroundColor: "#000000a6", opacity: menu.dim() }]}
            />
            <View
              role="menu"
              style={[{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                width: menuWidth(),
                overflow: "hidden",
                ...sheetPane(),
                borderTopRightRadius: 24,
                borderBottomRightRadius: 24,
                borderCurve: curve(),
              }, menu.place()]}
            >
              <MenuContent />
            </View>
          </View>
        )
        : null}
    </>
  );
}

/**
 * While a page scrolls down, the slim bar moves out and the page moves up into its room. The page
 * is always as tall as without the bar, so nothing is laid out again.
 */
export const phoneShift = (bar = false): ViewStyle => ({
  transform: `translateY(${barAway() ? -phoneBarHeight : 0}px)`,
  transitionProperty: "transform, opacity",
  transitionDuration: reduceMotion() ? 0 : 240,
  ...(bar ? { opacity: barAway() ? 0 : 1 } : { marginBottom: -phoneBarHeight }),
});

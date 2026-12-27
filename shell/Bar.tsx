import { computed, Image, Scroll, signal, Text, View } from "nsh";
import { MenuBar, TitleBar } from "nsh/base";
import { currentWindow, isAvailable, Menu, titleBar } from "nsh/desktop";
import { said, t, tx } from "../i18n";
import { FrameTint } from "../components/FrameTint";
import mark from "../assets/mark.svg";
import {
  barHeight,
  center,
  curve,
  ink,
  menuInBar,
  phone,
  radius,
  rounding,
  row,
  sidebarHidden,
  splitBar,
  tv,
  type,
  width,
} from "../theme";
import {
  activeSection,
  back,
  forward,
  nav,
  nowOpen,
  openSection,
  playing,
  type Tab,
  tabs,
} from "../store";
import { Button, Circle, Tap } from "../components/Controls";
import { seenUpdate, update, updateNews, updateStep } from "./updates";
import { signedIn, username } from "../api/client";
import { scrollGuard } from "../components/Layout";
import { appMenu, sidebarToggles } from "./menus";
import { enterPage, topBar } from "./focus";
import { PartyButton } from "../party/Menu";
import { AssistantButton } from "./Assistant";
import { ServerActivity } from "./ServerActivity";
import { NewBadge } from "../components/NewBadge";

import { Icon, sectionIcons } from "../components/Icon";
// Now playing covers the page it was opened from, so what plays names the section.
const shownSection = computed(() => {
  if (!nowOpen()) return activeSection();
  const item = playing();
  return item?.station ? "Radio" : item?.podcast ? "Podcasts" : item?.audiobook ? "Books" : "Music";
});
const active = (tab: Tab) => shownSection() === tab;
// Search focuses its own field; the other sections take the focus into their page.
const go = (name: Tab | "Settings" | "Profile") => enterPage(() => openSection(name));
function Links() {
  return (
    <View style={[row, { gap: width() < 1480 ? 0 : 5 }]}>
      <Each of={signedIn() ? tabs : []}>
        {(tab) => (
          <Tap
            label={said(tab())}
            id={"tab-" + tab()}
            press={() => go(tab())}
            selected={active(tab())}
            style={[
              row,
              center,
              {
                gap: width() < 650 ? 3 : 7,
                flexDirection: width() < 650 ? "column" : "row",
                paddingHorizontal: width() < 650
                  ? 4
                  : width() < 1320
                  ? 7
                  : width() < 1480
                  ? 10
                  : 14,
                minWidth: width() < 650 ? 48 : 0,
                minHeight: tv() ? 56 : 44,
                ...rounding.button,
              },
            ]}
          >
            <Icon
              name={sectionIcons[tab()]}
              size={width() < 650 ? 16 : 17}
              color={active(tab()) ? ink.accent : ink.secondary}
            />
            <Text
              style={[
                type.label,
                {
                  fontSize: width() < 650 ? 11 : 14,
                  color: active(tab()) ? ink.text : ink.secondary,
                },
              ]}
            >
              {said(tab())}
            </Text>
            {/* In a narrow window the number sits over the icon, so the label stays in line. */}
            <View style={width() < 650 ? { position: "absolute", top: -2, right: 0 } : undefined}>
              {tab() === "Podcasts" ? <NewBadge /> : null}
            </View>
            {active(tab())
              ? (
                <View
                  style={{
                    position: "absolute",
                    bottom: width() < 650 ? 0 : 2,
                    height: 2,
                    width: 21,
                    borderRadius: 3,
                    backgroundColor: ink.accent,
                  }}
                />
              )
              : null}
          </Tap>
        )}
      </Each>
    </View>
  );
}

/** The main sections along the bottom of a phone-width window, clear of the home indicator. */
export function TabBar() {
  return (
    <View
      testID="tab-bar"
      style={{
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <FrameTint side="bottom" />
      <View style={[row, { height: 56, paddingHorizontal: 4 }]}>
        <Each of={tabs}>
          {(tab) => (
            <Tap
              label={said(tab())}
              id={"tab-" + tab()}
              press={() => go(tab())}
              selected={active(tab())}
              style={[center, {
                flex: 1,
                minWidth: 0,
                height: 52,
                gap: 3,
                ...rounding.button,
              }]}
            >
              <Icon
                name={sectionIcons[tab()]}
                size={20}
                color={active(tab()) ? ink.accent : ink.secondary}
              />
              <Text
                style={[
                  type.label,
                  {
                    fontSize: 10.5,
                    numberOfLines: 1,
                    color: active(tab()) ? ink.text : ink.secondary,
                  },
                ]}
              >
                {tab() === "Podcasts"
                  ? tx("in the narrow bar at the bottom of a phone", "Podcasts")
                  : said(tab())}
              </Text>
              <View style={{ position: "absolute", top: 0, right: 0 }}>
                {tab() === "Podcasts" ? <NewBadge /> : null}
              </View>
            </Tap>
          )}
        </Each>
        {isAvailable ? <ServerActivity above /> : null}
      </View>
    </View>
  );
}

// A sidebar outline drawn with the theme's ink: a frame with a column at its left.
function SidebarGlyph(p: { color: string }) {
  return (
    <View
      style={{
        width: 20,
        height: 16,
        borderRadius: 4,
        borderWidth: 1.6,
        borderColor: p.color,
        flexDirection: "row",
      }}
    >
      <View style={{ width: 6, borderRightWidth: 1.6, borderRightColor: p.color }} />
    </View>
  );
}

// Windows and Linux show the application menu in the bar: the whole menu bar
// where the top row has room, else one button that opens the same menus.
// Above a row of tabs of their own, the menu bar fits from 1000 points;
// beside the tabs, from 1900. There the menus also take the room of the
// wordmark and the fixture badge until the row fits all of them.
const menus = menuInBar && isAvailable;
const menuRoom = () => (splitBar() ? width() >= 1000 : width() >= 1900);
const crowded = () => menus && !splitBar() && width() < (menuRoom() ? 2000 : 1440);
function Menus() {
  const win = currentWindow();
  const popup = () => void Menu.popup(appMenu(win, win.state()?.mode === "fullScreen"));
  // A fragment, so a resize switches between the menu bar and its button.
  return (
    <>
      {menuRoom()
        ? (
          <MenuBar
            testID="menu-bar"
            titleClass={`px-[10px] h-[32px] rounded-[${radius.button}px] text-[13px] text-[${ink.secondary}] hover:bg-[${ink.hover}] aria-expanded:bg-[${ink.hover}] aria-expanded:text-[${ink.text}]`}
            popupClass={`bg-[${ink.raised}] rounded-[${radius.button}px] p-[5px] border border-[${ink.rule}] min-w-[220px]`}
            itemClass={`px-[10px] h-[30px] gap-[12px] rounded-[6px] text-[13px] text-[${ink.text}] hover:bg-[${ink.hover}] focus:bg-[${ink.selected}] disabled:opacity-40`}
            shortcutClass={`text-[12px] text-[${ink.muted}]`}
            checkClass={`text-[${ink.accent}]`}
            separatorClass={`h-px my-[4px] bg-[${ink.rule}]`}
          />
        )
        : <Circle id="app-menu" icon="more" label={t("Menu")} size={19} press={popup} />}
    </>
  );
}

export function Bar() {
  const adjustment = () => (isAvailable ? (titleBar().right - titleBar().left) / 2 : 0);
  const edge = () => (width() > 630 ? 17 : 5);
  // The tabs stand in the middle of the window. Where they would touch the buttons at the
  // left, they move aside by just that much.
  const room = signal(0);
  const lead = signal(0);
  const tabsWide = signal(0);
  const aside = () => {
    const start = (room() - tabsWide()) / 2 + adjustment();
    return room() && tabsWide() ? Math.max(0, edge() + lead() + 10 - start) : 0;
  };
  const content = (
    <View
      onLayout={(e) => room.set(e.bounds.size.width)}
      style={[row, {
        flex: 1,
        paddingHorizontal: edge(),
        justifyContent: "space-between",
      }]}
    >
      <View
        onLayout={(e) => lead.set(e.bounds.size.width)}
        style={[row, { gap: width() > 650 ? 14 : 0 }]}
      >
        <View style={[row, { gap: 5, paddingHorizontal: 6 }]}>
          <Image src={mark} style={{ width: 32, height: 32 }} />
          {width() > 500 && !crowded()
            ? (
              <Text style={{ fontWeight: 810, fontSize: 23, color: ink.text, letterSpacing: -1 }}>
                Heya
              </Text>
            )
            : null}
        </View>
        <View style={row}>
          <Circle
            label={t("Back")}
            id="back"
            icon="left"
            disabled={!nav.canBack()}
            press={back}
            size={19}
          />
          <Circle
            label={t("Forward")}
            id="forward"
            icon="right"
            disabled={!nav.canForward()}
            press={forward}
            size={19}
          />
          {sidebarToggles()
            ? (
              <Tap
                id="sidebar-toggle"
                label={sidebarHidden() ? t("Show sidebar") : t("Hide sidebar")}
                press={() => sidebarHidden.update((v) => !v)}
                tip
                style={[center, { width: 44, height: 44, borderRadius: radius.round }]}
              >
                <SidebarGlyph color={sidebarHidden() ? ink.secondary : ink.text} />
              </Tap>
            )
            : null}
        </View>
        {menus ? <Menus /> : null}
      </View>
      {!splitBar()
        ? (
          <View
            style={[
              center,
              {
                position: "absolute",
                left: adjustment() + aside(),
                right: -adjustment() - aside(),
                pointerEvents: "box-none",
              },
            ]}
          >
            <View onLayout={(e) => tabsWide.set(e.bounds.size.width)}>
              <Links />
            </View>
          </View>
        )
        : null}
      <View style={[row, { gap: width() > 630 ? 4 : 0 }]}>
        {signedIn()
          ? (
            <Circle
              id="search"
              icon="search"
              label={t("Search")}
              selected={shownSection() === "Search"}
              press={() => openSection("Search")}
            />
          )
          : null}
        <AssistantButton />
        <PartyButton />
        {/* Native window controls take up the ends of the title bar at phone widths. */}
        {isAvailable && phone() ? null : <ServerActivity />}
        {updateNews()
          ? (
            <Button
              small
              id="update-news"
              label={updateStep() === "ready" ? t("Update ready") : t("New version")}
              press={() => {
                seenUpdate.set(update()!.version);
                openSection("Settings", "This device");
              }}
            />
          )
          : null}
        <Circle
          id="settings"
          icon="settings"
          label={t("Settings")}
          selected={shownSection() === "Settings"}
          press={() => go("Settings")}
        />
        {signedIn()
          ? (
            <Tap
              id="profile"
              label={t("Profile")}
              selected={shownSection() === "Profile"}
              press={() => go("Profile")}
              tip
              style={[
                center,
                {
                  width: 44,
                  height: 44,
                  borderRadius: radius.round,
                  backgroundColor: shownSection() === "Profile" ? ink.selected : ink.clear,
                },
              ]}
            >
              <View
                style={[
                  center,
                  {
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    borderCurve: curve(),
                    backgroundColor: ink.accent,
                    backgroundImage: ink.avatar,
                  },
                ]}
              >
                <Text style={[type.title, { fontWeight: 750, color: ink.onPrimary }]}>
                  {username().slice(0, 1).toUpperCase() || "?"}
                </Text>
              </View>
            </Tap>
          )
          : null}
      </View>
    </View>
  );
  return (
    <View
      ref={topBar}
      style={{
        zIndex: 2,
      }}
    >
      <FrameTint side="top" />
      {isAvailable
        ? <TitleBar style={{ height: barHeight }}>{content}</TitleBar>
        : <View style={[row, { height: barHeight }]}>{content}</View>}
      {splitBar() && !phone() && signedIn()
        ? (
          <Scroll
            {...scrollGuard()}
            horizontal
            scrollbar={false}
            style={{ height: tv() ? 60 : 48, flexShrink: 0 }}
            contentStyle={{
              flexGrow: 1,
              justifyContent: width() < 389 ? "flex-start" : "center",
              flexDirection: "row",
              paddingHorizontal: 6,
            }}
          >
            <Links />
          </Scroll>
        )
        : null}
    </View>
  );
}

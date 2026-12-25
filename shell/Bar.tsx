import { computed, Image, Scroll, signal, Text, View } from "nsh";
import { MenuBar, TitleBar } from "nsh/base";
import { currentWindow, isAvailable, Menu, titleBar } from "nsh/desktop";
import mark from "../assets/mark.svg";
import {
  barHeight,
  center,
  ink,
  menuInBar,
  phone,
  radius,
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
import { Circle, Tap } from "../components/Controls";
import { fixtures, selectMode, signedIn, username } from "../api/client";
import { scrollGuard } from "../components/Layout";
import { appMenu, sidebarToggles } from "./menus";
import { enterPage, topBar } from "./focus";
import { PartyButton } from "../party/Menu";
import { ServerActivity } from "./ServerActivity";
import { NewBadge } from "../components/NewBadge";

import { Icon, type SymbolName } from "../components/Icon";
const symbols: Record<Tab, SymbolName> = {
  Home: "home",
  Movies: "movie",
  TV: "tv",
  Music: "music",
  Books: "book",
  Podcasts: "podcast",
  Radio: "radio",
};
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
      <Each of={fixtures() || signedIn() ? tabs : []}>
        {(tab) => (
          <Tap
            label={tab()}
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
                borderRadius: radius.button,
              },
            ]}
          >
            <Icon
              name={symbols[tab()]}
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
              {tab()}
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
        backgroundColor: ink.frame,
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <View style={[row, { height: 56, paddingHorizontal: 4 }]}>
        <Each of={tabs}>
          {(tab) => (
            <Tap
              label={tab()}
              id={"tab-" + tab()}
              press={() => go(tab())}
              selected={active(tab())}
              style={[center, {
                flex: 1,
                minWidth: 0,
                height: 52,
                gap: 3,
                borderRadius: radius.button,
              }]}
            >
              <Icon
                name={symbols[tab()]}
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
                {tab()}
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
        : <Circle id="app-menu" icon="more" label="Menu" size={19} press={popup} />}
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
            label="Back"
            id="back"
            icon="left"
            disabled={!nav.canBack()}
            press={back}
            size={19}
          />
          <Circle
            label="Forward"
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
                label={sidebarHidden() ? "Show sidebar" : "Hide sidebar"}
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
        {fixtures() && width() > 900 && !crowded()
          ? (
            <Tap
              id="mode-fixtures"
              label="Exit fixture mode"
              press={() => void selectMode("server")}
              style={{ padding: 10, borderRadius: radius.button, backgroundColor: ink.selected }}
            >
              <Text style={type.eyebrow}>FIXTURES</Text>
            </Tap>
          )
          : null}
        {fixtures() || signedIn()
          ? (
            <Circle
              id="search"
              icon="search"
              label="Search"
              selected={shownSection() === "Search"}
              press={() => openSection("Search")}
            />
          )
          : null}
        <PartyButton />
        {/* Native window controls take up the ends of the title bar at phone widths. */}
        {isAvailable && phone() ? null : <ServerActivity />}
        <Circle
          id="settings"
          icon="settings"
          label="Settings"
          selected={shownSection() === "Settings"}
          press={() => go("Settings")}
        />
        {signedIn() || fixtures()
          ? (
            <Tap
              id="profile"
              label="Profile"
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
                    backgroundColor: ink.accent,
                    backgroundImage: ink.avatar,
                  },
                ]}
              >
                <Text style={[type.title, { fontWeight: 750, color: ink.onPrimary }]}>
                  {fixtures() ? "K" : username().slice(0, 1).toUpperCase() || "?"}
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
        backgroundColor: ink.frame,
        zIndex: 2,
      }}
    >
      {isAvailable
        ? <TitleBar style={{ height: barHeight }}>{content}</TitleBar>
        : <View style={[row, { height: barHeight }]}>{content}</View>}
      {splitBar() && !phone() && (signedIn() || fixtures())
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

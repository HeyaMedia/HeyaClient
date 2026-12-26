// Settings: the account, this app's settings, and administration of the
// connected Heya server. The sidebar's links are pages of one route; each
// page mounts on its own, so polling stops when another page shows.
import { createAnimatedValue, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { current, openSection } from "../store";
import { center, compact, ink, inset, radius, row, type } from "../theme";
import { Button, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { Page } from "../components/Layout";
import { Sidebar, type SideGroup, type SideLink } from "../components/Sidebar";
import { link, server, signedIn } from "../api/client";
import { rights } from "../api/rights";
import { ServerPanel } from "./admin/Server";
import { OverviewPanel } from "./admin/Overview";
import { LibrariesPanel } from "./admin/Libraries";
import { ActivityPanel } from "./admin/Activity";
import { MetadataEditorPanel } from "./admin/MetadataEditor";
import { MetadataPanel } from "./admin/Metadata";
import { AccountsPanel } from "./admin/Accounts";
import { SonicPanel } from "./admin/Sonic";
import { TrickplayPanel } from "./admin/Trickplay";
import { SkipMarkersPanel } from "./admin/SkipMarkers";
import { HardwarePanel } from "./admin/Hardware";
import { ConversionsPanel } from "./admin/Conversions";
import { GlancePanel } from "./admin/Glance";
import { DatabasePanel } from "./admin/Queries";
import { SupportPanel } from "./admin/Support";
import { SystemPanel } from "./admin/System";
import { LogsPanel } from "./admin/Logs";
import { StoragePanel } from "./admin/Storage";
import { TrafficPanel } from "./admin/Traffic";
import { NetworkPanel } from "./admin/Network";
import { Blocked } from "./admin/parts";
import {
  AppearanceSettings,
  DeviceSettings,
  HomeSettings,
  KeyboardSettings,
  PlaybackSettings,
  ReadingSettings,
} from "./settings/Panels";
import { Group } from "./settings/controls";
import { findSettings } from "./settings/find";
import { ServicesPanel } from "./settings/Services";
import { ProfileLists } from "./Lists";
import { PartySettings } from "../party/Settings";
import { StatsPanel } from "./Stats";
import { HistoryPanel } from "./History";
import { enterPage } from "../shell/focus";
import { collapseBar } from "../components/Hero";
import { Path, PathBar } from "../components/Path";
import { settingsPath } from "./settings/path";

export { Setting } from "./settings/controls";

const administration = [
  "Dashboard",
  "Activity",
  "Libraries",
  "Metadata",
  "Metadata editor",
  "Music analysis",
  "Trickplay",
  "Skip intro/credits",
  "Hardware",
  "Conversions",
  "Accounts",
  "Storage",
  "Network",
  "Traffic",
  "System",
  "Logs",
  "Database",
  "Support report",
  "Diagnostics",
];
const groups: SideGroup[] = [
  {
    heading: "Account",
    links: [
      { name: "Profile", icon: "user" },
      { name: "History", icon: "restart" },
      { name: "Server", icon: "server" },
      { name: "Import and export", icon: "globe" },
    ],
  },
  {
    heading: "This app",
    links: [
      { name: "Appearance", icon: "grid" },
      { name: "Playback", icon: "play" },
      { name: "This device", icon: "settings" },
    ],
  },
  {
    heading: "Administration",
    links: [
      { name: "Dashboard", icon: "gauge", tint: "matching" },
      { name: "Activity", icon: "queue", tint: "scans" },
      { name: "Libraries", icon: "folder", tint: "books" },
      { name: "Metadata", icon: "globe", tint: "previews" },
      { name: "Music analysis", icon: "equalizer", tint: "analysis" },
      { name: "Users", key: "Accounts", id: "side-Accounts", icon: "users", tint: "artwork" },
    ],
  },
  {
    heading: "Server",
    links: [
      { name: "Conversions", icon: "broadcast", tint: "streams" },
      { name: "Hardware", icon: "devices", tint: "artwork" },
      { name: "Trickplay", icon: "movie", tint: "previews" },
      { name: "Skip intro/credits", icon: "next", tint: "scans" },
      { name: "Network", icon: "globe", tint: "network" },
      { name: "Diagnostics", icon: "activity", tint: "markers" },
    ],
  },
];
const forAdministrators = ["Administration", "Server"];
/** Pages that share one link stand side by side as tabs. The first has the link's name. */
const together: SideLink[][] = [
  [{ name: "History", icon: "restart" }, { name: "Statistics", icon: "activity" }],
  [{ name: "Metadata", icon: "globe" }, { name: "Metadata editor", icon: "edit" }],
  [{ name: "Appearance", icon: "grid" }, { name: "Home", icon: "home" }],
  [{ name: "Playback", icon: "play" }, { name: "Reading", icon: "book" }],
  [
    { name: "This device", icon: "settings" },
    { name: "Keyboard", icon: "keyboard" },
    { name: "About", icon: "info" },
  ],
  [
    { name: "Diagnostics", icon: "activity" },
    { name: "System", icon: "gauge" },
    { name: "Storage", icon: "server" },
    { name: "Database", icon: "grid" },
    { name: "Traffic", icon: "globe" },
    { name: "Logs", icon: "libraryList" },
    { name: "Support report", icon: "info" },
  ],
];
/** The first tab of a link, when it names something else than the page itself. */
const tabNames: Record<string, string> = { Diagnostics: "Overview" };
const areaOf = (x: SideLink) => x.key ?? x.name;
const tabsOf = (area: string) =>
  together.find((pages) => pages.some((x) => areaOf(x) === area)) ?? [];
/** Pages that were split or renamed, for a place that this device remembers. */
const moved: Record<string, string> = { Streaming: "Conversions" };
/** The areas that have another name on the screen. */
const titles: Record<string, string> = { Accounts: "Users" };
const descriptions: Record<string, string> = {
  Server: "The Heya server this app connects to.",
  "Import and export":
    "Connect Heya with other services: bring in what you played there, and send what you play here.",
  History: "Everything you watched and listened to, newest first.",
  Statistics: "What you played, when, and what you come back to.",
  Appearance: "How the app looks on this device.",
  "This device": "Quality and stored music on this device, and what the app can play here.",
  About: "Heya and where its data comes from.",
  Home: "The rows of Home and their order.",
  Playback: "Video, music and radio playback.",
  Reading: "How books open in the reader.",
  Keyboard: "Keyboard shortcuts. They work while no text field has the focus.",
  Dashboard: "Who is playing, what the server is doing and what needs you.",
  Activity: "Everything the server does in the background, when it runs and what failed.",
  Libraries: "What the server holds, where it is and how its scans go.",
  Metadata: "Metadata lookups that need a choice or a retry.",
  "Metadata editor": "Every title of a library, with its details, pictures and files.",
  Accounts: "Who can sign in, what they can open and on which devices they are.",
  "Music analysis": "How Heya listens to your music for mixes, similar songs and search.",
  Conversions: "Video that the server changes while it plays, for players that need it.",
  Hardware: "The graphics cards and the processor that convert video, and how fast they are.",
  Trickplay: "The small pictures you see while you drag along the timeline.",
  "Skip intro/credits": "Where the times behind the skip buttons come from.",
  Storage: "Free space, library sizes and the server's own data.",
  Network: "How devices and other apps reach this server.",
  Traffic: "How fast the server answers, who is connected and which sign-ins failed.",
  System: "The computer that Heya runs on, and what each part of the server uses.",
  Database: "How large the database is, what is slow in it, and its upkeep.",
  "Support report": "What to send along when you report a fault.",
  Logs: "What the server reports while it runs.",
  Diagnostics: "How the server is doing, at a glance. The tabs have the details.",
};

/** The pages behind one link of the side list. Each is a link, because it opens another page. */
function AreaTabs(p: { pages: SideLink[]; active: string; open: (name: string) => void }) {
  return (
    <View
      accessibilityLabel={p.pages[0].name + " pages"}
      style={[row, {
        marginTop: 8,
        alignSelf: "flex-start",
        maxWidth: "100%",
        flexWrap: "wrap",
        gap: 3,
        padding: 3,
        borderRadius: radius.button + 3,
        backgroundColor: ink.surface,
      }]}
    >
      <Each of={p.pages} key={(x) => x.name}>
        {(x) => (
          <Tap
            id={"area-" + areaOf(x())}
            label={tabNames[areaOf(x())] ?? x().name}
            selected={areaOf(x()) === p.active}
            press={() => areaOf(x()) !== p.active && p.open(areaOf(x()))}
            hover={{ backgroundColor: areaOf(x()) === p.active ? ink.selected : ink.hover }}
            style={[row, {
              height: 36,
              paddingHorizontal: 13,
              borderRadius: radius.button,
              backgroundColor: areaOf(x()) === p.active ? ink.selected : ink.clear,
            }]}
          >
            <Text
              style={[type.label, {
                fontSize: 13,
                color: areaOf(x()) === p.active ? ink.accent : ink.secondary,
              }]}
            >
              {tabNames[areaOf(x())] ?? x().name}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

function About() {
  return (
    <View style={{ paddingHorizontal: inset() }}>
      <View style={{ gap: 12, maxWidth: 720 }}>
        <Text style={type.body}>
          Heya plays your media library. Movie, series, and artist details come from the Heya
          metadata service.
        </Text>
        <Text style={[type.meta, { lineHeight: 19 }]}>
          This product uses the TMDB API but is not endorsed or certified by TMDB. Broadcast
          schedules come from TVmaze (CC BY-SA). Music data comes from MusicBrainz. Ratings come
          from IMDb, Rotten Tomatoes, and Metacritic through OMDb.
        </Text>
      </View>
    </View>
  );
}

// Administration pages need a session; the server decides what it allows
// and each page shows a refusal (HTTP 401 or 403) where it happens.
function Administration(p: { area: string }) {
  const page = () =>
    p.area === "Dashboard"
      ? <OverviewPanel />
      : p.area === "Libraries"
      ? <LibrariesPanel />
      : p.area === "Activity"
      ? <ActivityPanel />
      : p.area === "Metadata"
      ? <MetadataPanel />
      : p.area === "Metadata editor"
      ? <MetadataEditorPanel />
      : p.area === "Music analysis"
      ? <SonicPanel />
      : p.area === "Trickplay"
      ? <TrickplayPanel />
      : p.area === "Skip intro/credits"
      ? <SkipMarkersPanel />
      : p.area === "Hardware"
      ? <HardwarePanel />
      : p.area === "Conversions"
      ? <ConversionsPanel />
      : p.area === "Storage"
      ? <StoragePanel />
      : p.area === "Network"
      ? <NetworkPanel />
      : p.area === "Traffic"
      ? <TrafficPanel />
      : p.area === "Database"
      ? <DatabasePanel />
      : p.area === "Support report"
      ? <SupportPanel />
      : p.area === "System"
      ? <SystemPanel />
      : p.area === "Logs"
      ? <LogsPanel />
      : p.area === "Diagnostics"
      ? <GlancePanel />
      : <AccountsPanel />;
  return (
    <>
      {signedIn()
        ? (
          page()
        )
        : (
          <Blocked
            title={link() === "expired" ? "Sign in again" : "Connect to a server"}
            text={link() === "expired"
              ? "The server rejected the session (HTTP 401). Sign in again to manage it."
              : server()
              ? "Sign in to " + server() + " to manage it."
              : "Administration manages a Heya server. Add the server's address and sign in first."}
            action={
              <Button
                primary
                id="open-server"
                icon="server"
                label="Open server settings"
                press={() => openSection("Settings", "Server")}
              />
            }
          />
        )}
    </>
  );
}

/** The text in the search field above the pages of Settings. */
const sought = signal("");

function SettingsSearch() {
  return (
    <View
      style={[row, {
        gap: 9,
        paddingHorizontal: 11,
        height: 42,
        borderRadius: radius.button,
        backgroundColor: ink.page,
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
      focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
    >
      <Icon name="search" size={16} color={ink.muted} />
      <Input
        testID="settings-search"
        accessibilityLabel="Search settings"
        placeholder="Search settings"
        value={sought()}
        onChange={(e) => sought.set(e.value)}
        autoCapitalize="none"
        autoCorrect={false}
        style={{
          flex: 1,
          minWidth: 0,
          height: 38,
          fontSize: 14,
          color: ink.text,
          caretColor: ink.accent,
          placeholderColor: ink.muted,
        }}
      />
    </View>
  );
}

// On a phone the sidebar becomes an index: Settings opens on a grouped list
// of its pages, and each page leads back to it.
function Index(p: { groups: SideGroup[] }) {
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 22, paddingBottom: 20, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>
          {server() ? "HEYA  ·  " + server().replace(/^https?:\/\//, "").toUpperCase() : "HEYA"}
        </Text>
        <Text style={[type.display, { fontSize: 34 }]}>Settings</Text>
        <View style={{ marginTop: 8 }}>
          <SettingsSearch />
        </View>
      </View>
      <View style={{ paddingHorizontal: inset(), gap: 26 }}>
        <Each of={p.groups} key={(g) => g.heading ?? ""}>
          {(g) => (
            <Group title={g().heading}>
              <Each of={g().links} key={(l) => l.id ?? l.name}>
                {(l) => (
                  <Tap
                    id={l().note ? l().id! : "settings-" + (l().key ?? l().name)}
                    label={l().name}
                    press={() => enterPage(() => open(l().key ?? l().name))}
                    style={[row, {
                      gap: 14,
                      paddingHorizontal: 14,
                      minHeight: 56,
                      borderTopWidth: 1,
                      borderColor: ink.rule,
                    }]}
                  >
                    <View
                      style={[center, {
                        width: 32,
                        height: 32,
                        borderRadius: radius.button - 2,
                        backgroundColor: ink.selected,
                      }]}
                    >
                      <Icon name={l().icon ?? "settings"} size={17} color={ink.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[type.label, { fontSize: 15 }]}>{l().name}</Text>
                      {l().note
                        ? <Text style={[type.meta, { fontSize: 12 }]}>{l().note}</Text>
                        : null}
                    </View>
                    <Icon name="right" size={16} color={ink.muted} />
                  </Tap>
                )}
              </Each>
            </Group>
          )}
        </Each>
      </View>
    </Page>
  );
}

/** Opens a page of Settings and ends the search that led to it. */
function open(name: string) {
  sought.set("");
  openSection(name === "Profile" ? "Profile" : "Settings", name === "Profile" ? "" : name);
}

// Whether the server said that this session's account is no administrator. The
// links stay until then, so an administrator never sees them appear late.
const plain = () => rights()?.admin === false;

/** The links that this account has. */
const ownGroups = (): SideGroup[] =>
  plain() ? groups.filter((group) => !forAdministrators.includes(group.heading ?? "")) : groups;
/** The same with every page of a link that opens several. */
const everyPage = (): SideGroup[] =>
  ownGroups().map((group) => ({
    ...group,
    links: group.links.flatMap((link) => {
      const tabs = tabsOf(link.name);
      return tabs.length ? tabs : [link];
    }),
  }));
/** The pages of the account and of this app. */
export const settingsPages = (): SideLink[] =>
  everyPage().filter((group) => !forAdministrators.includes(group.heading ?? ""))
    .flatMap((group) => group.links);
/** The settings that match, on the pages that this account has. */
export const settingsFor = (query: string): SideLink[] => findSettings(query, everyPage());

export function Preferences(p: { profile: boolean }) {
  const page = untracked(current);
  const active = p.profile ? "Profile" : moved[page.area] ?? (page.area || "Appearance");
  const admin = administration.includes(active);
  const tabs = tabsOf(active);
  const path = settingsPath(active, admin, tabs[0]?.name);
  const y = createAnimatedValue(page.offsets.page ?? 0);
  // Nothing of a page's own actions here: the bar only says where a long page is.
  const bar = collapseBar({
    y,
    at: 170,
    children: (
      <PathBar parts={[...path, { id: "settings-here", label: titles[active] ?? active }]} />
    ),
  });
  const listed = (): SideGroup[] => {
    if (!sought().trim()) return ownGroups();
    const links = settingsFor(sought());
    return [{ heading: links.length ? "Found" : "Nothing found", links }];
  };
  const body = () =>
    page.adminLibrary && signedIn() ? <LibrariesPanel /> : (
      <View style={{ flex: 1, minHeight: 0 }}>
        <Page
          flush
          restoreAfterLayout={admin || active === "Server" || active === "Import and export"}
          scrollValue={y}
          onOffset={bar.onOffset}
        >
          <View
            style={{
              paddingHorizontal: inset(),
              paddingTop: compact() ? 12 : 26,
              paddingBottom: 22,
              gap: 8,
            }}
          >
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              <Path parts={path} accent={ink.accent} />
              {admin && server()
                ? (
                  <Text style={[type.mono, { fontSize: 10 }]}>
                    {server().replace(/^https?:\/\//, "").toUpperCase()}
                  </Text>
                )
                : null}
            </View>
            <Text style={[type.display, compact() && { fontSize: 34 }]}>
              {titles[active] ?? active}
            </Text>
            {descriptions[active]
              ? (
                <Text style={[type.meta, { fontSize: 14, lineHeight: 20 }]}>
                  {descriptions[active]}
                </Text>
              )
              : null}
            {tabs.length
              ? (
                <AreaTabs
                  pages={tabs}
                  active={active}
                  open={(name) => enterPage(() => open(name))}
                />
              )
              : null}
          </View>
          {active === "Profile"
            ? (
              signedIn()
                ? (
                  <View style={{ gap: 28 }}>
                    <View style={{ paddingHorizontal: inset() }}>
                      <View style={{ maxWidth: 760, width: "100%" }}>
                        <ProfileLists />
                      </View>
                    </View>
                    <View style={{ paddingHorizontal: inset() }}>
                      <View style={{ maxWidth: 760, width: "100%" }}>
                        <PartySettings />
                      </View>
                    </View>
                    <ServerPanel />
                  </View>
                )
                : <ServerPanel />
            )
            : active === "History"
            ? (signedIn() ? <HistoryPanel /> : <ServerPanel />)
            : active === "Statistics"
            ? (signedIn() ? <StatsPanel /> : <ServerPanel />)
            : active === "Server"
            ? <ServerPanel />
            : active === "Import and export"
            ? (signedIn() ? <ServicesPanel /> : <ServerPanel />)
            : admin
            ? <Administration area={active} />
            : active === "Home"
            ? <HomeSettings />
            : active === "Playback"
            ? <PlaybackSettings />
            : active === "Reading"
            ? <ReadingSettings />
            : active === "Keyboard"
            ? <KeyboardSettings />
            : active === "This device"
            ? <DeviceSettings />
            : active === "About"
            ? <About />
            : <AppearanceSettings />}
        </Page>
        {bar.view}
      </View>
    );
  return (
    <>
      {compact() && !p.profile && !page.area ? <Index groups={listed()} /> : compact()
        ? (
          body()
        )
        : (
          <Sidebar
            groups={listed()}
            tab={page.tab}
            active={tabs[0]?.name ?? active}
            top={<SettingsSearch />}
            onSelect={(name) => {
              if (name === active && !page.adminLibrary) sought.set("");
              else open(name);
            }}
          >
            {body()}
          </Sidebar>
        )}
    </>
  );
}

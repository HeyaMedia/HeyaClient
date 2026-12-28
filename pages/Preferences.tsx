// Settings: the account, this app's settings, and administration of the
// connected Heya server. The sidebar's links are pages of one route; each
// page mounts on its own, so polling stops when another page shows.
import { createAnimatedValue, signal, Text, untracked, View } from "nsh";
import { later, said, t } from "../i18n";
import { Input } from "nsh/base";
import { current, openSection } from "../store";
import {
  center,
  compact,
  curve,
  fieldText,
  ink,
  inset,
  radius,
  raised,
  rounding,
  row,
  sunken,
  type,
} from "../theme";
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
import { CleanUpPanel } from "./admin/CleanUp";
import { SonicPanel } from "./admin/Sonic";
import { TrickplayPanel } from "./admin/Trickplay";
import { SkipMarkersPanel } from "./admin/SkipMarkers";
import { HardwarePanel } from "./admin/Hardware";
import { AiPanel } from "./admin/Ai";
import { AiForMePanel } from "./settings/AiForMe";
import { ConversionsPanel } from "./admin/Conversions";
import { GlancePanel } from "./admin/Glance";
import { DatabasePanel } from "./admin/Queries";
import { SupportPanel } from "./admin/Support";
import { SystemPanel } from "./admin/System";
import { LogsPanel } from "./admin/Logs";
import { StoragePanel } from "./admin/Storage";
import { TrafficPanel } from "./admin/Traffic";
import { NetworkPanel } from "./admin/Network";
import { FromOutsidePanel } from "./admin/FromOutside";
import { ServerAddressesPanel } from "./admin/ServerAddresses";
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
import { RequestsPanel } from "./settings/Requests";
import { requests } from "../api/requests";
import { useRequests } from "../components/RequestButton";
import { enterPage } from "../shell/focus";
import { collapseBar } from "../components/Hero";
import { Path, PathBar } from "../components/Path";
import { settingsPath } from "./settings/path";

export { Setting } from "./settings/controls";

// Names of pages are keys. `later` marks them for translation, and `said` shows them.
const administration = [
  "Dashboard",
  "Activity",
  "Libraries",
  "Clean up",
  "Metadata",
  "Metadata editor",
  "Music analysis",
  "AI provider",
  "Trickplay",
  "Skip intro/credits",
  "Hardware",
  "Conversions",
  "Accounts",
  "Storage",
  "Network",
  "Server addresses",
  "From outside",
  "Traffic",
  "System",
  "Logs",
  "Database",
  "Support report",
  "Diagnostics",
];
const groups: SideGroup[] = [
  {
    heading: later("Account"),
    links: [
      { name: later("Profile"), icon: "user" },
      { name: later("History"), icon: "restart" },
      { name: later("Requests"), icon: "plus" },
      { name: later("Server"), icon: "server" },
      { name: later("AI"), icon: "autopilot" },
      { name: later("Import and export"), icon: "globe" },
    ],
  },
  {
    heading: later("This app"),
    links: [
      { name: later("Appearance"), icon: "grid" },
      { name: later("Playback"), icon: "play" },
      { name: later("This device"), icon: "settings" },
    ],
  },
  {
    heading: later("Administration"),
    links: [
      { name: later("Dashboard"), icon: "gauge", tint: "matching" },
      { name: later("Activity"), icon: "queue", tint: "scans" },
      { name: later("Libraries"), icon: "folder", tint: "books" },
      { name: later("Clean up"), icon: "check", tint: "streams" },
      { name: later("Metadata"), icon: "globe", tint: "previews" },
      { name: later("Music analysis"), icon: "equalizer", tint: "analysis" },
      {
        name: later("AI"),
        key: "AI provider",
        id: "side-AI provider",
        icon: "autopilot",
        tint: "markers",
      },
      {
        name: later("Users"),
        key: "Accounts",
        id: "side-Accounts",
        icon: "users",
        tint: "artwork",
      },
    ],
  },
  {
    heading: later("Server"),
    links: [
      { name: later("Conversions"), icon: "broadcast", tint: "streams" },
      { name: later("Hardware"), icon: "devices", tint: "artwork" },
      { name: later("Trickplay"), icon: "movie", tint: "previews" },
      { name: later("Skip intro/credits"), icon: "next", tint: "scans" },
      { name: later("Network"), icon: "globe", tint: "network" },
      { name: later("Diagnostics"), icon: "activity", tint: "markers" },
    ],
  },
];
const forAdministrators = ["Administration", "Server"];
/** Pages that share one link stand side by side as tabs. The first has the link's name. */
const together: SideLink[][] = [
  [{ name: later("History"), icon: "restart" }, { name: later("Statistics"), icon: "activity" }],
  [{ name: later("Metadata"), icon: "globe" }, { name: later("Metadata editor"), icon: "edit" }],
  [{ name: later("Appearance"), icon: "grid" }, { name: later("Home"), icon: "home" }],
  [{ name: later("Playback"), icon: "play" }, { name: later("Reading"), icon: "book" }],
  [
    { name: later("This device"), icon: "settings" },
    { name: later("Keyboard"), icon: "keyboard" },
    { name: later("About"), icon: "info" },
  ],
  [
    { name: later("Network"), icon: "globe" },
    { name: later("Server addresses"), icon: "server" },
    { name: later("From outside"), icon: "globe" },
  ],
  [
    { name: later("Diagnostics"), icon: "activity" },
    { name: later("System"), icon: "gauge" },
    { name: later("Storage"), icon: "server" },
    { name: later("Database"), icon: "grid" },
    { name: later("Traffic"), icon: "globe" },
    { name: later("Logs"), icon: "libraryList" },
    { name: later("Support report"), icon: "info" },
  ],
];
/** Tabs with another name than their page. */
const tabNames: Record<string, string> = {
  Diagnostics: later("Overview"),
};
/** What stands on the screen for the page of an area. */
const titleOf = (area: string) => said(titles[area] ?? area);
const areaOf = (x: SideLink) => x.key ?? x.name;
/** Without the pages that only an administrator may open, for anybody else. */
const tabsOf = (area: string) =>
  (together.find((pages) => pages.some((x) => areaOf(x) === area)) ?? [])
    .filter((x) => !plain() || !administration.includes(areaOf(x)));
/** Pages that were split or renamed, for a place that this device remembers. */
const moved: Record<string, string> = { Streaming: "Conversions", "AI apps": "AI" };
/** The areas that have another name on the screen. */
const titles: Record<string, string> = {
  Accounts: later("Users"),
  "AI provider": later("AI"),
};
const descriptions: Record<string, string> = {
  Server: later("The Heya server this app connects to."),
  "Import and export": later(
    "Connect Heya with other services: bring in what you played there, and send what you play here.",
  ),
  History: later("Everything you watched and listened to, newest first."),
  Requests: later("What you asked for, and what became of it."),
  Statistics: later("What you played, when, and what you come back to."),
  Appearance: later("How the app looks on this device."),
  "This device": later("Quality and stored music on this device, and what the app can play here."),
  About: later("Heya and where its data comes from."),
  Home: later("The rows of Home and their order."),
  Playback: later("Video, music and radio playback."),
  Reading: later("How books open in the reader."),
  Keyboard: later("Keyboard shortcuts. They work while no text field has the focus."),
  Dashboard: later("Who is playing, what the server is doing and what needs you."),
  Activity: later("Everything the server does in the background, when it runs and what failed."),
  Libraries: later("What the server holds, where it is and how its scans go."),
  "Clean up": later("What Heya tidies by itself, and what you can tidy now."),
  Metadata: later("Metadata lookups that need a choice or a retry."),
  "Metadata editor": later("Every title of a library, with its details, pictures and files."),
  Accounts: later("Who can sign in, what they can open and on which devices they are."),
  "Music analysis": later("How Heya listens to your music for mixes, similar songs and search."),
  AI: later("What AI does for you, and what it may know. This is only for your account."),
  "AI provider": later(
    "AI for the whole server: the provider, the cost, the features and who may use it.",
  ),
  Conversions: later("Video that the server changes while it plays, for players that need it."),
  Hardware: later(
    "The graphics cards and the processor that convert video, and how fast they are.",
  ),
  Trickplay: later("The small pictures you see while you drag along the timeline."),
  "Skip intro/credits": later("Where the times behind the skip buttons come from."),
  Storage: later("Free space, library sizes and the server's own data."),
  Network: later("How devices and other apps reach this server."),
  "Server addresses": later("Where devices reach this server, at home and outside."),
  "From outside": later("How devices that are not at home reach this server, and how much."),
  Traffic: later("How fast the server answers, who is connected and which sign-ins failed."),
  System: later("The computer that Heya runs on, and what each part of the server uses."),
  Database: later("How large the database is, what is slow in it, and its upkeep."),
  "Support report": later("What to send along when you report a fault."),
  Logs: later("What the server reports while it runs."),
  Diagnostics: later("How the server is doing, at a glance. The tabs have the details."),
};

/** The pages behind one link of the side list. Each is a link, because it opens another page. */
function AreaTabs(p: { pages: SideLink[]; active: string; open: (name: string) => void }) {
  return (
    <View
      accessibilityLabel={t("{name} pages", { name: said(p.pages[0].name) })}
      style={[row, {
        marginTop: 8,
        alignSelf: "flex-start",
        maxWidth: "100%",
        flexWrap: "wrap",
        gap: 3,
        padding: 3,
        borderRadius: radius.button + 3,
        borderCurve: curve(),
        backgroundColor: ink.surface,
        ...sunken(),
      }]}
    >
      <Each of={p.pages} key={(x) => x.name}>
        {(x) => (
          <Tap
            id={"area-" + areaOf(x())}
            label={said(tabNames[areaOf(x())] ?? x().name)}
            selected={areaOf(x()) === p.active}
            press={() => areaOf(x()) !== p.active && p.open(areaOf(x()))}
            hover={{ backgroundColor: areaOf(x()) === p.active ? ink.selected : ink.hover }}
            style={[row, {
              height: 36,
              paddingHorizontal: 13,
              ...rounding.button,
              backgroundColor: areaOf(x()) === p.active ? ink.selected : ink.clear,
              ...(areaOf(x()) === p.active ? raised() : {}),
            }]}
          >
            <Text
              style={[type.label, {
                fontSize: 13,
                color: areaOf(x()) === p.active ? ink.accent : ink.secondary,
              }]}
            >
              {said(tabNames[areaOf(x())] ?? x().name)}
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
          {t(
            "Heya plays your media library. Movie, series, and artist details come from the Heya metadata service.",
          )}
        </Text>
        <Text style={[type.meta, { lineHeight: 19 }]}>
          {t(
            "This product uses the TMDB API but is not endorsed or certified by TMDB. Broadcast schedules come from TVmaze (CC BY-SA). Music data comes from MusicBrainz. Ratings come from IMDb, Rotten Tomatoes, and Metacritic through OMDb.",
          )}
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
      : p.area === "Clean up"
      ? <CleanUpPanel />
      : p.area === "Activity"
      ? <ActivityPanel />
      : p.area === "Metadata"
      ? <MetadataPanel />
      : p.area === "Metadata editor"
      ? <MetadataEditorPanel />
      : p.area === "Music analysis"
      ? <SonicPanel />
      : p.area === "AI provider"
      ? <AiPanel />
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
      : p.area === "Server addresses"
      ? <ServerAddressesPanel />
      : p.area === "From outside"
      ? <FromOutsidePanel />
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
            title={link() === "expired" ? t("Sign in again") : t("Connect to a server")}
            text={link() === "expired"
              ? t("The server rejected the session (HTTP 401). Sign in again to manage it.")
              : server()
              ? t("Sign in to {server} to manage it.", { server: server() })
              : t(
                "Administration manages a Heya server. Add the server's address and sign in first.",
              )}
            action={
              <Button
                primary
                id="open-server"
                icon="server"
                label={t("Open server settings")}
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
        ...rounding.button,
        backgroundColor: ink.page,
        ...sunken(),
        borderWidth: 1,
        borderColor: ink.rule,
      }]}
      focusWithinStyle={{ outlineColor: ink.primary, outlineWidth: 2, outlineStyle: "solid" }}
    >
      <Icon name="search" size={16} color={ink.muted} />
      <Input
        testID="settings-search"
        accessibilityLabel={t("Search settings")}
        placeholder={t("Search settings")}
        value={sought()}
        onChange={(e) => sought.set(e.value)}
        autoCapitalize="none"
        autoCorrect={false}
        style={{
          flex: 1,
          minWidth: 0,
          height: 38,
          fontSize: fieldText(14),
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
        <Text style={[type.display, { fontSize: 34 }]}>{t("Settings")}</Text>
        <View style={{ marginTop: 8 }}>
          <SettingsSearch />
        </View>
      </View>
      <View style={{ paddingHorizontal: inset(), gap: 26 }}>
        <Each of={p.groups} key={(g) => g.heading ?? ""}>
          {(g) => (
            <Group title={g().label ?? g().heading}>
              <Each of={g().links} key={(l) => l.id ?? l.name}>
                {(l) => (
                  <Tap
                    id={l().note ? l().id! : "settings-" + (l().key ?? l().name)}
                    label={l().label ?? l().name}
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
                        borderCurve: curve(),
                        backgroundColor: ink.selected,
                      }]}
                    >
                      <Icon name={l().icon ?? "settings"} size={17} color={ink.accent} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[type.label, { fontSize: 15 }]}>{l().label ?? l().name}</Text>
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

/** The names stay keys; the labels are what shows. */
const labeled = (links: SideLink[]) => links.map((x) => ({ ...x, label: said(x.name) }));
/** Requests need HeyArr. Without it, only an administrator sees the page, to connect it. */
const asks = () => {
  const known = requests();
  return !!rights()?.admin ||
    !!known && known.state !== "not_connected" && (known.allowed || !!known.requests.length);
};
/** The links that this account has. */
const ownGroups = (): SideGroup[] =>
  groups.filter((group) => !plain() || !forAdministrators.includes(group.heading ?? ""))
    .map((group) => ({
      ...group,
      label: said(group.heading),
      links: labeled(group.links.filter((x) => x.name !== "Requests" || asks())),
    }));
/** The same with every page of a link that opens several. */
const everyPage = (): SideGroup[] =>
  ownGroups().map((group) => ({
    ...group,
    links: group.links.flatMap((link) => {
      const tabs = tabsOf(link.name);
      return tabs.length ? labeled(tabs) : [link];
    }),
  }));
/** The pages of the account and of this app. */
export const settingsPages = (): SideLink[] =>
  everyPage().filter((group) => !forAdministrators.includes(group.heading ?? ""))
    .flatMap((group) => group.links);
/** The settings that match, on the pages that this account has. */
export const settingsFor = (query: string): SideLink[] => findSettings(query, everyPage());

export function Preferences(p: { profile: boolean }) {
  useRequests();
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
    children: <PathBar parts={[...path, { id: "settings-here", label: titleOf(active) }]} />,
  });
  const listed = (): SideGroup[] => {
    if (!sought().trim()) return ownGroups();
    const links = settingsFor(sought());
    return [{ heading: links.length ? t("Found") : t("Nothing found"), links }];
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
              {titleOf(active)}
            </Text>
            {descriptions[active]
              ? (
                <Text style={[type.meta, { fontSize: 14, lineHeight: 20 }]}>
                  {said(descriptions[active])}
                </Text>
              )
              : null}
            {tabs.length
              ? (
                <AreaTabs
                  pages={tabsOf(active)}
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
            : active === "Requests"
            ? (signedIn() ? <RequestsPanel /> : <ServerPanel />)
            : active === "Statistics"
            ? (signedIn() ? <StatsPanel /> : <ServerPanel />)
            : active === "Server"
            ? <ServerPanel />
            : active === "AI"
            ? (signedIn() ? <AiForMePanel /> : <ServerPanel />)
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

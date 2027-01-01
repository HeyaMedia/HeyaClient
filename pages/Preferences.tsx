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
import { OverviewBadges, OverviewPanel } from "./admin/Overview";
import { LibrariesPanel } from "./admin/Libraries";
import { LibraryDashboard } from "./admin/LibraryDashboard";
import { ActivityPanel } from "./admin/Activity";
import { MetadataEditorPanel } from "./admin/MetadataEditor";
import { AgeRatings } from "./admin/AgeRatings";
import { OnlineServices } from "./admin/OnlineServices";
import { MetadataPanel } from "./admin/Metadata";
import { AccountsPanel } from "./admin/Accounts";
import { CleanUpPanel } from "./admin/CleanUp";
import { SonicPanel } from "./admin/Sonic";
import { TrickplayPanel } from "./admin/Trickplay";
import { SkipMarkersPanel } from "./admin/SkipMarkers";
import { VideoDashboard } from "./admin/VideoDashboard";
import { HardwarePanel } from "./admin/Hardware";
import { AiPanel } from "./admin/Ai";
import { AiForMePanel } from "./settings/AiForMe";
import { ConversionsPanel } from "./admin/Conversions";
import { StreamingDashboard } from "./admin/StreamingDashboard";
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
import {
  attention,
  routeOf,
  sections,
  serverGroup,
  serverPage,
  serverPages,
} from "./settings/server";
import { Badge, Blocked, Panel, Tabs } from "./admin/parts";
import { KeyboardSettings } from "./settings/Keyboard";
import {
  AppearanceSettings,
  DeviceSettings,
  HomeSettings,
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
const groups: SideGroup[] = [
  {
    heading: later("Account"),
    links: [
      { name: later("Profile"), icon: "user" },
      { name: later("History"), icon: "restart" },
      { name: later("Requests"), icon: "plus" },
      { name: later("Server"), icon: "server" },
      { name: later("AI"), icon: "autopilot" },
      { name: later("Import and export"), icon: "transfer" },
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
  ...sections,
];
/** Pages that share one link stand side by side as tabs. The first has the link's name. */
const together: SideLink[][] = [
  [
    { name: later("Profile"), icon: "user" },
    { name: later("Devices"), icon: "devices" },
    { name: later("Security"), icon: "lock" },
  ],
  [{ name: later("History"), icon: "restart" }, { name: later("Statistics"), icon: "activity" }],
  [{ name: later("Appearance"), icon: "grid" }, { name: later("Home"), icon: "home" }],
  [{ name: later("Playback"), icon: "play" }, { name: later("Reading"), icon: "book" }],
  [
    { name: later("This device"), icon: "settings" },
    { name: later("Keyboard"), icon: "keyboard" },
    { name: later("About"), icon: "info" },
  ],
];
const areaOf = routeOf;
const tabsOf = (area: string) => {
  const admin = serverPage(area);
  if (admin) return plain() ? [] : admin.tabs ?? [];
  return together.find((pages) => pages.some((x) => areaOf(x) === area)) ?? [];
};
/** Pages that were split or renamed, for a place that this device remembers. */
const moved: Record<string, string> = { "AI apps": "AI" };
/** The areas that have another name on the screen. */
const descriptions: Record<string, string> = {
  Profile: later("Your account and your lists."),
  Devices: later("Where you are signed in, and the music apps that use your account."),
  Security: later("Your password, and the keys of programs that use your account."),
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
  AI: later("What AI does for you, and what it may know. This is only for your account."),
};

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
      : p.area === "Library dashboard"
      ? <LibraryDashboard />
      : p.area === "Libraries"
      ? <LibrariesPanel />
      : p.area === "Clean up"
      ? <CleanUpPanel />
      : p.area === "Activity"
      ? <ActivityPanel />
      : ["Metadata", "All matches", "Match choices", "Online lookups"].includes(p.area)
      ? <MetadataPanel area={p.area} />
      : p.area === "Age ratings"
      ? (
        <Panel>
          <AgeRatings />
        </Panel>
      )
      : p.area === "Online services" || p.area === "Music services" || p.area === "AI key"
      ? <OnlineServices area={p.area} />
      : p.area === "Metadata editor"
      ? <MetadataEditorPanel />
      : serverPage(p.area)?.key === "Music analysis"
      ? <SonicPanel area={p.area} />
      : p.area === "AI provider"
      ? <AiPanel />
      : p.area === "Trickplay"
      ? <TrickplayPanel />
      : p.area === "Films and TV"
      ? <VideoDashboard />
      : p.area === "Skip intro/credits"
      ? <SkipMarkersPanel />
      : p.area === "Hardware"
      ? <HardwarePanel />
      : p.area === "Streaming"
      ? <StreamingDashboard />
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

// On a phone the Settings breadcrumb opens the grouped list in place of a sidebar.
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
                    {l().count ? <Badge label={String(l().count)} tone="fair" /> : null}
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
const labeled = (links: SideLink[]) =>
  links.map((x) => ({ ...x, label: said(x.name), id: x.id ?? "side-" + areaOf(x) }));
/** Requests need HeyArr. Without it, only an administrator sees the page, to connect it. */
const asks = () => {
  const known = requests();
  return !!rights()?.admin ||
    !!known && known.state !== "not_connected" && (known.allowed || !!known.requests.length);
};
/** The links that this account has. */
const ownGroups = (): SideGroup[] =>
  groups.filter((group) => !plain() || !serverGroup(group.heading))
    .map((group) => ({
      ...group,
      label: said(group.heading),
      links: labeled(group.links.filter((x) => x.name !== "Requests" || asks())).map((x) => ({
        ...x,
        count: attention(areaOf(x)),
      })),
    }));
/** The same with every page of a link that opens several. */
const everyPage = (): SideGroup[] =>
  ownGroups().map((group) => ({
    ...group,
    links: group.links.flatMap((link) => {
      const tabs = tabsOf(areaOf(link));
      if (serverPage(areaOf(link))) {
        return [link, ...labeled(tabs.slice(1)).map((x) => ({ ...x, icon: link.icon }))];
      }
      return tabs.length ? labeled(tabs) : [link];
    }),
  }));
/** The pages of the account and of this app. */
export const settingsPages = (): SideLink[] =>
  everyPage().filter((group) => !serverGroup(group.heading))
    .flatMap((group) => group.links);
/** The settings that match, on the pages that this account has. */
export const settingsFor = (query: string): SideLink[] => findSettings(query, everyPage());

export function Preferences(p: { profile: boolean }) {
  useRequests();
  const page = untracked(current);
  const first = untracked(rights)?.admin ? later("Dashboard") : later("Appearance");
  const index = page.area === "settings-index";
  const requested = p.profile
    ? "Profile"
    : index
    ? first
    : moved[page.area] ?? (page.area || first);
  // An existing tab key can also be the name of its parent (Libraries).
  const home = !serverPage(requested) && requested !== "AI" &&
    serverPages.find((x) => x.name === requested);
  const active = home ? areaOf(home) : requested;
  const parent = serverPage(active);
  const admin = !!parent;
  const title = () => said(parent?.name ?? active);
  const about = parent?.about ?? descriptions[active];
  const tabs = tabsOf(active);
  const path = settingsPath(active, admin, parent ? undefined : tabs[0]?.name);
  const y = createAnimatedValue(page.offsets.page ?? 0);
  // Nothing of a page's own actions here: the bar only says where a long page is.
  const bar = collapseBar({
    y,
    at: 170,
    children: <PathBar parts={[...path, { id: "settings-here", label: title() }]} />,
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
          restoreAfterLayout={admin || active === "Server" || active === "Devices" ||
            active === "Security" || active === "Import and export"}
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
            <Text style={[type.display, (compact() || admin) && { fontSize: 34 }]}>
              {title()}
            </Text>
            {about
              ? (
                <Text style={[type.meta, { fontSize: 14, lineHeight: 20 }]}>
                  {said(about)}
                </Text>
              )
              : null}
            {tabs.length
              ? (
                <Tabs
                  pages={tabsOf(active).map((x) => ({
                    ...x,
                    count: ["Music to do", "Match choices"].includes(areaOf(x))
                      ? attention(areaOf(x))
                      : undefined,
                  }))}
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
                    <ServerPanel part="account" />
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
                  </View>
                )
                : <ServerPanel />
            )
            : active === "Devices"
            ? <ServerPanel part="devices" />
            : active === "Security"
            ? <ServerPanel part="security" />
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
      {rights()?.admin && (active !== "Dashboard" || (compact() && index))
        ? <OverviewBadges />
        : null}
      {compact() && !p.profile && (index || (!page.area && !admin))
        ? <Index groups={listed()} />
        : compact()
        ? (
          body()
        )
        : (
          <Sidebar
            groups={listed()}
            tab={page.tab}
            active={parent ? areaOf(parent) : tabs[0]?.name ?? active}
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

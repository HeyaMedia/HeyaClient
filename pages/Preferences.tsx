// Settings: the account, this app's settings, and administration of the
// connected Heya server. The sidebar's links are pages of one route; each
// page mounts on its own, so polling stops when another page shows.
import { effect, signal, Text, untracked, View } from "nsh";
import { videos } from "../library";
import { current, isWatched, loved, openSection, playlists, saved } from "../store";
import { center, compact, ink, inset, radius, row, type } from "../theme";
import { Button, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { type Cell, Ledger } from "../components/Details";
import { Page } from "../components/Layout";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { fixtures, link, request, server, sessionVersion, signedIn } from "../api/client";
import { ServerPanel } from "./admin/Server";
import { OverviewPanel } from "./admin/Overview";
import { LibrariesPanel } from "./admin/Libraries";
import { ActivityPanel } from "./admin/Activity";
import { JobsPanel } from "./admin/Jobs";
import { SchedulesPanel } from "./admin/Schedules";
import { MetadataPanel } from "./admin/Metadata";
import { AccountsPanel } from "./admin/Accounts";
import { SonicPanel } from "./admin/Sonic";
import { StreamingPanel } from "./admin/Streaming";
import { DiagnosticsPanel } from "./admin/Diagnostics";
import { SystemPanel } from "./admin/System";
import { LogsPanel } from "./admin/Logs";
import { StoragePanel } from "./admin/Storage";
import { TrafficPanel } from "./admin/Traffic";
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
import { ProfileLists } from "./Lists";
import { StatsPanel } from "./Stats";
import { HistoryPanel } from "./History";
import { enterPage } from "../shell/focus";

export { Setting } from "./settings/controls";

const administration = [
  "Dashboard",
  "Activity",
  "Libraries",
  "Jobs",
  "Schedules",
  "Metadata",
  "Music analysis",
  "Streaming",
  "Accounts",
  "Storage",
  "Traffic",
  "System",
  "Logs",
  "Diagnostics",
];
const groups: SideGroup[] = [
  {
    heading: "Account",
    links: [
      { name: "Profile", icon: "user" },
      { name: "History", icon: "restart" },
      { name: "Statistics", icon: "activity" },
      { name: "Server", icon: "server" },
    ],
  },
  {
    heading: "This app",
    links: [
      { name: "Appearance", icon: "grid" },
      { name: "Home", icon: "home" },
      { name: "Playback", icon: "play" },
      { name: "Reading", icon: "book" },
      { name: "Keyboard", icon: "keyboard" },
      { name: "This device", icon: "settings" },
      { name: "About", icon: "info" },
    ],
  },
  {
    heading: "Administration",
    links: [
      { name: "Dashboard", icon: "gauge", tint: "matching" },
      { name: "Activity", icon: "queue", tint: "scans" },
      { name: "Libraries", icon: "folder", tint: "books" },
      { name: "Metadata", icon: "globe" },
      { name: "Music analysis", icon: "equalizer" },
      { name: "Streaming", icon: "broadcast" },
      { name: "Accounts", icon: "users" },
      { name: "Storage", icon: "server" },
      { name: "Traffic", icon: "globe" },
      { name: "System", icon: "gauge" },
      { name: "Logs", icon: "libraryList" },
      { name: "Diagnostics", icon: "activity" },
    ],
  },
  // Pages that a newer one replaces. They go away once the new structure is settled.
  {
    heading: "Earlier pages",
    links: [
      { name: "Jobs", icon: "queue" },
      { name: "Schedules", icon: "restart" },
    ],
  },
];
const forAdministrators = ["Administration", "Earlier pages"];
const descriptions: Record<string, string> = {
  Server: "The Heya server this app connects to.",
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
  Jobs: "Background work queues and the jobs in them.",
  Schedules: "Recurring server tasks and their history.",
  Metadata: "Metadata lookups that need a choice or a retry.",
  Accounts: "Accounts, library access and sign-ins.",
  "Music analysis": "How Heya listens to your music for mixes, similar songs and search.",
  Streaming: "Who is playing, and how the server converts video.",
  Storage: "Free space, library sizes and the server's own data.",
  Traffic: "How fast the server answers, who is connected and which sign-ins failed.",
  System: "The computer that Heya runs on, how busy it is and how full its disks are.",
  Logs: "What the server reports while it runs.",
  Diagnostics: "Whether everything works, what is slow, and a report to share.",
};

function Profile() {
  const watchedCount = () => videos.filter((v) => isWatched(v)).length;
  const cells = (): Cell[] => [
    { label: "My list", value: String(saved().length), note: "titles" },
    { label: "Watched", value: String(watchedCount()), note: "titles" },
    { label: "Loved songs", value: String(loved().length) },
    { label: "Playlists", value: String(playlists().length) },
  ];
  return (
    <View style={{ gap: 24 }}>
      <View style={[row, { gap: 18, paddingHorizontal: inset() }]}>
        <View
          style={{
            width: 72,
            height: 72,
            borderRadius: 36,
            backgroundColor: ink.accent,
            backgroundImage: ink.avatar,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={[type.page, { color: ink.onPrimary }]}>S</Text>
        </View>
        <View style={{ gap: 6 }}>
          <Text style={type.page}>Sample listener</Text>
          <Text style={type.mono}>{"SAMPLE PROFILE  ·  CHANGES LAST UNTIL YOU CLOSE THE APP"}</Text>
        </View>
      </View>
      <Ledger cells={cells()} />
      <View style={{ paddingHorizontal: inset() }}>
        <View style={{ maxWidth: 760, width: "100%" }}>
          <ProfileLists />
        </View>
      </View>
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
      : p.area === "Jobs"
      ? <JobsPanel />
      : p.area === "Schedules"
      ? <SchedulesPanel />
      : p.area === "Metadata"
      ? <MetadataPanel />
      : p.area === "Music analysis"
      ? <SonicPanel />
      : p.area === "Streaming"
      ? <StreamingPanel />
      : p.area === "Storage"
      ? <StoragePanel />
      : p.area === "Traffic"
      ? <TrafficPanel />
      : p.area === "System"
      ? <SystemPanel />
      : p.area === "Logs"
      ? <LogsPanel />
      : p.area === "Diagnostics"
      ? <DiagnosticsPanel />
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

// On a phone the sidebar becomes an index: Settings opens on a grouped list
// of its pages, and each page leads back to it.
function Index(p: { groups: SideGroup[] }) {
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 22, paddingBottom: 20, gap: 6 }}>
        <Text style={[type.mono, { color: ink.accent }]}>
          {server() && !fixtures()
            ? "HEYA  ·  " + server().replace(/^https?:\/\//, "").toUpperCase()
            : "HEYA"}
        </Text>
        <Text style={[type.display, { fontSize: 34 }]}>Settings</Text>
      </View>
      <View style={{ paddingHorizontal: inset(), gap: 26 }}>
        <Each of={p.groups} key={(g) => g.heading ?? ""}>
          {(g) => (
            <Group title={g().heading}>
              <Each of={g().links} key={(l) => l.name}>
                {(l) => (
                  <Tap
                    id={"settings-" + l().name}
                    label={l().name}
                    press={() =>
                      enterPage(() =>
                        openSection(
                          l().name === "Profile" ? "Profile" : "Settings",
                          l().name === "Profile" ? "" : l().name,
                        )
                      )}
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
                    <Text style={[type.label, { flex: 1, fontSize: 15 }]}>{l().name}</Text>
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

// Whether the server said that this session's account is no administrator. The
// links stay until then, so an administrator never sees them appear late.
const account = signal<{ session: number; admin: boolean } | undefined>(undefined);
const plain = () => account()?.session === sessionVersion() && !account()!.admin;

export function Preferences(p: { profile: boolean }) {
  effect(() => {
    const session = sessionVersion();
    if (!signedIn() || untracked(account)?.session === session) return;
    void request("GET", "/v1/sessions/current").then((answer) => {
      if (answer && session === untracked(sessionVersion)) {
        account.set({ session, admin: answer.admin !== false });
      }
    }).catch(() => {}); // The server checks the account on each administration page.
  });
  const page = untracked(current);
  const active = p.profile ? "Profile" : page.area || "Appearance";
  const admin = administration.includes(active);
  const shown = () =>
    fixtures()
      ? groups.slice(0, 2).map((group) => ({
        ...group,
        links: group.links.filter((link) => link.name !== "Statistics" && link.name !== "History"),
      }))
      : plain()
      ? groups.filter((group) => !forAdministrators.includes(group.heading ?? ""))
      : groups;
  const body = () =>
    page.adminLibrary && signedIn()
      ? <LibrariesPanel />
      : (
        <Page flush restoreAfterLayout={admin || active === "Server"}>
          {compact()
            ? (
              <Tap
                id="settings-index"
                label="All settings"
                press={() => enterPage(() => openSection("Settings", ""))}
                style={[row, {
                  gap: 4,
                  alignSelf: "flex-start",
                  marginLeft: inset() - 8,
                  marginTop: 10,
                  paddingHorizontal: 8,
                  minHeight: 40,
                  borderRadius: radius.button,
                }]}
              >
                <Icon name="left" size={16} color={ink.accent} />
                <Text style={[type.label, { color: ink.accent }]}>Settings</Text>
              </Tap>
            )
            : null}
          <View
            style={{
              paddingHorizontal: inset(),
              paddingTop: compact() ? 8 : 26,
              paddingBottom: 22,
              gap: 8,
            }}
          >
            <Text style={[type.mono, { color: ink.accent }]}>
              {p.profile ? "ACCOUNT" : admin
                ? "ADMINISTRATION" +
                  (server() ? "  ·  " + server().replace(/^https?:\/\//, "").toUpperCase() : "")
                : "SETTINGS"}
            </Text>
            <Text style={[type.display, compact() && { fontSize: 34 }]}>{active}</Text>
            {descriptions[active]
              ? (
                <Text style={[type.meta, { fontSize: 14, lineHeight: 20 }]}>
                  {descriptions[active]}
                </Text>
              )
              : null}
          </View>
          {active === "Profile"
            ? (
              fixtures() ? <Profile /> : signedIn()
                ? (
                  <View style={{ gap: 28 }}>
                    <View style={{ paddingHorizontal: inset() }}>
                      <View style={{ maxWidth: 760, width: "100%" }}>
                        <ProfileLists />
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
      );
  return (
    <>
      {compact() && !p.profile && !page.area ? <Index groups={shown()} /> : compact()
        ? (
          body()
        )
        : (
          <Sidebar
            groups={shown()}
            tab={page.tab}
            active={active}
            onSelect={(name) => {
              if (name === active && !page.adminLibrary) return;
              openSection(
                name === "Profile" ? "Profile" : "Settings",
                name === "Profile" ? "" : name,
              );
            }}
          >
            {body()}
          </Sidebar>
        )}
    </>
  );
}

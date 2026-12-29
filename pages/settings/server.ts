import { signal, untracked } from "nsh";
import { sessionVersion } from "../../api/client";
import type { Overview } from "../../api/admin";
import type { SideGroup, SideLink } from "../../components/Sidebar";
import { later } from "../../i18n";

// A page and its first tab share a route. Existing links keep their original keys.
type Page = SideLink & { about: string; tabs?: SideLink[] };
type Section = Omit<SideGroup, "links"> & { links: Page[] };
const tab = (key: string, name: string): SideLink => ({ key, name });

export const sections: Section[] = [
  {
    heading: later("Every day"),
    links: [
      {
        name: later("Overview"),
        key: "Dashboard",
        icon: "gauge",
        about: later("What the server is doing right now."),
        tabs: [
          tab("Dashboard", later("Dashboard")),
          tab("Activity", later("Activity")),
        ],
      },
      {
        name: later("Libraries"),
        key: "Library dashboard",
        icon: "folder",
        about: later("Your folders, and how Heya reads them."),
        tabs: [
          tab("Library dashboard", later("Dashboard")),
          tab("Libraries", later("Settings")),
        ],
      },
      {
        name: later("Matches"),
        key: "Metadata",
        icon: "tag",
        about: later("Whether Heya knows what each file is."),
        tabs: [
          tab("Metadata", later("Dashboard")),
          tab("Match choices", later("Needs you")),
          tab("All matches", later("All matches")),
          tab("Metadata editor", later("Metadata editor")),
          tab("Online lookups", later("Settings")),
        ],
      },
      {
        name: later("Users"),
        key: "Accounts",
        icon: "users",
        about: later("Who can use this server, and what they may see."),
      },
    ],
  },
  {
    heading: later("Your media"),
    links: [
      {
        name: later("Films and TV"),
        key: "Films and TV",
        icon: "movie",
        about: later("What Heya adds to your films and shows."),
        tabs: [
          tab("Films and TV", later("Dashboard")),
          tab("Skip intro/credits", later("Skip intros and credits")),
          tab("Trickplay", later("Timeline pictures")),
          tab("Age ratings", later("Age ratings")),
        ],
      },
      {
        name: later("Music"),
        key: "Music analysis",
        icon: "equalizer",
        about: later("What Heya learns by listening to your songs. The songs stay on your server."),
        tabs: [
          tab("Music analysis", later("Dashboard")),
          tab("Music to do", later("To do")),
          tab("Music models", later("Models")),
          tab("Music settings", later("Settings")),
        ],
      },
      {
        name: later("AI"),
        key: "AI provider",
        icon: "autopilot",
        about: later("What the AI may do, and what it costs."),
      },
    ],
  },
  {
    heading: later("The server"),
    links: [
      {
        name: later("Online services"),
        icon: "plug",
        about: later("Accounts and keys that Heya uses outside your home."),
        tabs: [
          tab("Online services", later("Films and TV")),
          tab("Music services", later("Music")),
          tab("AI key", later("AI")),
        ],
      },
      {
        name: later("Streaming"),
        key: "Streaming",
        icon: "broadcast",
        about: later("How films reach devices that cannot play the file itself."),
        tabs: [
          tab("Streaming", later("Dashboard")),
          tab("Conversions", later("Conversions")),
          tab("Hardware", later("Hardware")),
        ],
      },
      {
        name: later("Network"),
        icon: "network",
        about: later("How devices find and reach this server."),
        tabs: [
          tab("Network", later("At home")),
          tab("Server addresses", later("Server addresses")),
          tab("From outside", later("From outside")),
        ],
      },
      {
        name: later("Maintenance"),
        key: "Diagnostics",
        icon: "activity",
        about: later("Keeping the server tidy, and finding out what is wrong."),
        tabs: [
          tab("Diagnostics", later("Dashboard")),
          tab("Clean up", later("Clean up")),
          tab("System", later("System")),
          tab("Storage", later("Storage")),
          tab("Database", later("Database")),
          tab("Traffic", later("Traffic")),
          tab("Logs", later("Logs")),
          tab("Support report", later("Support report")),
        ],
      },
    ],
  },
];
export const serverPages = sections.flatMap((s) => s.links);
export const routeOf = (link: SideLink) => link.key ?? link.name;
export const serverPage = (area: string) =>
  serverPages.find((page) =>
    routeOf(page) === area || page.tabs?.some((tab) => routeOf(tab) === area)
  );
export const serverGroup = (heading?: string) =>
  sections.some((section) => section.heading === heading);

// The sidebar uses what the panels have already read. Never carry counts to another session.
const known = signal<{ session: number; music?: number; matches?: number; playing?: number }>({
  session: -1,
});
function publish(key: "music" | "matches" | "playing", n: number) {
  const session = untracked(sessionVersion);
  const old = untracked(known);
  if (old.session !== session || old[key] !== n) {
    known.set({ ...(old.session === session ? old : {}), session, [key]: n });
  }
}
export function musicAttention(value: number) {
  publish("music", value);
}
export function matchAttention(data: Overview) {
  const counts = data.metadata.lookup_counts;
  if (counts) publish("matches", (counts.needs_review ?? 0) + (counts.needs_selection ?? 0));
}
export function playingNow(users: string[]) {
  publish("playing", new Set(users).size);
}
export function attention(area: string) {
  if (known().session !== sessionVersion()) return;
  if (area === "Dashboard") return known().playing || undefined;
  const n = area === "Metadata" || area === "Match choices"
    ? known().matches
    : area === "Music analysis" || area === "Music to do"
    ? known().music
    : 0;
  return n || undefined;
}

// Finds a setting by its name or by another word for it. Each line names a page
// of Settings and what is on it, so add a line's entry with the setting itself.
import type { SideGroup, SideLink } from "../../components/Sidebar";
import { later, said } from "../../i18n";
import { serverPage } from "./server";
import { inBrowser } from "../../player/audio";

/** What a page holds: the name on the page, and other words people look for. */
type Entry = [name: string, words?: string];

const pages: Record<string, Entry[]> = {
  Profile: [[later("Lists")], [later("My list")], [
    later("Invitations"),
    later("party parties together friends", "other words people search for"),
  ]],
  History: [[later("History"), later("watched listened recent", "other words people search for")]],
  Statistics: [[
    later("Statistics"),
    later("charts numbers year", "other words people search for"),
  ]],
  Security: [
    [
      later("Two-step sign-in"),
      later("2fa two factor authenticator code", "other words people search for"),
    ],
    [later("Change username"), later("rename account name", "other words people search for")],
    [later("Change password"), later("sign in security", "other words people search for")],
    [later("API tokens"), later("keys apps access", "other words people search for")],
  ],
  Devices: [
    [
      later("Signed-in devices"),
      later("sessions sign out log out", "other words people search for"),
    ],
    [
      later("Allow a device"),
      later("television code quick connect", "other words people search for"),
    ],
    [later("Music apps"), later("subsonic password phone app", "other words people search for")],
  ],
  Server: [[later("Add a server")], [later("Library access")]],
  "Import and export": [
    [
      later("Import and export"),
      later("outside services connect keys sign in", "other words people search for"),
    ],
    [later("Plex"), later("server sign in login connection", "other words people search for")],
    [
      later("Import watch state"),
      later(
        "plex watched history plays scrobbles resume progress",
        "other words people search for",
      ),
    ],
    [later("Import playlists"), later("plex music", "other words people search for")],
    [
      later("Import listening history"),
      later("listenbrainz last.fm scrobbles earlier plays", "other words people search for"),
    ],
    [
      later("ListenBrainz"),
      later(
        "listening services history elsewhere scrobble earlier plays loved songs",
        "other words people search for",
      ),
    ],
    [
      later("Last.fm"),
      later(
        "api key listening services history elsewhere scrobble earlier plays loved songs",
        "other words people search for",
      ),
    ],
  ],
  Appearance: [
    [
      later("Language"),
      later("translation translate english", "other words people search for"),
    ],
    [later("Accent color"), later("colour theme", "other words people search for")],
    [
      later("Color theme"),
      later("dark light black midnight dim background surface", "other words people search for"),
    ],
    [later("Corners"), later("round", "other words people search for")],
    [
      later("Transparency"),
      later("glass blur reduce solid see-through accessibility", "other words people search for"),
    ],
    [later("Reduce motion"), later("animation accessibility", "other words people search for")],
    [later("Background picture"), later("ambient artwork", "other words people search for")],
    [later("Background blur"), later("backdrop picture sharp", "other words people search for")],
    [
      later("Background strength"),
      later("backdrop picture visible", "other words people search for"),
    ],
    [
      later("Lightest background"),
      later("brightness maximum backdrop picture", "other words people search for"),
    ],
    [
      later("Darkest background"),
      later("brightness minimum backdrop picture", "other words people search for"),
    ],
    [later("Compact grid"), later("posters size", "other words people search for")],
    [later("TV layout"), later("television remote couch", "other words people search for")],
    [later("Text size"), later("font accessibility zoom", "other words people search for")],
  ],
  Home: [
    [later("Large banner"), later("hero", "other words people search for")],
    [later("Banner height"), later("hero", "other words people search for")],
    [later("Play trailers"), later("video sound", "other words people search for")],
    [later("Rows of Home"), later("order hide", "other words people search for")],
  ],
  Playback: [
    [later("Languages by library"), later("audio subtitles dub", "other words people search for")],
    [
      later("Hide subtitles for audio in the same language"),
      later("captions", "other words people search for"),
    ],
    [
      later("Preferred subtitle type"),
      later("captions forced sdh", "other words people search for"),
    ],
    [later("Subtitle size"), later("captions", "other words people search for")],
    [later("Subtitle style"), later("captions", "other words people search for")],
    [later("Play the next episode"), later("autoplay", "other words people search for")],
    [later("Skip intros and recaps"), later("credits", "other words people search for")],
    [later("Skip previews of the next episode")],
    [later("Preferred edition"), later("director's cut", "other words people search for")],
    [later("Crossfade"), later("gapless music", "other words people search for")],
    [later("DJ mixing"), later("beat matching automix", "other words people search for")],
    [later("Equalizer"), later("eq sound bass treble", "other words people search for")],
    [
      later("Volume leveling"),
      later("even loudness normalization replaygain target level", "other words people search for"),
    ],
    [later("Headphones"), later("autoeq correction model sound", "other words people search for")],
    [later("Crossfeed"), later("headphone sound", "other words people search for")],
    ...(inBrowser
      ? []
      : [[later("Bass boost"), later("sound", "other words people search for")] as Entry]),
    [later("Play radio streams"), later("stations", "other words people search for")],
  ],
  Reading: [
    [later("Page color"), later("colour dark sepia books", "other words people search for")],
    [later("Book layout"), later("scroll pages", "other words people search for")],
    [later("Typeface"), later("font", "other words people search for")],
    [later("Line spacing")],
    [later("Page fit"), later("comics", "other words people search for")],
  ],
  Keyboard: [[later("Keyboard shortcuts"), later("keys hotkeys", "other words people search for")]],
  "This device": [
    [
      later("Automatic video quality"),
      later("bitrate resolution", "other words people search for"),
    ],
    [later("Music quality"), later("bitrate lossless", "other words people search for")],
    [later("New song"), later("notifications", "other words people search for")],
    [
      later("Show in Discord"),
      later("rich presence status private mode share", "other words people search for"),
    ],
    [later("Space for music"), later("cache offline storage", "other words people search for")],
    [
      later("Songs to load ahead"),
      later("cache offline preload buffer", "other words people search for"),
    ],
    [
      later("Updates"),
      later("new version upgrade automatically check release", "other words people search for"),
    ],
    [later("Reset settings"), later("defaults", "other words people search for")],
  ],
  About: [[later("About Heya"), later("tmdb credits licenses", "other words people search for")]],
  Dashboard: [
    [later("Dashboard")],
    [later("Restart server")],
    [later("Recent activity")],
    [later("Metadata sync")],
    [later("Active scans")],
    [later("Running jobs")],
    [
      later("Playing now"),
      later("streams who stop message sessions", "other words people search for"),
    ],
    [later("Background work"), later("jobs", "other words people search for")],
  ],
  Activity: [
    [
      later("History"),
      later(
        "schedule run cron UTC hours window parallel pause resume scan all",
        "other words people search for",
      ),
    ],
    [
      later("Jobs"),
      later(
        "queue cancel retry clear finished attempts kind state filter",
        "other words people search for",
      ),
    ],
    [later("Pause or resume work"), later("jobs queues stop", "other words people search for")],
    [later("Jobs at once"), later("workers parallel", "other words people search for")],
    [later("Schedules"), later("cron times nightly tasks", "other words people search for")],
    [later("Failed jobs"), later("errors retry", "other words people search for")],
  ],
  Libraries: [
    [
      later("Scan options"),
      later(
        "inspect decode analyze files scan history retry dismiss cancel",
        "other words people search for",
      ),
    ],
    [
      later("File issues"),
      later(
        "missing path inspection unresolved sidecars folders short damaged songs",
        "other words people search for",
      ),
    ],
    [
      later("Metadata language"),
      later(
        "refresh titles online save pictures details beside media",
        "other words people search for",
      ),
    ],
    [later("Find out who is on screen")],
    [
      later("SMB"),
      later("guest approved shares port sign in network folder", "other words people search for"),
    ],
    [later("Add library"), later("new folder smb nas share", "other words people search for")],
    [later("Library folders"), later("path smb nas share", "other words people search for")],
    [later("Watch folders"), later("automatic changes", "other words people search for")],
    [later("Scheduled scans")],
    [later("Use NFO files and local pictures"), later("metadata", "other words people search for")],
    [later("Create collections automatically")],
    [
      later("Find intros by comparing episodes"),
      later("markers skip credits", "other words people search for"),
    ],
    [later("Remove library"), later("delete", "other words people search for")],
  ],
  "Clean up": [
    [later("Missing files"), later("gone deleted disk remove", "other words people search for")],
    [later("Unused data"), later("clean bundles space cache", "other words people search for")],
    [
      later("Optimize database"),
      later("vacuum tidy slow postgres", "other words people search for"),
    ],
    [later("Trash"), later("empty deleted put back", "other words people search for")],
  ],
  Metadata: [[later("Metadata")], [later("By library")]],
  "Match choices": [
    [
      later("Choose the right title"),
      later(
        "metadata suggestions compare review accept automatic undo AI likely season order episode numbering duplicate",
        "other words people search for",
      ),
    ],
    [
      later("Unmatched files"),
      later(
        "metadata unrecognized place by hand identify assign disc album file name",
        "other words people search for",
      ),
    ],
  ],
  "All matches": [
    [
      later("All matches"),
      later(
        "metadata wrong title fix ID catalog evidence NFO review suggestions rejected search",
        "other words people search for",
      ),
    ],
  ],
  "Metadata editor": [[
    later("Edit details"),
    later(
      "title original sort language description year date rating keywords artwork pictures poster upload files parts subtitles audio tree",
      "other words people search for",
    ),
  ]],
  "Online lookups": [
    [
      later("Metadata lookups"),
      later(
        "match wrong title online log failed retry recheck requests details due",
        "other words people search for",
      ),
    ],
    [later("Look up everything again")],
    [later("Look up titles online")],
  ],
  "Age ratings": [[
    later("Age ratings"),
    later("metadata country fsk pg parental", "other words people search for"),
  ]],
  "Online services": [[
    later("Subtitle account"),
    later(
      "metadata opensubtitles download limit password API key",
      "other words people search for",
    ),
  ]],
  "Music services": [
    [
      later("AcoustID"),
      later(
        "metadata account sound recognition fingerprint connect code",
        "other words people search for",
      ),
    ],
    [
      later("Last.fm"),
      later(
        "metadata api key shared secret listening services scrobbling",
        "other words people search for",
      ),
    ],
    [
      later("Lyrics translation"),
      later("metadata provider keys character limits", "other words people search for"),
    ],
  ],
  "AI key": [[
    later("API key"),
    later("AI provider openai secret test change remove", "other words people search for"),
  ]],
  "Music analysis": [[
    later("Music analysis"),
    later(
      "beats tempo DJ mixing even volume loudness songs per hour description sound key waveform",
      "other words people search for",
    ),
  ]],
  "Music to do": [[
    later("Failed songs"),
    later("music analysis retry missing download", "other words people search for"),
  ]],
  "Music models": [[
    later("Music analysis models"),
    later(
      "sonic mixes similar songs installed version older size",
      "other words people search for",
    ),
  ]],
  "Music settings": [
    [
      later("Songs at once"),
      later(
        "music analysis speed memory faster slow ram provider",
        "other words people search for",
      ),
    ],
    [later("Analyze new songs automatically")],
    [later("Recognize songs by sound")],
  ],
  AI: [
    [
      later("AI"),
      later(
        "artificial intelligence assistant openai chatgpt gpt model",
        "other words people search for",
      ),
    ],
    [later("Radio host"), later("voice speaks between songs", "other words people search for")],
    [
      later("Connect an app"),
      later("mcp claude code cursor token", "other words people search for"),
    ],
  ],
  "AI provider": [
    [
      later("AI provider"),
      later(
        "monthly spending model price voices assistant radio host tonight",
        "other words people search for",
      ),
    ],
    [later("Spent this month"), later("cost price money limit", "other words people search for")],
    [later("Features"), later("artificial intelligence model", "other words people search for")],
    [
      later("AI apps"),
      later("mcp claude code cursor token", "other words people search for"),
    ],
  ],
  Accounts: [
    [
      later("Accounts"),
      later(
        "permissions users password reset delete change disabled access edit subtitles request downloads",
        "other words people search for",
      ),
    ],
    [
      later("What devices can play"),
      later("HDR 10-bit sign out revoke token", "other words people search for"),
    ],
    [later("Create account"), later("user new", "other words people search for")],
    [later("Library access"), later("user permissions rights", "other words people search for")],
    [
      later("Age limit"),
      later("user children kids rating parental", "other words people search for"),
    ],
    [
      later("Streaming limits"),
      later("user quality bitrate devices", "other words people search for"),
    ],
    [later("Administrator"), later("user role rights", "other words people search for")],
    [
      later("Signed-in devices"),
      later("sessions sign out revoke", "other words people search for"),
    ],
  ],
  Conversions: [[later("Conversions")], [
    later("Conversions at once"),
    later("transcode streams ffmpeg", "other words people search for"),
  ], [later("Converted video"), later("cache transcode space", "other words people search for")]],
  Hardware: [[
    later("Hardware conversion"),
    later("transcode gpu graphics card encoder ffmpeg processor", "other words people search for"),
  ]],
  Trickplay: [
    [
      later("Trickplay"),
      later("timeline previews seek bar pictures thumbnails", "other words people search for"),
    ],
    [later("Make missing pictures"), later("ahead of time", "other words people search for")],
  ],
  "Skip intro/credits": [
    [later("Skip intro/credits"), later("markers buttons recap", "other words people search for")],
    [
      later("Look up intros and credits online"),
      later("markers skip buttons introdb aniskip", "other words people search for"),
    ],
  ],
  Storage: [[later("Free space"), later("disk full", "other words people search for")], [
    later("Library sizes"),
  ], [later("Server data"), later("database cache", "other words people search for")]],
  System: [[later("Server version"), later("update", "other words people search for")], [
    later("Processes"),
    later("cpu ram", "other words people search for"),
  ], [later("Restart server"), later("reboot", "other words people search for")]],
  Database: [
    [later("Database queries"), later("sql slow postgres", "other words people search for")],
    [later("Database upkeep"), later("tidy vacuum postgres", "other words people search for")],
    [later("Database indexes"), later("rebuild postgres", "other words people search for")],
  ],
  "Support report": [[
    later("Support file"),
    later("copy help report", "other words people search for"),
  ]],
  Network: [[later("Trusted proxies")], [
    later("Home networks"),
    later("local outside address reverse proxy", "other words people search for"),
  ], [
    later("Let devices find this server"),
    later("home network discovery bonjour", "other words people search for"),
  ], [
    later("Let Jellyfin apps use this server"),
    later("other apps compatible", "other words people search for"),
  ], [
    later("Let Subsonic apps use this server"),
    later("other music apps compatible", "other words people search for"),
  ]],
  "Server addresses": [
    [later("Chromecasts"), later("cast device add remove access", "other words people search for")],
    [
      later("Server addresses"),
      later("url domain remote access outside home", "other words people search for"),
    ],
    [
      later("Port at the router"),
      later("forward open remote access reachable", "other words people search for"),
    ],
  ],
  "From outside": [
    [
      later("Certificate"),
      later("https tls ssl key secure encrypted", "other words people search for"),
    ],
    [
      later("Your own domain"),
      later("url lets encrypt cloudflare dns https", "other words people search for"),
    ],
    [
      later("Secure connections"),
      later("https required encrypted", "other words people search for"),
    ],
    [
      later("Reach this server from outside"),
      later("remote access port forward upnp router", "other words people search for"),
    ],
    [
      later("Limits outside your home"),
      later("remote quality bitrate streams bandwidth", "other words people search for"),
    ],
    [
      later("Paused videos"),
      later("stop idle pause", "other words people search for"),
    ],
  ],
  Traffic: [
    [later("Slow answers"), later("speed latency", "other words people search for")],
    [later("Server errors")],
    [
      later("Requests by address"),
      later("ip failed sign-ins security", "other words people search for"),
    ],
  ],
  Logs: [[
    later("Server logs"),
    later("messages errors warnings", "other words people search for"),
  ]],
  Diagnostics: [[later("Diagnostics")], [
    later("Health", "the state of the server"),
    later("status problems", "other words people search for"),
  ], [
    later("Processor and memory"),
    later("cpu ram load history chart graph", "other words people search for"),
  ], [
    later("Jobs per hour"),
    later("history chart finished failed", "other words people search for"),
  ], [later("Slowest requests"), later("speed", "other words people search for")]],
};

/**
 * The settings that match every word of `query`, on the pages that `groups`
 * show. Names that start with the query come first.
 */
export function findSettings(query: string, groups: readonly SideGroup[]): SideLink[] {
  // "subtitles" also finds "Subtitle size".
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    .map((word) => word.length > 3 ? word.replace(/s$/, "") : word);
  if (!words.length) return [];
  const found = groups.flatMap((group) =>
    group.links.flatMap((page) => {
      // The page itself matches by its own name.
      const area = page.key ?? page.name;
      const parent = serverPage(area);
      const own: Entry[] = [[page.name]];
      const rest = (pages[area] ?? []).filter(([name]) => name !== page.name);
      const also = pages[area]?.find(([name]) => name === page.name)?.[1];
      if (also) own[0][1] = also;
      return [...own, ...rest].flatMap(([name, other]) => {
        // Both the shown words and the English ones find it.
        const shown = said(name);
        const text = [
          shown,
          name,
          said(page.name),
          page.name,
          said(other),
          other,
          area,
          said(area),
          parent?.name,
          said(parent?.name),
        ]
          .filter(Boolean).join(" ").toLowerCase();
        if (!words.every((word) => text.includes(word))) return [];
        const title = shown.toLowerCase();
        return [{
          rank: title.startsWith(words[0])
            ? 0
            : words.every((word) => title.includes(word))
            ? 1
            : 2,
          link: {
            name,
            label: shown,
            key: area,
            id: "find-" + area + "-" + name,
            icon: page.icon,
            note: parent
              ? said(parent.name) + (page.name === parent.name ? "" : " › " + said(page.name))
              : said(name === page.name ? group.heading : page.name),
            again: true,
          },
        }];
      });
    })
  );
  return found.sort((a, b) => a.rank - b.rank).slice(0, 12).map((f) => f.link);
}

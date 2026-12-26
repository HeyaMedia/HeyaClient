// Finds a setting by its name or by another word for it. Each line names a page
// of Settings and what is on it, so add a line's entry with the setting itself.
import type { SideGroup, SideLink } from "../../components/Sidebar";
import { inBrowser } from "../../player/audio";

/** What a page holds: the name on the page, and other words people look for. */
type Entry = [name: string, words?: string];

const pages: Record<string, Entry[]> = {
  Profile: [["Lists"], ["My list"], ["Invitations", "party parties together friends"]],
  History: [["History", "watched listened recent"]],
  Statistics: [["Statistics", "charts numbers year"]],
  Server: [
    ["Change password", "sign in security"],
    ["Signed-in devices", "sessions sign out log out"],
    ["Music apps", "subsonic password phone app"],
    ["API tokens", "keys apps access"],
  ],
  "Import and export": [
    ["Import and export", "outside services connect keys sign in"],
    ["Plex", "server sign in login connection"],
    ["Import watch state", "plex watched history plays scrobbles resume progress"],
    ["Import playlists", "plex music"],
    ["Import listening history", "listenbrainz last.fm scrobbles earlier plays"],
    ["ListenBrainz", "listening services history elsewhere scrobble earlier plays loved songs"],
    ["Last.fm", "api key listening services history elsewhere scrobble earlier plays loved songs"],
  ],
  Appearance: [
    ["Accent color", "colour theme"],
    ["Color theme", "dark light black midnight dim background surface"],
    ["Corners", "round"],
    ["Transparency", "glass blur reduce solid see-through accessibility"],
    ["Reduce motion", "animation accessibility"],
    ["Background picture", "ambient artwork"],
    ["Background blur", "backdrop picture sharp"],
    ["Background strength", "backdrop picture visible"],
    ["Compact grid", "posters size"],
    ["TV layout", "television remote couch"],
    ["Text size", "font accessibility zoom"],
  ],
  Home: [
    ["Large banner", "hero"],
    ["Banner height", "hero"],
    ["Play trailers", "video sound"],
    ["Rows of Home", "order hide"],
  ],
  Playback: [
    ["Languages by library", "audio subtitles dub"],
    ["Hide subtitles for audio in the same language", "captions"],
    ["Preferred subtitle type", "captions forced sdh"],
    ["Subtitle size", "captions"],
    ["Subtitle style", "captions"],
    ["Play the next episode", "autoplay"],
    ["Skip intros and recaps", "credits"],
    ["Skip previews of the next episode"],
    ["Preferred edition", "director's cut"],
    ["Crossfade", "gapless music"],
    ["Equalizer", "eq sound bass treble"],
    ["Volume leveling", "even loudness normalization replaygain target level"],
    ["Headphones", "autoeq correction model sound"],
    ["Crossfeed", "headphone sound"],
    ...(inBrowser ? [] : [["Bass boost", "sound"] as Entry]),
    ["Play radio streams", "stations"],
  ],
  Reading: [
    ["Page color", "colour dark sepia books"],
    ["Book layout", "scroll pages"],
    ["Typeface", "font"],
    ["Line spacing"],
    ["Page fit", "comics"],
  ],
  Keyboard: [["Keyboard shortcuts", "keys hotkeys"]],
  "This device": [
    ["Automatic video quality", "bitrate resolution"],
    ["Music quality", "bitrate lossless"],
    ["New song", "notifications"],
    ["Show in Discord", "rich presence status private mode share"],
    ["Space for music", "cache offline storage"],
    ["Songs to load ahead", "cache offline preload buffer"],
    ["Updates", "new version upgrade automatically check release"],
    ["Reset settings", "defaults"],
  ],
  About: [["About Heya", "tmdb credits licenses"]],
  Dashboard: [["Playing now", "streams who stop message sessions"], ["Background work", "jobs"]],
  Activity: [
    ["Pause or resume work", "jobs queues stop"],
    ["Jobs at once", "workers parallel"],
    ["Schedules", "cron times nightly tasks"],
    ["Failed jobs", "errors retry"],
  ],
  Libraries: [
    ["Add library", "new folder smb nas share"],
    ["Library folders", "path smb nas share"],
    ["Watch folders", "automatic changes"],
    ["Scheduled scans"],
    ["Use NFO files and local pictures", "metadata"],
    ["Create collections automatically"],
    ["Find intros by comparing episodes", "markers skip credits"],
    ["Remove library", "delete"],
  ],
  Metadata: [
    ["Metadata lookups", "match wrong title"],
    ["All matches", "wrong title fix"],
    ["Unmatched files", "unrecognized place by hand identify"],
    ["Age ratings", "country fsk pg parental"],
    ["Subtitle account", "opensubtitles"],
  ],
  "Music analysis": [["Music analysis models", "sonic mixes similar songs"]],
  Accounts: [
    ["Create account", "user new"],
    ["Library access", "user permissions rights"],
    ["Age limit", "user children kids rating parental"],
    ["Streaming limits", "user quality bitrate devices"],
    ["Administrator", "user role rights"],
    ["Signed-in devices", "sessions sign out revoke"],
  ],
  Conversions: [
    ["Conversions at once", "transcode streams ffmpeg"],
    ["Converted video", "cache transcode space"],
  ],
  Hardware: [["Hardware conversion", "transcode gpu graphics card encoder ffmpeg processor"]],
  Trickplay: [
    ["Trickplay", "timeline previews seek bar pictures thumbnails"],
    ["Make missing pictures", "ahead of time"],
  ],
  "Skip intro/credits": [
    ["Skip intro/credits", "markers buttons recap"],
    ["Look up intros and credits online", "markers skip buttons introdb aniskip"],
  ],
  Storage: [["Free space", "disk full"], ["Library sizes"], ["Server data", "database cache"]],
  System: [["Server version", "update"], ["Processes", "cpu ram"], ["Restart server", "reboot"]],
  Database: [
    ["Database queries", "sql slow postgres"],
    ["Database upkeep", "tidy vacuum postgres"],
    ["Database indexes", "rebuild postgres"],
  ],
  "Support report": [["Support file", "copy help report"]],
  Network: [
    ["Let devices find this server", "home network discovery bonjour"],
    ["Let Jellyfin apps use this server", "other apps compatible"],
    ["Let Subsonic apps use this server", "other music apps compatible"],
  ],
  Traffic: [
    ["Slow answers", "speed latency"],
    ["Server errors"],
    ["Requests by address", "ip failed sign-ins security"],
  ],
  Logs: [["Server logs", "messages errors warnings"]],
  Diagnostics: [
    ["Health", "status problems"],
    ["Processor and memory", "cpu ram load history chart graph"],
    ["Jobs per hour", "history chart finished failed"],
    ["Slowest requests", "speed"],
  ],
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
      const own: Entry[] = [[page.name]];
      const rest = (pages[area] ?? []).filter(([name]) => name !== page.name);
      const also = pages[area]?.find(([name]) => name === page.name)?.[1];
      if (also) own[0][1] = also;
      return [...own, ...rest].flatMap(([name, other]) => {
        const text = (name + " " + page.name + " " + (other ?? "")).toLowerCase();
        if (!words.every((word) => text.includes(word))) return [];
        const title = name.toLowerCase();
        return [{
          rank: title.startsWith(words[0])
            ? 0
            : words.every((word) => title.includes(word))
            ? 1
            : 2,
          link: {
            name,
            key: area,
            id: "find-" + area + "-" + name,
            icon: page.icon,
            note: name === page.name ? group.heading : page.name,
            again: true,
          },
        }];
      });
    })
  );
  return found.sort((a, b) => a.rank - b.rank).slice(0, 12).map((f) => f.link);
}

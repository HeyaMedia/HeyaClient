// Where the listener was when Heya closed: the page, the player bar and its panel, and the
// side menu. The next start opens there. The device keeps it for the account that is signed in.
// It holds IDs, never names or records. The queue itself is the server's (store.ts).
import { batch, cleanup, computed, effect, signal, Storage, untracked } from "nsh";
import { hydrate } from "../api/catalog";
import { restored, server, sessionVersion, signedIn, username } from "../api/client";
import { onLibraryQuerySaved } from "../api/librarySettings";
import { openRecent, type RecentHit } from "../pages/search/recent";
import { musicPanelShown, showMusicPanelHere } from "../player/Player";
import {
  audioActive,
  current,
  type Entry,
  entry,
  nav,
  openSeason,
  openTitle,
  parked,
  playing,
  type Screen,
  type Tab,
  tabs,
} from "../store";
import { sidebarHidden } from "../theme";

const key = "heya.place";
/** Changes in quick succession become one write. */
const settle = 1000;
/** Some choices of a page change without a signal, such as the words of a search. */
const look = 5000;

/** A section's page with what was chosen on it. */
type SavedSection =
  & { name: Screen }
  & Pick<
    Entry,
    "tab" | "area" | "query" | "filter" | "sort" | "browse" | "library" | "look" | "views"
  >;
/** A title, album, person or another record, over the section it was opened from. */
interface SavedRecord {
  kind: RecentHit["kind"] | "season";
  id: string;
  /** The series of a season, for a season that is gone. */
  series?: string;
}
interface Place {
  version: 1;
  account: string;
  section: SavedSection;
  record?: SavedRecord;
  /** Whether the player bar showed outside Music too. */
  player: boolean;
  /** Whether the queue or the lyrics were open beside the page. */
  panel: boolean;
  menuHidden: boolean;
}

const screens: readonly string[] = [...tabs, "Search", "Settings", "Profile", "My list"];
const account = () => JSON.stringify([server(), username()]);

/** The page can open: the place of the last time is known, or there is none. */
export const placeKnown = signal(false);
/** Music played when Heya closed, so the waiting queue shows on every page. */
export const playerKept = signal(false);

export function savedSection(page: Entry): SavedSection | undefined {
  if (page.route.page !== "section") return;
  // The large player belongs to a song that plays, so the page below it opens instead.
  const { "now-playing": _, ...views }: Record<string, string> = page.views ?? {};
  const { tab, area, query, filter, sort, browse, library, look } = page;
  const { name } = page.route;
  return { name, tab, area, query, filter, sort, browse, library, look, views };
}
export function savedRecord({ route }: Entry): SavedRecord | undefined {
  switch (route.page) {
    case "detail":
      // A podcast is a listening source and has no record to read.
      return route.title.kind === "podcast" ? undefined : { kind: "title", id: route.title.id };
    case "album":
      return { kind: "album", id: route.album.id };
    case "reader":
      return { kind: "title", id: route.book.id };
    case "person":
      return { kind: "person", id: route.person };
    case "season": {
      const id = route.series.seasons[route.season]?.id;
      return id ? { kind: "season", id, series: route.series.id } : undefined;
    }
    case "episode":
      return { kind: "episode", id: route.episode.id };
    case "audiobook":
      return { kind: "audiobook", id: route.book.id };
  }
}

function read(raw: string | null): Place | undefined {
  try {
    const place = JSON.parse(raw ?? "null") as Place | null;
    const section = place?.section;
    return place?.version === 1 && section && screens.includes(section.name) &&
        (tabs as readonly string[]).includes(section.tab)
      ? place
      : undefined;
  } catch {
    return;
  }
}

/** Opens the record over its section, unless the listener went somewhere else meanwhile. */
async function openRecord({ kind, id, series }: SavedRecord) {
  const page = untracked(current);
  const version = untracked(sessionVersion);
  const still = () => page === untracked(current) && version === untracked(sessionVersion);
  if (kind !== "season") return void await openRecent({ kind, id }, still);
  const model = await hydrate(series ? [id, series] : [id]);
  if (!still()) return;
  const found = model.tv.find((s) => s.seasons.some((season) => season.id === id));
  if (found) return openSeason(found, found.seasons.findIndex((season) => season.id === id));
  const whole = model.tv.find((s) => s.id === series);
  if (whole) openTitle(whole);
}

function open(place: Place | undefined) {
  if (!place) return showMusicPanelHere();
  const { name, tab, ...page } = place.section;
  const next = entry({ page: "section", name }, tab as Tab);
  batch(() => {
    nav.reset({ ...next, ...page });
    playerKept.set(place.player === true);
    sidebarHidden.set(place.menuHidden === true);
    if (place.panel) showMusicPanelHere();
  });
  const { record, panel } = place;
  if (!record) return;
  void openRecord(record)
    .then(() => {
      // The panel belongs to the page it is open on.
      if (panel && savedRecord(untracked(current))?.id === record.id) showMusicPanelHere();
    })
    // Without an answer the section stays.
    .catch(() => {});
}

/** Opens the place of the last time, and keeps it up to date. Call it once, in the shell. */
export function keepPlace() {
  const saved = Storage.getItem(key).catch(() => null);
  let written = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    if (!restored() || untracked(placeKnown)) return;
    void saved.then((raw) => {
      if (untracked(placeKnown)) return;
      const place = read(raw);
      const mine = untracked(signedIn) && place?.account === untracked(account);
      // A page that ends the app must not open again and again. It is written anew below.
      if (raw) void Storage.removeItem(key).catch(() => {});
      open(mine ? place : undefined);
      placeKnown.set(true);
    });
  });

  // Music that starts keeps the bar for the next time, until someone stops it.
  let filled = false;
  effect(() => {
    if (audioActive()) {
      filled = true;
      if (!parked() && playing()?.serverAudio) playerKept.set(true);
    } else if (filled && !playing()) {
      filled = false;
      playerKept.set(false);
    }
  });

  let section = savedSection(untracked(current));
  const now = (): Place | undefined => {
    const page = current();
    section = savedSection(page) ?? section;
    if (!placeKnown() || !signedIn() || !section) return;
    return {
      version: 1,
      account: account(),
      section,
      record: savedRecord(page),
      player: playerKept(),
      panel: musicPanelShown(),
      menuHidden: sidebarHidden(),
    };
  };
  function write() {
    if (!untracked(placeKnown)) return;
    const place = untracked(now);
    const text = place ? JSON.stringify(place) : "";
    if (text === written) return;
    written = text;
    void (text ? Storage.setItem(key, text) : Storage.removeItem(key)).catch(() => {});
  }
  // The restored page takes precedence over the library's stored query.
  // Save both on an explicit edit, even if the app closes before the timer.
  onLibraryQuerySaved(write);
  const changed = computed(() => JSON.stringify(now() ?? null));
  effect(() => {
    changed();
    clearTimeout(timer);
    timer = setTimeout(write, settle);
  });
  const repeat = setInterval(write, look);
  cleanup(() => {
    clearTimeout(timer);
    clearInterval(repeat);
  });
}

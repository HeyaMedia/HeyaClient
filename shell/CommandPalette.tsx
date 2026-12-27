import {
  batch,
  computed,
  effect,
  linkedSignal,
  signal,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { Command, type CommandItem, type CommandRef, Dialog } from "nsh/base";
import { later, said, t } from "../i18n";
import * as catalog from "../api/catalog";
import { sessionVersion, signedIn } from "../api/client";
import { ArtView } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon, sectionIcons, type SymbolName } from "../components/Icon";
import { playFrom, seedRadio } from "../components/PlayFrom";
import { toggleList, toggleWatched } from "../components/Cards";
import { namedLists } from "../api/lists";
import { albumQueue, cover, songArtist } from "../library";
import type { Art, Title } from "../model";
import { openList } from "../pages/Lists";
import { artistQueue, artistSongs } from "../pages/music/play";
import { sections } from "../pages/Music";
import { shelfPlaylists } from "../pages/music/shelf";
import { settingsFor, settingsPages } from "../pages/Preferences";
import {
  hitOf,
  loadRecents,
  openRecent,
  type RecentHit,
  recents,
  remember,
} from "../pages/search/recent";
import { discord, discordOn, setDiscord } from "../player/Discord";
import { showQueue } from "../player/Player";
import { byBestHit, openSearchHit, searchHits, topHit } from "../pages/SearchResults";
import {
  advance,
  audioActive,
  back,
  canAdvance,
  canPlay,
  current,
  expanded,
  isLoved,
  isWatched,
  nextItem,
  openLibrary,
  openSection,
  paused,
  playing,
  playVideo,
  queueSourceForPage,
  saved,
  selectView,
  start,
  stop,
  tabs,
  toggleLoved,
  togglePause,
  trackId,
} from "../store";
import {
  appearanceChoices,
  center,
  curve,
  ink,
  inset,
  pane,
  radius,
  reduceMotion,
  rounding,
  row,
  surface,
  type,
} from "../theme";
import { enterPage } from "./focus";

/** A row: its art, or an icon, beside the label; people and artists in a circle. */
type Look = { art?: Art; icon?: SymbolName; round?: boolean };
type Entry = CommandItem & Look & { detail?: string; run: () => void };
type SearchHit = ReturnType<typeof searchHits>[number];
const open = linkedSignal(() => {
  sessionVersion();
  return false;
});
const recent = linkedSignal<Entry[]>(() => {
  sessionVersion();
  return [];
});

export function toggleCommandPalette() {
  if (signedIn()) open.update((value) => !value);
}

function navigate(action: () => void) {
  return () => {
    if (expanded()) stop();
    enterPage(action);
  };
}

function entry(
  group: string,
  id: string,
  label: string,
  run: () => void,
  detail?: string,
  look: Look = {},
): Entry {
  return { id, group, label, detail, run, ...look };
}

const kinds: Record<Title["kind"], string> = {
  movie: later("Movie"),
  tv: later("TV show"),
  anime: later("Anime"),
  artist: later("Artist"),
  book: later("Book"),
  podcast: later("Podcast"),
};

/** What a title is, and its year where it has one. */
const titleDetail = (subject: Title) =>
  [said(kinds[subject.kind]), "year" in subject && subject.year ? String(subject.year) : ""].filter(
    Boolean,
  ).join(" · ");

const titleLook = (subject: Title): Look => ({
  art: cover(subject),
  icon: subject.kind === "artist"
    ? "user"
    : subject.kind === "tv"
    ? "tv"
    : subject.kind === "anime"
    ? "anime"
    : "movie",
  round: subject.kind === "artist",
});

function searchEntry(hit: SearchHit, group: string): Entry {
  const run = navigate(() => openSearchHit(hit));
  const id = hit.kind + ":" + hit.id;
  switch (hit.kind) {
    case "title":
      return entry(group, id, hit.item.title, run, titleDetail(hit.item), titleLook(hit.item));
    case "album":
      return entry(
        group,
        id,
        hit.item.album.title,
        run,
        t("Album · {title}", { title: hit.item.artist.title }),
        {
          art: hit.item.album.cover,
          icon: "music",
        },
      );
    case "track":
      return entry(
        group,
        id,
        hit.item.title,
        run,
        [t("Song"), songArtist(hit.item)].filter(Boolean).join(" · "),
        { art: hit.item.image ?? hit.item.album?.cover, icon: "music" },
      );
    case "episode":
      return entry(
        group,
        id,
        hit.item.episode.title,
        run,
        t("Episode · {title}", { title: hit.item.series.title }),
        {
          art: cover(hit.item.series),
          icon: "tv",
        },
      );
    case "person":
      return entry(group, id, hit.item.name, run, t("Person"), { icon: "user", round: true });
    case "collection":
      return entry(group, id, hit.item.name, run, t("Collection"), {
        art: hit.art,
        icon: "folder",
      });
    case "audiobook":
      return entry(group, id, hit.book.title, run, t("Audiobook"), {
        art: hit.book.cover,
        icon: "headphones",
      });
  }
}

const libraryIcons: Record<string, SymbolName> = {
  movies: "movie",
  tv: "tv",
  anime: "anime",
  music: "music",
  books: "book",
  audiobooks: "headphones",
  podcasts: "podcast",
};
function commands(): Entry[] {
  const actions: Entry[] = [];
  const item = playing();
  if (item) {
    actions.push({
      ...entry(
        t("Actions"),
        "play-pause",
        paused() ? t("Play") : t("Pause"),
        togglePause,
        undefined,
        {
          icon: paused() ? "play" : "pause",
        },
      ),
      keywords: [t("play pause playback resume")],
    });
    const video = item.serverVideo;
    if (video && video.source().up_next.action !== "none") {
      actions.push(
        entry(t("Actions"), "next", t("Next"), () => void video.next(false), undefined, {
          icon: "next",
        }),
      );
    } else if (canAdvance(1)) {
      actions.push(
        entry(t("Actions"), "next", t("Next"), () => advance(1), undefined, { icon: "next" }),
      );
    }
    if (canAdvance(-1)) {
      actions.push(
        entry(t("Actions"), "previous", t("Previous"), () => advance(-1), undefined, {
          icon: "prev",
        }),
      );
    }
    if (audioActive() && (item.album || item.serverAudio?.kind === "track")) {
      actions.push(entry(
        t("Actions"),
        "visualizer",
        t("Toggle visualizer"),
        () => {
          if (current().views?.["now-playing"] === "visualizer") back();
          else selectView("now-playing", "visualizer", "next", "close-visualizer");
        },
        undefined,
        { icon: "activity" },
      ));
    }
  }
  actions.push({
    ...entry(
      t("Actions"),
      "theme",
      t("Switch theme"),
      () => {
        const surfaces = appearanceChoices.surface;
        surface.set(surfaces[(surfaces.indexOf(surface()) + 1) % surfaces.length]);
      },
      undefined,
      { icon: "moon" },
    ),
    keywords: [t("appearance light dark color")],
  });
  if (discordOn()) {
    const hidden = discord().hidden;
    actions.push({
      ...entry(
        t("Actions"),
        "discord-private",
        hidden ? t("Show in Discord again") : t("Private mode for Discord"),
        () => setDiscord({ hidden: !hidden }),
        undefined,
        { icon: "user" },
      ),
      keywords: [t("discord private hide status")],
    });
  }
  for (const tab of ["Movies", "TV"] as const) {
    actions.push(
      entry(
        t("Actions"),
        "roulette:" + tab,
        t("Roulette · {tab}", { tab: said(tab) }),
        navigate(() => openSection(tab, "Roulette")),
        undefined,
        { icon: "shuffle" },
      ),
    );
  }
  const libraries = catalog.shared().map((library) =>
    entry(
      t("Libraries"),
      "library:" + library.id,
      library.name,
      navigate(() => openLibrary({ group: library.kind, library_id: library.id })),
      undefined,
      { icon: libraryIcons[library.kind] ?? "grid" },
    )
  );
  return [
    ...here(),
    ...actions,
    ...tabs.map((tab) => ({
      ...entry(t("Pages"), "page:" + tab, said(tab), navigate(() => openSection(tab)), undefined, {
        icon: (sectionIcons as Record<string, SymbolName>)[tab] ?? "grid",
      }),
      keywords: tab === "Home" ? [t("continue watching resume")] : undefined,
    })),
    entry(
      t("Pages"),
      "page:Search",
      t("Search"),
      navigate(() => openSection("Search")),
      undefined,
      {
        icon: "search",
      },
    ),
    entry(
      t("Pages"),
      "page:My list",
      t("My list"),
      navigate(() => openSection("My list")),
      undefined,
      {
        icon: "bookmark",
      },
    ),
    entry(
      t("Pages"),
      "page:All lists",
      t("All lists"),
      navigate(() => openSection("My list", ":overview")),
      undefined,
      { icon: "queue" },
    ),
    entry(
      t("Pages"),
      "page:Collections",
      t("Movie collections"),
      navigate(() => openSection("Movies", "Collections")),
      undefined,
      { icon: "folder" },
    ),
    entry(
      t("Pages"),
      "page:Coming up",
      t("Coming up"),
      navigate(() => openSection("TV", "Coming up")),
      t("TV"),
      { icon: "calendar" },
    ),
    entry(
      t("Pages"),
      "page:Loved songs",
      t("Loved songs"),
      navigate(() => openSection("Music", "Loved songs")),
      t("Music"),
      { icon: "heart" },
    ),
    entry(
      t("Pages"),
      "page:Profile",
      t("Profile"),
      navigate(() => openSection("Profile")),
      undefined,
      {
        icon: "user",
      },
    ),
    ...libraries,
    // Profile stands among the pages.
    ...settingsPages().filter((link) => link.name !== "Profile").map(({ name, label, icon }) => ({
      ...entry(
        t("Settings"),
        "settings:" + name,
        label ?? name,
        navigate(() => openSection("Settings", name)),
        undefined,
        { icon: icon ?? "settings" },
      ),
      keywords: [t("settings") + " " + name],
    })),
  ];
}

/** What the song in the bar and the page on the screen can do. */
function here(): Entry[] {
  const rows: Entry[] = [];
  const add = (id: string, label: string, icon: SymbolName, run: () => void, about = "") =>
    rows.push(entry(t("Here"), "here:" + id, label, run, about, { icon }));
  const song = playing();
  if (song && (song.serverAudio?.kind === "track" || song.album)) {
    const id = trackId(song);
    const on = isLoved(id);
    add("love", on ? t("Remove from Loved songs") : t("Love this song"), "heart", () => {
      toggleLoved(id);
    }, song.title);
    if (song.serverAudio) {
      add("song-radio", t("Radio from this song"), "radio", () => seedRadio(id), song.title);
    }
    add("queue", t("Show the queue"), "queue", showQueue);
  }
  const route = current().route;
  if (route.page === "album") {
    const { artist, album } = route;
    const source = queueSourceForPage(album.title);
    add(
      "play",
      t("Play this album"),
      "play",
      () =>
        album.server
          ? void playFrom(() => artistSongs(album.id), source)
          : start(albumQueue(artist, album), 0, true, { source }),
      album.title,
    );
    if (album.server) {
      add(
        "radio",
        t("Radio from this album"),
        "radio",
        () => seedRadio(album.id, queueSourceForPage(t("{title} radio", { title: album.title }))),
        album.title,
      );
    }
  }
  if (route.page !== "detail") return rows;
  const title = route.title;
  if (title.kind === "artist" && title.server) {
    const source = queueSourceForPage(title.title);
    add("play", t("Play this artist"), "play", () => {
      void playFrom(() => artistQueue(title.id), source);
    }, title.title);
    add(
      "radio",
      t("Radio from this artist"),
      "radio",
      () => seedRadio(title.id, queueSourceForPage(t("{title} radio", { title: title.title }))),
      title.title,
    );
  }
  if (title.kind === "movie" || title.kind === "tv" || title.kind === "anime") {
    const next = nextItem(title);
    if (canPlay(title, next)) {
      add("play", t("Play"), "play", () => playVideo(title, next), title.title);
    }
    add(
      "watched",
      isWatched(title) ? t("Mark as unwatched") : t("Mark as watched"),
      "check",
      () => toggleWatched(title),
      title.title,
    );
    if (title.server) {
      add(
        "save",
        saved().includes(title.id) ? t("Remove from My list") : t("Add to My list"),
        "bookmark",
        () => toggleList(title.id),
        title.title,
      );
    }
  }
  return rows;
}

/** Playlists, lists and single settings. There can be many, so they wait for a word. */
function named(query: string): Entry[] {
  const q = query.toLowerCase();
  // The sidebar's links. The other lists of the palette hold the rest.
  const areas = sections().filter((group) => group.heading !== "Playlists")
    .flatMap((group) => group.links)
    .filter(({ name }) => !["Home", "Loved songs", "Create playlist"].includes(name));
  return [
    ...areas.map(({ name: area, label }) =>
      entry(
        t("Pages"),
        "music:" + area,
        label ?? area,
        navigate(() => openSection("Music", area)),
        t("Music"),
        {
          icon: "music",
        },
      )
    ),
    ...shelfPlaylists().map((p) =>
      entry(
        t("Playlists"),
        "playlist:" + p.area,
        p.name,
        navigate(() => openSection("Music", p.area)),
        t("Playlist"),
        { art: p.picture ?? p.cover, icon: "queue" },
      )
    ),
    ...namedLists().map((list) =>
      entry(
        t("Lists"),
        "list:" + list.id,
        list.name,
        navigate(() => openList(list.id)),
        t("List"),
        {
          icon: "bookmark",
        },
      )
    ),
  ].filter((item) => matches(item, q)).concat(
    settingsFor(query).map((link) =>
      entry(
        t("Settings"),
        "setting:" + link.id,
        link.label ?? link.name,
        navigate(() => openSection("Settings", link.key)),
        link.note,
        { icon: link.icon ?? "settings" },
      )
    ),
  );
}

/** The same search on the page for it, with every result. */
const everything = (query: string) =>
  entry(
    t("Search"),
    "search:page",
    t("Search everything for “{query}”", { query }),
    navigate(() => {
      // A page of its own, also when another search is open.
      batch(() => {
        openSection("Search", "from:" + untracked(current).key);
        current().query = query;
      });
    }),
    undefined,
    { icon: "search" },
  );

function matches(item: Entry, query: string) {
  const text = [item.label, item.detail, item.group, ...(item.keywords ?? [])].join(" ")
    .toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

const recentEntry = (hit: RecentHit) =>
  entry(t("Recent"), "found:" + hit.id, hit.title, navigate(() => void openRecent(hit)), hit.note, {
    art: hit.image,
    icon: hit.round ? "user" : "movie",
    round: hit.round,
  });

function PaletteDialog() {
  untracked(loadRecents);
  const query = signal("");
  const term = computed(() => query().trim());
  const response = signal<{ query: string; items: Entry[]; top?: Entry; failed?: boolean }>();
  const result = () => response()?.query === term() ? response() : undefined;
  const loading = computed(() => signedIn() && !!term() && !result());
  const local = computed(commands);
  const close = () => open.set(false);
  const cancel = () => query() ? query.set("") : close();
  let list: CommandRef | undefined;
  let highlighted: string | null = null;
  /** The results come in above the rows that were there first, so Enter takes the best of them.
   * A row that somebody moved to stays. */
  function answer(value: NonNullable<ReturnType<typeof response>>) {
    const untouched = highlighted === (untracked(items)[0]?.id ?? null);
    response.set(value);
    if (!untouched) return;
    // The list scrolls to a row only once the row is laid out.
    setTimeout(() => {
      const first = untracked(items)[0];
      if (first && untracked(response) === value) list?.highlight(first.id);
    }, 32);
  }
  onEscape(cancel);
  effect(() => {
    const q = term();
    if (!q || !signedIn()) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const page = await catalog.browse({ view: "search", group: "all", q, limit: 6 });
        if (!active) return;
        const items = byBestHit(page.page?.search?.sections ?? []).flatMap((section) =>
          searchHits(page, section).map((hit) => searchEntry(hit, section.title))
        );
        const best = topHit(page);
        answer({ query: q, items, top: best && searchEntry(best, t("Top result")) });
      } catch {
        if (active) answer({ query: q, items: [], failed: true });
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const hits = computed(() => result()?.items ?? []);
  const items = computed(() => {
    const q = term();
    const all = local();
    const available = new Map(all.map((item) => [item.id, item]));
    const best = result()?.top;
    const rows = q
      ? [
        ...best ? [best] : [],
        ...all.filter((item) => matches(item, q)),
        ...named(q),
        ...hits(),
        everything(q),
      ]
      : [
        ...recent().flatMap((item) => {
          const fresh = available.get(item.id);
          return fresh
            ? [{ ...fresh, group: t("Recent") }]
            : item.group === t("Actions") || item.group === t("Libraries")
            ? []
            : [{ ...item, group: t("Recent") }];
        }),
        ...recents().flatMap(({ hit }) => hit ? [recentEntry(hit)] : []).slice(0, 5),
        ...all,
      ];
    const seen = new Set<string>();
    return rows.filter(({ id }) => {
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  });
  const byId = computed(() => new Map(items().map((item) => [item.id, item])));
  return (
    <Dialog
      open
      testID="command-palette-dialog"
      accessibilityLabel={t("Command palette")}
      animation={reduceMotion() ? "none" : "fade"}
      closeOnBackdropPress
      onOpenChange={(event) => {
        if (!event.open) close();
      }}
      backdropStyle={{ backgroundColor: ink.darkGlass }}
      style={[center, { flex: 1, paddingHorizontal: inset() }]}
    >
      <Command
        ref={(command) => {
          list = command;
        }}
        testID="command-palette"
        accessibilityLabel={t("Command results")}
        searchAccessibilityLabel={t("Search Heya")}
        placeholder={t("Search Heya or run a command")}
        autoFocus
        filterable={false}
        query={query()}
        items={items()}
        loading={loading()}
        onQueryChange={(event) => query.set(event.query)}
        onHighlightChange={(event) => {
          highlighted = event.highlighted;
        }}
        onCancel={close}
        onSelect={({ id }) => {
          const item = untracked(byId).get(id);
          if (!item) return;
          const remembered = untracked(local).find((candidate) => candidate.id === id) ??
            untracked(recent).find((candidate) => candidate.id === id) ?? item;
          const words = untracked(term);
          // What the words led to goes to the same memory as on the search page.
          if (untracked(hits).some((hit) => hit.id === id) || result()?.top?.id === id) {
            queueMicrotask(() => {
              item.run();
              const found = hitOf(untracked(current).route);
              if (found) remember(words, found);
            });
            return close();
          }
          if (/^(here|found|search):/.test(id) === false) {
            recent.update((rows) =>
              [remembered, ...rows.filter((row) => row.id !== id)].slice(0, 6)
            );
          }
          close();
          queueMicrotask(item.run);
        }}
        style={{
          width: "100%",
          maxWidth: 620,
          ...pane("panel"),
          ...rounding.card,
          borderWidth: 1,
          borderColor: ink.rule,
          overflow: "hidden",
        }}
        searchBarStyle={[row, {
          minHeight: 58,
          paddingHorizontal: 16,
          gap: 12,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
        searchStyle={{ ...type.body, flex: 1, color: ink.text, placeholderColor: ink.secondary }}
        searchPrefix={<Icon name="search" size={19} color={ink.accent} />}
        searchSuffix={loading() ? <Text style={type.meta}>{t("Searching…")}</Text> : undefined}
        listStyle={{
          maxHeight: Math.min(408, windowSize().height * 0.62),
          paddingHorizontal: 8,
          paddingVertical: 6,
        }}
        groupStyle={{ ...type.meta, paddingHorizontal: 11, paddingVertical: 7 }}
        separatorStyle={{ height: 1, backgroundColor: ink.rule }}
        itemClass="focus:bg-white/15 hover:bg-white/5"
        itemStyle={{
          minHeight: 42,
          ...rounding.button,
          paddingHorizontal: 10,
          color: ink.text,
        }}
        renderItem={(item) => {
          const look = byId().get(item.id);
          const corner = look?.round ? radius.round : 6;
          return (
            <View style={[row, { flex: 1, gap: 12 }]}>
              <View
                style={[center, {
                  width: 30,
                  height: 30,
                  borderRadius: corner,
                  borderCurve: curve(),
                  overflow: "hidden",
                  backgroundColor: ink.glass,
                }]}
              >
                {look?.art
                  ? <ArtView src={look.art} radius={corner} fallbackIcon={look.icon} />
                  : <Icon name={look?.icon ?? "search"} size={15} color={ink.secondary} />}
              </View>
              <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>{item.label}</Text>
              <Text style={[type.meta, { maxWidth: "42%", numberOfLines: 1 }]}>{look?.detail}</Text>
            </View>
          );
        }}
        empty={<Text style={[type.meta, { padding: 18 }]}>{t("No matches")}</Text>}
        footer={
          <View
            style={[row, {
              justifyContent: "space-between",
              gap: 12,
              minHeight: 38,
              paddingHorizontal: 16,
              borderTopWidth: 1,
              borderColor: ink.rule,
            }]}
          >
            <Text style={type.meta}>
              {result()?.failed ? t("Server search unavailable") : t("↑ ↓  Move")}
            </Text>
            <Text style={type.meta}>{t("Enter to select · Esc to close")}</Text>
          </View>
        }
      />
    </Dialog>
  );
}

export function CommandPalette() {
  return <>{open() ? <PaletteDialog /> : null}</>;
}

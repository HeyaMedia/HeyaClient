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
import * as catalog from "../api/catalog";
import { fixtures, sessionVersion, signedIn } from "../api/client";
import { ArtView } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon, type SymbolName } from "../components/Icon";
import { playFrom, seedRadio } from "../components/PlayFrom";
import { toggleList, toggleWatched } from "../components/Cards";
import { namedLists } from "../api/lists";
import { albumQueue, cover } from "../library";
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
  openAlbum,
  openAudiobook,
  openLibrary,
  openPerson,
  openSection,
  openTitle,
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
  ink,
  inset,
  pane,
  radius,
  reduceMotion,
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
  if (fixtures() || signedIn()) open.update((value) => !value);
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
  movie: "Movie",
  tv: "TV show",
  anime: "Anime",
  artist: "Artist",
  book: "Book",
  podcast: "Podcast",
};

/** What a title is, and its year where it has one. */
const titleDetail = (t: Title) =>
  [kinds[t.kind], "year" in t && t.year ? String(t.year) : ""].filter(Boolean).join(" · ");

const titleLook = (t: Title): Look => ({
  art: cover(t),
  icon: t.kind === "artist"
    ? "user"
    : t.kind === "tv"
    ? "tv"
    : t.kind === "anime"
    ? "anime"
    : "movie",
  round: t.kind === "artist",
});

function searchEntry(hit: SearchHit, group: string): Entry {
  const run = navigate(() => openSearchHit(hit));
  const id = hit.kind + ":" + hit.id;
  switch (hit.kind) {
    case "title":
      return entry(group, id, hit.item.title, run, titleDetail(hit.item), titleLook(hit.item));
    case "album":
      return entry(group, id, hit.item.album.title, run, "Album · " + hit.item.artist.title, {
        art: hit.item.album.cover,
        icon: "music",
      });
    case "track":
      return entry(
        group,
        id,
        hit.item.title,
        run,
        ["Song", hit.item.artist?.title].filter(Boolean).join(" · "),
        { art: hit.item.image ?? hit.item.album?.cover, icon: "music" },
      );
    case "episode":
      return entry(group, id, hit.item.episode.title, run, "Episode · " + hit.item.series.title, {
        art: cover(hit.item.series),
        icon: "tv",
      });
    case "person":
      return entry(group, id, hit.item.name, run, "Person", { icon: "user", round: true });
    case "collection":
      return entry(group, id, hit.item.name, run, "Collection", { art: hit.art, icon: "folder" });
    case "audiobook":
      return entry(group, id, hit.book.title, run, "Audiobook", {
        art: hit.book.cover,
        icon: "headphones",
      });
  }
}

const sampleDomains = ["Movies", "TV", "Books"] as const;
const pageIcons: Record<string, SymbolName> = {
  Home: "home",
  Movies: "movie",
  TV: "tv",
  Music: "music",
  Books: "book",
  Podcasts: "podcast",
  Radio: "radio",
};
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
      ...entry("Actions", "play-pause", paused() ? "Play" : "Pause", togglePause, undefined, {
        icon: paused() ? "play" : "pause",
      }),
      keywords: ["play pause playback resume"],
    });
    const video = item.serverVideo;
    if (video && video.source().up_next.action !== "none") {
      actions.push(
        entry("Actions", "next", "Next", () => void video.next(false), undefined, { icon: "next" }),
      );
    } else if (canAdvance(1)) {
      actions.push(entry("Actions", "next", "Next", () => advance(1), undefined, { icon: "next" }));
    }
    if (canAdvance(-1)) {
      actions.push(
        entry("Actions", "previous", "Previous", () => advance(-1), undefined, { icon: "prev" }),
      );
    }
    if (audioActive() && (item.album || item.serverAudio?.kind === "track")) {
      actions.push(entry(
        "Actions",
        "visualizer",
        "Toggle visualizer",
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
      "Actions",
      "theme",
      "Switch theme",
      () => {
        const surfaces = appearanceChoices.surface;
        surface.set(surfaces[(surfaces.indexOf(surface()) + 1) % surfaces.length]);
      },
      undefined,
      { icon: "moon" },
    ),
    keywords: ["appearance light dark color"],
  });
  if (discordOn()) {
    const hidden = discord().hidden;
    actions.push({
      ...entry(
        "Actions",
        "discord-private",
        hidden ? "Show in Discord again" : "Private mode for Discord",
        () => setDiscord({ hidden: !hidden }),
        undefined,
        { icon: "user" },
      ),
      keywords: ["discord private hide status"],
    });
  }
  for (const tab of ["Movies", "TV"] as const) {
    actions.push(
      entry(
        "Actions",
        "roulette:" + tab,
        "Roulette · " + tab,
        navigate(() => openSection(tab, "Roulette")),
        undefined,
        { icon: "shuffle" },
      ),
    );
  }
  const libraries = fixtures()
    ? sampleDomains.flatMap((tab) =>
      Object.keys(catalog.libraries()[tab].libraries).map((name) =>
        entry(
          "Libraries",
          "library:" + tab + ":" + name,
          name,
          navigate(() => openSection(tab, name)),
          tab,
          { icon: pageIcons[tab] ?? "grid" },
        )
      )
    )
    : catalog.shared().map((library) =>
      entry(
        "Libraries",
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
      ...entry("Pages", "page:" + tab, tab, navigate(() => openSection(tab)), undefined, {
        icon: pageIcons[tab] ?? "grid",
      }),
      keywords: tab === "Home" ? ["continue watching resume"] : undefined,
    })),
    entry("Pages", "page:Search", "Search", navigate(() => openSection("Search")), undefined, {
      icon: "search",
    }),
    entry("Pages", "page:My list", "My list", navigate(() => openSection("My list")), undefined, {
      icon: "bookmark",
    }),
    entry(
      "Pages",
      "page:All lists",
      "All lists",
      navigate(() => openSection("My list", ":overview")),
      undefined,
      { icon: "queue" },
    ),
    entry(
      "Pages",
      "page:Collections",
      "Movie collections",
      navigate(() => openSection("Movies", "Collections")),
      undefined,
      { icon: "folder" },
    ),
    entry(
      "Pages",
      "page:Coming up",
      "Coming up",
      navigate(() => openSection("TV", "Coming up")),
      "TV",
      { icon: "calendar" },
    ),
    entry(
      "Pages",
      "page:Loved songs",
      "Loved songs",
      navigate(() => openSection("Music", "Loved songs")),
      "Music",
      { icon: "heart" },
    ),
    entry("Pages", "page:Profile", "Profile", navigate(() => openSection("Profile")), undefined, {
      icon: "user",
    }),
    ...libraries,
    // Profile stands among the pages.
    ...settingsPages().filter((link) => link.name !== "Profile").map(({ name, icon }) => ({
      ...entry(
        "Settings",
        "settings:" + name,
        name,
        navigate(() => openSection("Settings", name)),
        undefined,
        { icon: icon ?? "settings" },
      ),
      keywords: ["settings " + name],
    })),
  ];
}

/** What the song in the bar and the page on the screen can do. */
function here(): Entry[] {
  const rows: Entry[] = [];
  const add = (id: string, label: string, icon: SymbolName, run: () => void, about = "") =>
    rows.push(entry("Here", "here:" + id, label, run, about, { icon }));
  const song = playing();
  if (song && (song.serverAudio?.kind === "track" || song.album)) {
    const id = trackId(song);
    const on = isLoved(id);
    add("love", on ? "Remove from Loved songs" : "Love this song", "heart", () => {
      toggleLoved(id);
    }, song.title);
    if (song.serverAudio) {
      add("song-radio", "Radio from this song", "radio", () => seedRadio(id), song.title);
    }
    add("queue", "Show the queue", "queue", showQueue);
  }
  const route = current().route;
  if (route.page === "album") {
    const { artist, album } = route;
    const source = queueSourceForPage(album.title);
    add(
      "play",
      "Play this album",
      "play",
      () =>
        album.server
          ? void playFrom("palette", () => artistSongs(album.id), source)
          : start(albumQueue(artist, album), 0, true, { source }),
      album.title,
    );
    if (album.server) {
      add("radio", "Radio from this album", "radio", () => seedRadio(album.id), album.title);
    }
  }
  if (route.page !== "detail") return rows;
  const title = route.title;
  if (title.kind === "artist" && title.server) {
    const source = queueSourceForPage(title.title);
    add("play", "Play this artist", "play", () => {
      void playFrom("palette", () => artistQueue(title.id), source);
    }, title.title);
    add("radio", "Radio from this artist", "radio", () => seedRadio(title.id), title.title);
  }
  if (title.kind === "movie" || title.kind === "tv" || title.kind === "anime") {
    const next = nextItem(title);
    if (canPlay(title, next)) {
      add("play", "Play", "play", () => playVideo(title, next), title.title);
    }
    add(
      "watched",
      isWatched(title) ? "Mark as unwatched" : "Mark as watched",
      "check",
      () => toggleWatched(title),
      title.title,
    );
    if (fixtures() || title.server) {
      add(
        "save",
        saved().includes(title.id) ? "Remove from My list" : "Add to My list",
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
    .flatMap((group) => group.links.map((link) => link.name))
    .filter((name) => !["Home", "Search", "Loved songs", "Create playlist"].includes(name));
  return [
    ...areas.map((area) =>
      entry("Pages", "music:" + area, area, navigate(() => openSection("Music", area)), "Music", {
        icon: "music",
      })
    ),
    ...shelfPlaylists().map((p) =>
      entry(
        "Playlists",
        "playlist:" + p.area,
        p.name,
        navigate(() => openSection("Music", p.area)),
        "Playlist",
        { art: p.picture ?? p.cover, icon: "queue" },
      )
    ),
    ...namedLists().map((list) =>
      entry("Lists", "list:" + list.id, list.name, navigate(() => openList(list.id)), "List", {
        icon: "bookmark",
      })
    ),
  ].filter((item) => matches(item, q)).concat(
    settingsFor(query).map((link) =>
      entry(
        "Settings",
        "setting:" + link.id,
        link.name,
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
    "Search",
    "search:page",
    "Search everything for “" + query + "”",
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

function samples(query: string): Entry[] {
  return [
    ...catalog.find(query).slice(0, 6).map((title) =>
      entry(
        title.kind === "artist" ? "Artists" : "Titles",
        "title:" + title.id,
        title.title,
        navigate(() => openTitle(title)),
        titleDetail(title),
        titleLook(title),
      )
    ),
    ...catalog.findPeople(query).slice(0, 5).map((person) =>
      entry(
        "People",
        "person:" + person.id,
        person.name,
        navigate(() => openPerson(person.id)),
        "Person",
        { icon: "user", round: true },
      )
    ),
    ...catalog.albums().map(({ artist, album }) =>
      entry(
        "Albums",
        "album:" + album.id,
        album.title,
        navigate(() => openAlbum(artist, album)),
        "Album · " + artist.title,
        { art: album.cover, icon: "music" },
      )
    ).filter((item) => matches(item, query)).slice(0, 5),
    ...catalog.songs().flatMap((song) => {
      const { artist, album } = song;
      return artist && album
        ? [
          entry(
            "Tracks",
            "track:" + song.id,
            song.title,
            navigate(() => openAlbum(artist, album)),
            "Song · " + artist.title,
            { art: song.image ?? album.cover, icon: "music" },
          ),
        ]
        : [];
    }).filter((item) => matches(item, query)).slice(0, 5),
    ...catalog.audiobooks().map((book) =>
      entry(
        "Audiobooks",
        "audiobook:" + book.id,
        book.title,
        navigate(() => openAudiobook(book)),
        "Audiobook",
        { art: book.cover, icon: "headphones" },
      )
    )
      .filter((item) => matches(item, query)).slice(0, 5),
  ];
}

const recentEntry = (hit: RecentHit) =>
  entry("Recent", "found:" + hit.id, hit.title, navigate(() => void openRecent(hit)), hit.note, {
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
        answer({ query: q, items, top: best && searchEntry(best, "Top result") });
      } catch {
        if (active) answer({ query: q, items: [], failed: true });
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const hits = computed(() => fixtures() && term() ? samples(term()) : result()?.items ?? []);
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
            ? [{ ...fresh, group: "Recent" }]
            : item.group === "Actions" || item.group === "Libraries"
            ? []
            : [{ ...item, group: "Recent" }];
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
      accessibilityLabel="Command palette"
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
        accessibilityLabel="Command results"
        searchAccessibilityLabel="Search Heya"
        placeholder="Search Heya or run a command"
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
          borderRadius: radius.card,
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
        searchSuffix={loading() ? <Text style={type.meta}>Searching…</Text> : undefined}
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
          borderRadius: radius.button,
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
        empty={<Text style={[type.meta, { padding: 18 }]}>No matches</Text>}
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
              {result()?.failed ? "Server search unavailable" : "↑ ↓  Move"}
            </Text>
            <Text style={type.meta}>Enter to select · Esc to close</Text>
          </View>
        }
      />
    </Dialog>
  );
}

export function CommandPalette() {
  return <>{open() ? <PaletteDialog /> : null}</>;
}

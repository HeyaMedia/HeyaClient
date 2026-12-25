import { rowsInTurn } from "../components/rowsInTurn";
import { computed, signal, Text, untracked, View, windowSize } from "nsh";
import { SeeAll } from "../components/BrowseControls";
import { AlbumTile, RankedTile, ResumeTile, resumeWidth, SectionRail } from "./Sections";
import { Button, Empty } from "../components/Controls";
import { noLibrary, noTitles } from "../components/noLibrary";
import {
  albums,
  bannerComes,
  books,
  home,
  type HomeSection,
  movies,
  refresh,
  retryHomeRow,
  shows,
  status,
  videos,
  wantHomeRows,
} from "../api/catalog";
import { fixtures } from "../api/client";
import { Section } from "../components/Details";
import { RailPart } from "../components/BrowseLoadState";
import { continuing, current, openLibrary, openSection, type Resume } from "../store";
import { homeBanner, homeRows } from "../preferences";
import { cardWidth, compact, ink, radius, row, type, width } from "../theme";
import { alike } from "../api/alike";
import { Page, Rail } from "../components/Layout";
import { TitleCard } from "../components/Cards";
import { AlbumHero } from "../components/AlbumHero";
import { BannerTrailer } from "../components/BannerTrailer";
import { NewEpisodesRow } from "../components/NewEpisodesRow";
import { Cinema, Hero, heroHeight } from "../components/Hero";
import type { Album, Artist, Episode, ScreenTitle, Title } from "../model";

const picks = ["dune-2", "inception", "frieren", "the-matrix"];
type Slide =
  | { id: string; title: ScreenTitle; episode?: Episode }
  | { id: string; title?: undefined; artist: Artist; album: Album };
const features = computed((): Slide[] => {
  if (fixtures()) {
    return homeBanner() === "music"
      ? albums().slice(0, 6).map(({ artist, album }) => ({ id: album.id, artist, album }))
      : picks.flatMap((id) => videos().filter((v) => v.id === id).map((title) => ({ id, title })));
  }
  const model = home();
  return (model.home?.hero ?? []).flatMap((id): Slide[] => {
    const item = model.homeItem(id);
    if (item?.kind === "album") return [{ id, artist: item.artist, album: item.album }];
    if (item?.kind === "episode") return [{ id, title: item.series, episode: item.episode }];
    if (item?.kind !== "title") return [];
    const t = item.title;
    return t.kind === "movie" || t.kind === "tv" || t.kind === "anime" ? [{ id, title: t }] : [];
  });
});

const sampleRating = (t: Title) =>
  "ratings" in t ? (t.ratings?.find((r) => r.source === "IMDb") ?? t.ratings?.[0]) : undefined;
const scaled = (t: Title) => sampleRating(t)!.value / sampleRating(t)!.scale;
const sampleTop = computed(() =>
  videos().filter((v) => sampleRating(v)).sort((a, b) => scaled(b) - scaled(a)).slice(0, 12)
);

function ServerRow(p: { section: HomeSection }) {
  const s = () => p.section;
  const more = () => {
    const destination = s().more;
    if (destination) openLibrary(destination);
  };
  return (
    <SectionRail
      section={s()}
      items={home().homeItemsOn(s().shelf ?? "")}
      page={home().page}
      query={{ view: "home", section: s().id }}
      more={s().more ? more : undefined}
    />
  );
}

/** A row's title at once, then its titles or why they did not come. */
function HomeRow(p: { section: HomeSection }) {
  const waiting = computed(() => !!p.section.problem || p.section.pending);
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View>
      {waiting()
        ? (
          <RailPart
            id={p.section.id}
            title={p.section.title}
            problem={p.section.problem}
            retry={() => void retryHomeRow(p.section.id)}
            square={p.section.layout === "squares"}
            wide={p.section.layout === "continue"}
            tile={p.section.layout === "continue" ? resumeWidth() : undefined}
          />
        )
        : <ServerRow section={p.section} />}
    </View>
  );
}

function SamplePosters(
  p: { id: string; title: string; items: Title[]; note: string; more: () => void },
) {
  return (
    <>
      {p.items.length
        ? (
          <Rail
            id={p.id}
            title={p.title}
            note={p.note}
            items={p.items}
            itemWidth={cardWidth(width())}
            more={p.more}
            extra={<SeeAll id={"see-all-" + p.id} label={p.title} press={p.more} />}
            keyOf={(item) => item.id}
            cell={(item) => <TitleCard prefix={p.id} item={item} />}
          />
        )
        : null}
    </>
  );
}

function SampleRows() {
  const resumeKey = (r: Resume) => r.kind === "video" ? r.item.id : r.book.id;
  const series = () => shows().filter((s) => s.kind === "tv");
  const anime = () => shows().filter((s) => s.kind === "anime");
  const recent = () => movies().slice(1).reverse();
  const rows = {
    watching: () =>
      continuing().length
        ? (
          <Rail
            id="watching"
            title={continuing().every((r) => r.kind === "video") ? "Continue watching" : "Continue"}
            note={continuing().length + " in progress"}
            items={continuing()}
            itemWidth={resumeWidth()}
            keyOf={resumeKey}
            cell={(r) => <ResumeTile item={r} />}
          />
        )
        : (
          <View style={{ marginTop: compact() ? 14 : 20 }}>
            <Section title="Continue watching" count={0}>
              <View
                testID="empty-watching"
                style={[row, {
                  gap: 16,
                  padding: 16,
                  borderRadius: radius.card,
                  backgroundColor: ink.surface,
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                }]}
              >
                <View style={{ flex: 1, minWidth: 200, gap: 4 }}>
                  <Text style={type.title}>Nothing in progress</Text>
                  <Text style={type.meta}>
                    Start a movie or episode to pick up where you left off.
                  </Text>
                </View>
                <Button
                  small
                  id="empty-watching-browse"
                  label="Browse movies"
                  press={() => openSection("Movies")}
                />
              </View>
            </Section>
          </View>
        ),
    movies: () => (
      <SamplePosters
        id="movies"
        title="Recently added movies"
        items={recent()}
        note={movies().length + " movies"}
        more={() => openSection("Movies", "Library")}
      />
    ),
    "top-rated": () =>
      sampleTop().length
        ? (
          <Rail
            id="top-rated"
            title="Top rated in your library"
            note={sampleTop().length + " · " +
              (sampleTop().every((t) => sampleRating(t)!.source === "IMDb")
                ? "By IMDb score"
                : "By rating")}
            items={sampleTop()}
            itemWidth={cardWidth(width())}
            keyOf={(t) => t.id}
            cell={(t) => <RankedTile title={t} sample />}
          />
        )
        : null,
    series: () => (
      <SamplePosters
        id="series"
        title="TV shows"
        items={series()}
        note={series().length + " shows"}
        more={() => openSection("TV", "Library")}
      />
    ),
    albums: () =>
      albums().length
        ? (
          <Rail
            id="albums"
            title="Recently added albums"
            note={albums().length + " albums"}
            items={albums()}
            itemWidth={cardWidth(width(), true)}
            keyOf={(v) => v.album.id}
            more={() => openSection("Music", "Albums")}
            extra={
              <SeeAll
                id="see-all-albums"
                label="albums"
                press={() => openSection("Music", "Albums")}
              />
            }
            cell={({ artist, album }) => <AlbumTile artist={artist} album={album} square />}
          />
        )
        : null,
    anime: () => (
      <SamplePosters
        id="anime"
        title="Anime"
        items={anime()}
        note={anime().length + " anime"}
        more={() => openSection("TV", "Anime")}
      />
    ),
    books: () => (
      <SamplePosters
        id="books"
        title="On the bookshelf"
        items={books()}
        note={books().length + " books"}
        more={() => openSection("Books", "Library")}
      />
    ),
  };
  return (
    <View style={{ marginTop: 6 }}>
      <Each of={homeRows().filter((r) => r.shown && Object.hasOwn(rows, r.id))} key={(r) => r.id}>
        {(r) => <>{rows[r().id as keyof typeof rows]()}</>}
      </Each>
    </View>
  );
}

const emptyMessages = {
  no_grants: () => noLibrary(undefined, () => void refresh(), "Refresh"),
  no_titles: () => noTitles("No titles yet", () => void refresh(), "Refresh"),
  all_hidden: () => ({
    title: "All Home rows are hidden",
    text: "Choose which rows to show in Home settings.",
    action: "Open Home settings",
    press: () => openSection("Settings", "Home"),
  }),
};

function Banner(p: {
  slide: Slide;
  index: number;
  count: number;
  select: (index: number) => void;
}) {
  // A banner keeps its kind: Home makes another one for the other kind.
  const first = untracked(() => p.slide);
  if (first.title) {
    const slide = () => p.slide as Slide & { title: ScreenTitle; episode?: Episode };
    return (
      <Hero
        item={slide().title}
        episode={slide().episode}
        label={homeBanner() === "tonight" ? "Tonight" : undefined}
        index={p.index}
        count={p.count}
        select={p.select}
      />
    );
  }
  const slide = () => p.slide as Slide & { artist: Artist; album: Album };
  return (
    <AlbumHero
      artist={slide().artist}
      album={slide().album}
      index={p.index}
      count={p.count}
      select={p.select}
    />
  );
}

export function Home() {
  const page = untracked(current);
  const slide = signal(page.slide);
  // The heroes stay while the page is open, with the latest data of each.
  // Another choice of banner brings its own.
  let choice = untracked(homeBanner);
  const heroes = computed((before: Slide[] | undefined): Slide[] => {
    const next = features();
    const kept = choice === homeBanner();
    choice = homeBanner();
    if (!kept || !before?.length || !next.length) return next;
    const fresh = new Map(next.map((t) => [t.id, t]));
    const same = before.map((t) => {
      const now = fresh.get(t.id);
      return now && !alike(t, now) ? now : t;
    });
    return same.every((t, i) => t === before[i]) ? before : same;
  });
  // A banner on its way keeps its place, so the rows do not jump down.
  const comes = computed(() => !fixtures() && bannerComes() && homeBanner() !== "off");
  const featured = computed(() => heroes().length > 0 || comes());
  const shown = () => Math.min(slide(), heroes().length - 1);
  const hero = (): Slide | undefined => heroes()[shown()];
  const music = () => {
    const now = hero();
    return now && !now.title ? now : undefined;
  };
  const select = (i: number) => {
    page.slide = i;
    slide.set(i);
  };
  const record = () => {
    const now = hero();
    return now?.title && (now.episode?.server ?? now.title.server);
  };
  const away = signal((untracked(current).offsets.page ?? 0) >= 300);
  // A row takes about 300 points and the banner more, so this counts a window ahead.
  const near = (offset: number) =>
    wantHomeRows(Math.ceil((offset + windowSize().height * 2 - 300) / 300));
  untracked(() => near(current().offsets.page ?? 0));
  const empty = computed(() => (fixtures() ? null : home().home?.empty) ?? null);
  const failed = computed(() => !fixtures() && !!status().error && !home().home);
  const rows = rowsInTurn(() => home().home?.sections ?? []);
  const body = () =>
    fixtures() ? <SampleRows /> : (
      <View style={{ marginTop: 6 }}>
        <NewEpisodesRow />
        <Each of={rows()} key={(section) => section.id}>
          {(section) => <HomeRow section={section()} />}
        </Each>
      </View>
    );
  return (
    <>
      {empty()
        ? (
          // An account with no titles can still follow podcasts.
          <View style={{ flex: 1 }}>
            <NewEpisodesRow />
            <Empty
              {...emptyMessages[empty()!]()}
            />
          </View>
        )
        : failed()
        ? (
          <Empty
            title="Could not load Home"
            text={status().error ?? ""}
            action="Retry"
            press={status().retry}
          />
        )
        : featured()
        ? (
          <Cinema
            item={hero()?.title}
            art={music()?.artist.backdrop}
            glow={music()?.album.cover}
            picture={<BannerTrailer trailer={record()?.trailer} hidden={away()} />}
            onHidden={(hidden) => away.set(hidden)}
            onOffset={near}
          >
            <View testID="home-hero" style={{ minHeight: heroHeight(true) }}>
              <Each of={heroes().length ? [hero()!] : []} key={(h) => h.title ? "title" : "album"}>
                {(h) => (
                  <Banner slide={h()} index={shown()} count={heroes().length} select={select} />
                )}
              </Each>
            </View>
            {body()}
          </Cinema>
        )
        : (
          <Page flush onOffset={near}>
            <View style={{ height: 18 }} />
            {body()}
          </Page>
        )}
    </>
  );
}

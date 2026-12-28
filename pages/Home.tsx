import { rowsInTurn } from "../components/rowsInTurn";
import { ArtTone } from "../components/ArtTone";
import { computed, signal, untracked, View, windowSize } from "nsh";
import { t } from "../i18n";
import { resumeWidth, SectionRail } from "./Sections";
import { Empty } from "../components/Controls";
import { noLibrary, noTitles } from "../components/noLibrary";
import {
  bannerComes,
  home,
  type HomeSection,
  refresh,
  retryHomeRow,
  status,
  wantHomeRows,
} from "../api/catalog";
import { RailPart } from "../components/BrowseLoadState";
import { current, openLibrary, openSection } from "../store";
import { homeBanner } from "../preferences";
import { alike } from "../api/alike";
import { Page } from "../components/Layout";
import { AlbumHero } from "../components/AlbumHero";
import { BannerTrailer } from "../components/BannerTrailer";
import { NewEpisodesRow } from "../components/NewEpisodesRow";
import { Cinema, Hero, heroHeight } from "../components/Hero";
import type { Album, Artist, Episode, ScreenTitle } from "../model";
type Slide =
  | { id: string; title: ScreenTitle; episode?: Episode }
  | { id: string; title?: undefined; artist: Artist; album: Album };
const features = computed((): Slide[] => {
  const model = home();
  return (model.home?.hero ?? []).flatMap((id): Slide[] => {
    const item = model.homeItem(id);
    if (item?.kind === "album") return [{ id, artist: item.artist, album: item.album }];
    if (item?.kind === "episode") return [{ id, title: item.series, episode: item.episode }];
    if (item?.kind !== "title") return [];
    const entry = item.title;
    return entry.kind === "movie" || entry.kind === "tv" || entry.kind === "anime"
      ? [{ id, title: entry }]
      : [];
  });
});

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

const emptyMessages = {
  no_grants: () => noLibrary(undefined, () => void refresh(), t("Refresh")),
  no_titles: () => noTitles(t("No titles yet"), () => void refresh(), t("Refresh")),
  all_hidden: () => ({
    title: t("All Home rows are hidden"),
    text: t("Choose which rows to show in Home settings."),
    action: t("Open Home settings"),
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
      <ArtTone from={[slide().title.poster, slide().title.backdrop]}>
        <Hero
          item={slide().title}
          episode={slide().episode}
          label={homeBanner() === "tonight" ? t("Tonight") : undefined}
          index={p.index}
          count={p.count}
          select={p.select}
        />
      </ArtTone>
    );
  }
  const slide = () => p.slide as Slide & { artist: Artist; album: Album };
  return (
    <ArtTone from={[slide().album.cover]}>
      <AlbumHero
        artist={slide().artist}
        album={slide().album}
        index={p.index}
        count={p.count}
        select={p.select}
      />
    </ArtTone>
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
    const fresh = new Map(next.map((entry) => [entry.id, entry]));
    const same = before.map((entry) => {
      const now = fresh.get(entry.id);
      return now && !alike(entry, now) ? now : entry;
    });
    return same.every((entry, i) => entry === before[i]) ? before : same;
  });
  // A banner on its way keeps its place, so the rows do not jump down.
  const comes = computed(() => bannerComes() && homeBanner() !== "off");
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
  /** Somebody scrolls down, so the banner is no longer what they look at. */
  const away = signal((untracked(current).offsets.page ?? 0) > 40);
  // A row takes about 300 points and the banner more, so this counts a window ahead.
  const near = (offset: number) =>
    wantHomeRows(Math.ceil((offset + windowSize().height * 2 - 300) / 300));
  untracked(() => near(current().offsets.page ?? 0));
  const empty = computed(() => home().home?.empty ?? null);
  const failed = computed(() => !!status().error && !home().home);
  const rows = rowsInTurn(() => home().home?.sections ?? []);
  const body = () => (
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
            title={t("Could not load Home")}
            text={status().error ?? ""}
            action={t("Retry")}
            press={status().retry}
          />
        )
        : featured()
        ? (
          <Cinema
            featured
            item={hero()?.title}
            art={music()?.artist.backdrop}
            glow={music()?.album.cover}
            picture={<BannerTrailer trailer={record()?.trailer} hidden={away()} />}
            onOffset={(offset) => {
              away.set(offset > 40);
              near(offset);
            }}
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

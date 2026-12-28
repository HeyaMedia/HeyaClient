// A collection as one page: a header as a movie has it, then its movies, shows and
// seasons in the order to watch them, the same from Movies and from TV. Without
// viewing orders, its films stand by release date.
import { factLine } from "../components/factLine";
import {
  computed,
  effect,
  Image,
  type JSX,
  lifecycle,
  List,
  signal,
  Text,
  untracked,
  View,
} from "nsh";
import { toneScope } from "../components/ArtTone";
import { capitals, later, plural, t } from "../i18n";
import { useArt } from "../api/artwork";
import { browse, hydrateAll } from "../api/catalog";
import { sessionVersion } from "../api/client";
import {
  chooseOrder,
  chosenOrder,
  type CollectionOrders,
  type OrderItem,
  readOrders,
  useMissingParts,
} from "../api/collections";
import { collectionsLook, useLibrarySettings } from "../api/librarySettings";
import { Card, type Preview, titlePreview } from "../components/Cards";
import { ArtView, Button, Progress, Tap } from "../components/Controls";
import { Cinema, heroHeight } from "../components/Hero";
import { Icon } from "../components/Icon";
import { DisplayTools } from "../components/LibraryToolbar";
import { posterGeometry } from "../components/LibraryViews";
import { Path, PathBar, sectionPart } from "../components/Path";
import { minutes, seasonName } from "../library";
import type { Art, ScreenTitle, Series } from "../model";
import {
  compactGrid,
  current,
  isWatched,
  openSeason,
  openTitle,
  playing,
  playRoot,
} from "../store";
import {
  compact,
  fill,
  ink,
  inset,
  low,
  mainWidth,
  radius,
  reduceMotion,
  rounding,
  row,
  type as text,
} from "../theme";
import { Pick } from "./admin/parts";

/** A place in an order. A film that is missing can have a picture and a date to come. */
type Item = OrderItem & { image?: string | null; upcoming?: boolean };
interface Answer {
  name: string;
  overview?: string | null;
  /** The collection's own picture. Without one, those of its titles stand there. */
  backdrop?: string | null;
  orders: (Omit<CollectionOrders["orders"][number], "items"> & { items: Item[] })[];
}

const finished = (item: Item) => item.parts > 0 && item.watched >= item.parts;
/** "Episodes 1–8", "Episodes 9 onward", or nothing for a whole season. `short` fits a card: "E1–8". */
function episodes(item: Item, short = false) {
  const { first_episode: first, last_episode: last } = item;
  if (first == null && last == null) return "";
  if (short) return "E" + (first ?? 1) + (last === first ? "" : last == null ? "+" : "–" + last);
  if (last == null) return t("Episodes {first} onward", { first: first! });
  return (first ?? 1) === last
    ? t("Episode {last}", { last })
    : t("Episodes {first}–{last}", { first: first ?? 1, last });
}

/** Reads the orders, and once more after something was played. */
function useOrders(id: string) {
  const answer = signal<CollectionOrders | undefined>(undefined);
  const ready = signal(false);
  const titles = signal<ReadonlyMap<string, ScreenTitle>>(new Map());
  const played = computed(() => playing()?.id);
  effect(() => {
    played();
    const session = sessionVersion();
    let gone = false;
    const valid = () => !gone && session === untracked(sessionVersion);
    const read = async () => {
      try {
        const next = await readOrders(id);
        if (!valid()) return;
        answer.set(next);
        ready.set(true);
        const known = untracked(titles);
        const ids = [
          ...new Set(next.orders.flatMap((o) => o.items.flatMap((i) => i.title_id ?? []))),
        ].filter((title) => !known.has(title));
        const models = await hydrateAll(ids);
        if (!valid() || !models.length) return;
        titles.update((old) => {
          const all = new Map(old);
          for (const subject of models.flatMap((model) => model.titlesOn("results"))) {
            if (subject.kind === "movie" || subject.kind === "tv" || subject.kind === "anime") {
              all.set(subject.id, subject);
            }
          }
          return all;
        });
      } catch {
        // Without orders, the filtered library still shows the collection.
        if (valid()) ready.set(true);
      }
    };
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(() => void read());
    return () => {
      gone = true;
    };
  });
  return { answer, ready, titles };
}

/** The films of a collection without viewing orders, by release date, as one order. */
function useFilms(id: string, wanted: () => boolean) {
  const titles = signal<readonly ScreenTitle[] | undefined>(undefined);
  const failed = signal(false);
  const missing = useMissingParts(() => wanted() ? id : "");
  effect(() => {
    if (!wanted()) return;
    const session = sessionVersion();
    let gone = false;
    const valid = () => !gone && session === untracked(sessionVersion);
    const read = async () => {
      const found: ScreenTitle[] = [];
      try {
        for (let offset = 0;;) {
          const model = await browse({
            view: "library",
            group: untracked(current).browse?.group ?? "movies",
            collection: id,
            sort: "release",
            order: "asc",
            limit: 100,
            offset,
          });
          if (!valid()) return;
          const page = model.titlesOn("results");
          for (const subject of page) {
            if (subject.kind === "movie" || subject.kind === "tv" || subject.kind === "anime") {
              found.push(subject);
            }
          }
          offset += page.length;
          if (!page.length || offset >= (model.page?.total ?? 0)) break;
        }
        titles.set(found);
        failed.set(!found.length);
      } catch {
        if (valid()) failed.set(true);
      }
    };
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(() => void read());
    return () => {
      gone = true;
    };
  });
  const answer = computed((): Answer | undefined => {
    const here = titles();
    if (!here?.length) return undefined;
    // A title without a full date has only its year.
    const dated = here.toSorted((a, b) => (a.year || Infinity) - (b.year || Infinity) || 0);
    const items: Item[] = dated.map((subject) => ({
      kind: subject.kind === "movie" ? "movie" : "show",
      title: subject.title,
      year: subject.year,
      item_id: subject.id,
      title_id: subject.id,
      play_id: subject.id,
      parts: 1,
      watched: isWatched(subject) ? 1 : 0,
    }));
    for (const film of missing()?.parts ?? []) {
      const year = film.year ?? Infinity;
      const at = items.findIndex((i) => (i.year ?? Infinity) > year);
      items.splice(at < 0 ? items.length : at, 0, {
        kind: "movie",
        title: film.title,
        year: film.year,
        parts: 0,
        watched: 0,
        image: film.image,
        upcoming: !film.released,
      });
    }
    return {
      name: "",
      overview: missing()?.overview,
      backdrop: missing()?.backdrop,
      orders: [{ id: "", name: t("Release order"), items }],
    };
  });
  return {
    answer,
    titles: computed(() => new Map(titles()?.map((subject) => [subject.id, subject]))),
    failed,
  };
}

export function CollectionPage(p: { id: string; name: string; other: () => JSX.Element }) {
  const state = useOrders(p.id);
  const ordered = computed(() => !!state.answer()?.orders.length);
  const films = useFilms(p.id, () => state.ready() && !ordered());
  const answer = () => ordered() ? state.answer() : films.answer();
  const shown = computed(() => !!answer());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {shown()
        ? (
          <WatchOrder
            id={p.id}
            name={p.name}
            answer={answer}
            titles={() => ordered() ? state.titles() : films.titles()}
          />
        )
        : films.failed()
        ? p.other()
        : null}
    </View>
  );
}

/** How long a picture of the header stays. */
const passing = 14_000;

/** The backdrops of the titles, one after the other. One picture with "Reduce motion". */
function PassingPictures(p: { pictures: readonly Art[] }) {
  const page = untracked(current);
  // Two layers take turns, so that one can load while the other shows.
  const at = signal({ front: 0, sources: [0, 0] });
  const several = computed(() => p.pictures.length > 1);
  const moves = computed(() =>
    several() && !reduceMotion() && lifecycle() === "active" && current() === page
  );
  effect(() => {
    if (!moves()) return;
    const timer = setInterval(() =>
      at.update((now) => {
        const front = 1 - now.front;
        const sources = [...now.sources];
        sources[front] = (now.sources[now.front] + 1) % untracked(() => p.pictures.length);
        return { front, sources };
      }), passing);
    return () => clearInterval(timer);
  });
  const layer = (n: number) => {
    const picture = useArt(() => p.pictures[at().sources[n] % p.pictures.length]);
    return (
      <View
        style={[fill, {
          opacity: at().front === n ? 1 : 0,
          transitionProperty: "opacity",
          transitionDuration: reduceMotion() ? 0 : 2200,
        }]}
      >
        {picture() ? <Image src={picture()} style={[fill, { objectFit: "cover" }]} /> : null}
      </View>
    );
  };
  return <View style={fill}>{layer(0)}{layer(1)}</View>;
}

/** One mark for each title of the order: finished, begun, not begun or not in the library. */
function OrderLine(p: { items: readonly Item[] }) {
  const tone = toneScope();
  const room = signal(0);
  const count = () => p.items.length;
  // Below this width the marks would run together, so one bar tells the share.
  const marks = computed(() => room() / count() >= 5);
  const share = () => {
    const here = p.items.filter((i) => i.item_id);
    return here.length ? here.filter(finished).length / here.length : 0;
  };
  return (
    <View
      testID="order-line"
      onLayout={(e) => room.set(e.bounds.size.width)}
      style={{ width: "100%", height: 5, flexDirection: "row", gap: marks() ? 2 : 0 }}
    >
      {marks()
        ? (
          <Each of={p.items} key={(_, i) => i}>
            {(item) => {
              const part = () => item().item_id && item().parts ? item().watched / item().parts : 0;
              return (
                <View
                  style={{
                    flex: 1,
                    borderRadius: radius.round,
                    overflow: "hidden",
                    backgroundColor: item().item_id ? ink.track : ink.clear,
                    borderWidth: item().item_id ? 0 : 1,
                    borderColor: ink.track,
                  }}
                >
                  <View
                    style={{
                      width: `${Math.min(1, part()) * 100}%`,
                      height: "100%",
                      backgroundColor: tone().accent,
                    }}
                  />
                </View>
              );
            }}
          </Each>
        )
        : <Progress fraction={share()} />}
    </View>
  );
}

function WatchOrder(
  p: {
    id: string;
    name: string;
    answer: () => Answer | undefined;
    titles: () => ReadonlyMap<string, ScreenTitle>;
  },
) {
  const page = untracked(current);
  const settings = useLibrarySettings(page, collectionsLook());
  const name = () => p.answer()?.name || p.name;
  const orders = () => p.answer()?.orders ?? [];
  const order = computed(() => orders().find((o) => o.name === chosenOrder(p.id)) ?? orders()[0]);
  const several = computed(() => orders().length > 1);
  const items = computed((): readonly Item[] => order()?.items ?? []);
  const here = computed(() => items().filter((i) => i.item_id));
  const titleOf = (item: Item) => item.title_id ? p.titles().get(item.title_id) : undefined;
  const ready = computed(() => here().filter((i) => i.play_id && titleOf(i)));
  const next = computed(() => ready().find((i) => !finished(i)));
  const pictures = computed(
    () => {
      const own = p.answer()?.backdrop;
      const found = new Set<Art>(own ? [own] : []);
      for (const item of here()) {
        const art = titleOf(item)?.backdrop;
        if (art) found.add(art);
      }
      return [...found].slice(0, 12);
    },
    { equals: (a, b) => a.length === b.length && a.every((art, i) => art === b[i]) },
  );
  const years = () => {
    const all = items().flatMap((i) => i.year ? [i.year] : []);
    const first = Math.min(...all);
    const last = Math.max(...all);
    return !all.length ? "" : first === last ? String(first) : first + "–" + last;
  };
  // Only when every title here tells its length, so that it never says too little.
  const length = () => {
    const all = here().map((i) => {
      if (i.duration_ms) return i.duration_ms / 60_000;
      const subject = i.kind === "movie" ? titleOf(i) : undefined;
      return subject?.kind === "movie" ? subject.server?.runtime_minutes || subject.minutes : 0;
    });
    return all.length && all.every(Boolean)
      ? minutes(Math.round(all.reduce((a, b) => a + b, 0)))
      : "";
  };
  const facts = () => {
    const watched = here().filter(finished).length;
    return factLine([
      years(),
      here().length < items().length
        ? plural(items().length, "{here} of {n} in your library", "{here} of {n} in your library", {
          here: here().length,
        })
        : plural(items().length, "{n} title", "{n} titles"),
      length(),
      here().length && watched === here().length
        ? t("all watched")
        : plural(watched, "{n} watched", "{n} watched"),
    ]);
  };
  const about = () => order()?.description || p.answer()?.overview;
  const play = (item: Item) => {
    const title = untracked(() => titleOf(item));
    if (!title || !item.play_id) return;
    const id = untracked(order).id;
    playRoot(
      title,
      item.play_id,
      item.kind === "movie" || item.play_id === title.id ? "resume" : "episode",
      undefined,
      undefined,
      id ? { kind: "collection", id } : undefined,
    );
  };
  const surprise = () => {
    const all = untracked(ready);
    const fresh = all.filter((i) => !finished(i));
    const from = fresh.length ? fresh : all;
    if (from.length) play(from[Math.floor(Math.random() * from.length)]);
  };
  const playNext = (small: boolean) => (
    <>
      {next()
        ? (
          <Button
            id={small ? "order-play-small" : "order-play"}
            small={small}
            wide={!small}
            primary
            icon="play"
            label={next()!.watched
              ? t("Continue {title}", { title: nameOf(next()!) })
              : t("Play {title}", { title: nameOf(next()!) })}
            press={() => play(next()!)}
          />
        )
        : null}
    </>
  );
  const parts = [sectionPart(page.tab), sectionPart(page.tab, later("Collections"))];
  const grid = computed(() =>
    posterGeometry(mainWidth() - inset() * 2, settings.look().size, compactGrid())
  );
  const posters = computed(() => settings.look().mode === "posters");
  return (
    <Cinema
      art={pictures()[0]}
      picture={<PassingPictures pictures={pictures()} />}
      bar={
        <>
          <PathBar parts={[...parts, { id: "go-to-collection", label: name() }]} />
          {playNext(true)}
        </>
      }
    >
      <View
        style={{
          minHeight: heroHeight(),
          justifyContent: "flex-end",
          alignItems: "flex-start",
          gap: low() ? 10 : 16,
          paddingHorizontal: inset(),
          paddingTop: low() ? 14 : compact() ? 150 : 52,
          paddingBottom: compact() || low() ? 12 : 26,
        }}
      >
        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
          <Path parts={parts} />
          <Text style={[text.mono, { fontSize: 10 }]}>{capitals(t("Collection"))}</Text>
        </View>
        <Text
          role="header"
          style={[text.display, {
            maxWidth: compact() ? "100%" : "65%",
            fontSize: name().length > 40 ? (compact() ? 26 : 36) : compact() ? 35 : 49,
          }]}
        >
          {name()}
        </Text>
        <Text testID="order-facts" style={text.label}>{facts()}</Text>
        {about()
          ? (
            <Text
              style={[text.body, { maxWidth: compact() ? "100%" : 600, numberOfLines: 5 }]}
            >
              {about()}
            </Text>
          )
          : null}
        <View style={[row, { gap: 10, marginTop: 4, flexWrap: "wrap" }]}>
          {playNext(false)}
          {ready().length > 1
            ? (
              <Button
                id="order-surprise"
                icon="shuffle"
                label={t("Surprise me")}
                press={surprise}
              />
            )
            : null}
        </View>
        <OrderLine items={items()} />
      </View>
      <View style={{ paddingHorizontal: inset(), paddingTop: 14, paddingBottom: 46, gap: 18 }}>
        <View style={[row, { gap: 12, flexWrap: "wrap", justifyContent: "space-between" }]}>
          <View style={[row, { gap: 10 }]}>
            {several()
              ? (
                <Pick
                  id="order-pick"
                  label={t("Order")}
                  value={order().name}
                  items={orders().map((o) => ({ id: o.name, label: o.name }))}
                  choose={(name) => chooseOrder(p.id, name)}
                />
              )
              : <Text style={text.section}>{t("Titles")}</Text>}
          </View>
          <DisplayTools
            simple
            look={settings.look}
            setLook={settings.setLook}
            narrow={mainWidth() < 560}
          />
        </View>
        <List
          viewport="parent"
          testID="order"
          each={items()}
          keyExtractor={(item, i) => i + ":" + item.title}
          numColumns={posters() ? grid().columns : 1}
          estimatedItemSize={posters() ? grid().rowHeight : 72}
          contentStyle={{
            columnGap: posters() ? grid().gap : 0,
            rowGap: posters() ? 26 : 0,
          }}
        >
          {(item, index) => {
            const missing = computed(() => !item().item_id);
            const entry = () => ({
              item: item(),
              title: titleOf(item()),
              number: index() + 1,
            });
            return (
              <View>
                {!posters()
                  ? <Line {...entry()} />
                  : missing()
                  ? <Gap item={item()} number={index() + 1} />
                  : <Entry {...entry()} play={() => play(item())} />}
              </View>
            );
          }}
        </List>
      </View>
    </Cinema>
  );
}

function openItem(item: Item, title?: ScreenTitle) {
  if (!title) return;
  if (item.kind !== "season") return openTitle(title);
  const number = item.season_number ?? Number(/(\d+)\s*$/.exec(item.title)?.[1] ?? 0);
  openSeason({
    ...(title as Series),
    seasons: [{ id: item.item_id!, number, episodes: [] }],
  }, 0);
}
/** "1977  ·  E1–8  ·  Not in your library" */
const lineNote = (item: Item) =>
  [
    item.year,
    episodes(item),
    !item.item_id
      ? item.upcoming ? t("Upcoming") : t("Not in your library")
      : item.watched && !finished(item)
      ? t("{watched} of {parts}", { watched: item.watched, parts: item.parts })
      : "",
  ].filter(Boolean).join("  ·  ");

/** "Season 2" or "Specials", for a season in the order. */
const seasonOf = (item: Item) =>
  item.kind === "season" && item.show_title && item.season_number != null
    ? seasonName(item.season_number)
    : undefined;
/** The title, with the season after the show. */
const nameOf = (item: Item) =>
  seasonOf(item) ? item.show_title + ": " + seasonOf(item) : item.title;

/** A title as a row of the list. */
function Line(p: { item: Item; title?: ScreenTitle; number: number }) {
  const tone = toneScope();
  const missing = () => !p.item.item_id;
  return (
    <Tap
      id={"order-" + p.number}
      label={[
        p.number,
        nameOf(p.item),
        lineNote(p.item).replaceAll("  ·  ", ", "),
        finished(p.item) && t("watched"),
      ].filter(Boolean).join(", ")}
      disabled={missing()}
      press={() => openItem(p.item, p.title)}
      style={[row, {
        gap: 14,
        height: 72,
        paddingHorizontal: 12,
        ...rounding.button,
        borderBottomWidth: 1,
        borderColor: ink.rule,
        opacity: missing() ? 0.6 : 1,
        // Native Shell draws specks where a border of one side meets an eased corner.
        borderCurve: "circular",
      }]}
    >
      <Text style={[text.mono, { width: 26, textAlign: "right" }]}>{p.number}</Text>
      <View style={{ width: 38, height: 56 }}>
        <ArtView
          src={p.item.poster ?? p.item.image ?? p.title?.poster}
          radius={6}
          fallbackIcon="movie"
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[text.title, { fontSize: 15, numberOfLines: 1 }]}>{nameOf(p.item)}</Text>
        <Text style={[text.meta, { fontSize: 12, numberOfLines: 1 }]}>{lineNote(p.item)}</Text>
      </View>
      {finished(p.item) ? <Icon name="check" size={17} color={tone().accent} /> : null}
    </Tap>
  );
}

/** A title of the library. Its art and its buttons follow once its record is here. */
function Entry(
  p: { item: Item; title?: ScreenTitle; number: number; play: () => void },
) {
  const whole = () => p.item.kind !== "season";
  // A season here can be only some of its episodes, so it has Play but no mark.
  const preview = (): Preview =>
    p.title && whole() ? { ...titlePreview(p.title), play: p.play } : {
      id: p.item.item_id!,
      name: p.item.title,
      backdrop: p.title?.backdrop,
      play: p.title && p.item.play_id ? p.play : undefined,
      watched: finished(p.item),
      lists: false,
    };
  const progress = () =>
    p.item.watched && !finished(p.item) ? p.item.watched / p.item.parts : undefined;
  // The season moves below the show, where a long name cannot push it out.
  const subtitle = () =>
    [
      seasonOf(p.item) ?? p.item.year,
      episodes(p.item, true),
      progress() && t("{watched} of {parts}", { watched: p.item.watched, parts: p.item.parts }),
    ].filter(Boolean).join("  ·  ");
  return (
    <Card
      id={"order-" + p.number}
      title={(seasonOf(p.item) && p.item.show_title) || p.item.title}
      subtitle={subtitle()}
      label={p.number + ", " + nameOf(p.item) + (episodes(p.item) && ", " + episodes(p.item)) +
        (finished(p.item) ? ", " + t("watched") : "")}
      src={p.item.poster ?? p.title?.poster}
      badge={String(p.number)}
      watched={finished(p.item)}
      progress={progress()}
      preview={preview()}
      press={() => openItem(p.item, p.title)}
    />
  );
}

/** A title that no library has, at its place in the order. */
function Gap(p: { item: Item; number: number }) {
  const detail = () => [p.item.year, episodes(p.item)].filter(Boolean).join("  ·  ");
  return (
    <View
      testID={"order-" + p.number}
      accessible
      accessibilityLabel={p.item.upcoming
        ? t("{number}, {title}, not released yet", { number: p.number, title: p.item.title })
        : t("{number}, {title}, not in your library", { number: p.number, title: p.item.title })}
      style={{
        aspectRatio: 2 / 3,
        ...rounding.art,
        overflow: "hidden",
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: ink.rule,
        padding: 11,
        justifyContent: "space-between",
      }}
    >
      {p.item.image
        ? (
          <View style={[fill, { opacity: 0.28, filter: "grayscale(1)" }]}>
            <ArtView src={p.item.image} radius={radius.art} />
          </View>
        )
        : null}
      <Text style={[text.mono, { color: ink.muted, fontSize: 9.5 }]}>{p.number}</Text>
      <View style={{ gap: 3 }}>
        <Text style={[text.title, { fontSize: 14, numberOfLines: 3, color: ink.secondary }]}>
          {p.item.title}
        </Text>
        <Text style={[text.meta, { fontSize: 12, numberOfLines: 1 }]}>{detail()}</Text>
        <Text style={[text.meta, { fontSize: 12 }]}>
          {p.item.upcoming ? t("Upcoming") : t("Not in your library")}
        </Text>
      </View>
    </View>
  );
}

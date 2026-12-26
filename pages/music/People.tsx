// Credits: everyone printed on the library's music, by role, and the works
// they are printed for. Many of them are not artists of their own here.
import { playFrom } from "../../components/PlayFrom";
import { cleanup, computed, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t, tx } from "../../i18n";
import {
  creditTotals,
  listPeople,
  listWorks,
  type MusicRole,
  type PeopleSort,
  type PersonSummary,
  personTracks,
  readPerson,
  readWork,
  resolveAlbums,
  resolveTracks,
  useAnswer,
  usePages,
  type WorkSummary,
} from "../../api/people";
import { hydrate } from "../../api/catalog";
import { Button, Circle, Empty, Tap } from "../../components/Controls";
import { initials, Section } from "../../components/Details";
import { FilterBar, Page, Rail } from "../../components/Layout";
import { personArea, roleOrder, roles } from "../../components/MusicCredits";
import { Tracks } from "../../components/Tracks";
import { count, type Playable } from "../../library";
import type { Album, Artist } from "../../model";
import {
  current,
  type Entry,
  openAlbum,
  openSection,
  openTitle,
  queueSourceForPage,
  start,
  trackId,
} from "../../store";
import {
  cardWidth,
  center,
  compact,
  curve,
  ink,
  inset,
  mainWidth,
  radius,
  rounding,
  row,
  type,
} from "../../theme";
import { Notice, Pick } from "../admin/parts";
import { SearchField } from "../Discover";
import { AlbumCard } from "./Cards";
import { shuffle } from "./play";
import { Retry } from "../../components/Retry";

const workArea = (key: string) => "work/" + encodeURIComponent(key);

type Tab = MusicRole | "works";
interface Choice {
  tab?: Tab;
  /** Undefined until the listener picks one. */
  sort?: PeopleSort;
  text: string;
}
// Going back to the list shows the role and the search it was left with.
const choices = new WeakMap<Entry, Choice>();

/** Two columns of rows on a wide window, one on a phone. */
function Rows<T>(p: { items: T[]; keyOf: (item: T) => string; cell: (item: T) => JSX.Element }) {
  const columns = () => mainWidth() > 900 ? 2 : 1;
  const width = () => (mainWidth() - inset() * 2 - (columns() - 1) * 20) / columns();
  return (
    <View
      style={[row, {
        flexWrap: "wrap",
        columnGap: 20,
        paddingHorizontal: inset(),
        paddingTop: 14,
      }]}
    >
      <Each of={p.items} key={p.keyOf}>
        {(item) => (
          <View style={{ width: width(), borderBottomWidth: 1, borderColor: ink.rule }}>
            {p.cell(item())}
          </View>
        )}
      </Each>
    </View>
  );
}

function Line(p: {
  id: string;
  title: string;
  note: string;
  mark: string;
  round?: boolean;
  press: () => void;
}) {
  return (
    <Tap
      id={p.id}
      label={p.title + ", " + p.note}
      press={p.press}
      hover={{ backgroundColor: ink.hover }}
      style={[row, {
        gap: 14,
        minHeight: 64,
        paddingHorizontal: 10,
        ...rounding.button,
      }]}
    >
      <View
        style={[center, {
          width: 42,
          height: 42,
          borderRadius: p.round ? radius.round : 8,
          borderCurve: curve(),
          backgroundColor: ink.raised,
        }]}
      >
        <Text style={[type.mono, { color: ink.accent }]}>{p.mark}</Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>{p.note}</Text>
      </View>
    </Tap>
  );
}

function PersonLine(p: { person: PersonSummary }) {
  const { person } = p;
  return (
    <Line
      round
      id={"person-" + person.key}
      title={person.name}
      note={plural([person.albums, count(person.albums)], "{n} album", "{n} albums") + "  ·  " +
        plural([person.tracks, count(person.tracks)], "{n} song", "{n} songs")}
      mark={initials(person.name)}
      press={() => openSection("Music", personArea(person.key))}
    />
  );
}

function WorkLine(p: { work: WorkSummary }) {
  const { work } = p;
  return (
    <Line
      id={"work-" + work.key}
      title={work.title}
      note={[
        work.composers.join(", "),
        plural([work.recordings, count(work.recordings)], "{n} recording", "{n} recordings"),
        work.movements > 1
          ? plural([work.movements, count(work.movements)], "{n} movement", "{n} movements")
          : "",
      ].filter(Boolean).join("  ·  ")}
      mark={initials(work.composers[0] ?? work.title)}
      press={() => openSection("Music", workArea(work.key))}
    />
  );
}

export function People() {
  const page = untracked(current);
  const kept: Choice = choices.get(page) ?? { text: "" };
  choices.set(page, kept);
  const tab = signal<Tab>(kept.tab ?? "composer");
  const picked = signal(kept.sort);
  const text = signal(kept.text);
  const asked = signal(kept.text.trim());
  // A search shows who has the most tracks first, until the listener picks an order.
  const sort = computed((): PeopleSort => picked() ?? (asked() ? "tracks" : "name"));
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));
  const search = () => {
    clearTimeout(timer);
    asked.set(untracked(text).trim());
  };
  // Which roles exist, whatever the list shows.
  const known = useAnswer(() => "", creditTotals);
  const tabs = computed((): Tab[] => {
    const found = known.value();
    if (!found) return [];
    const some = new Set(found.roles.map((r) => r.role));
    return [
      ...roleOrder.filter((role) => some.has(role)),
      ...(found.works ? ["works" as const] : []),
    ];
  });
  /** The first tab that has anything stands in for one that does not. */
  const shown = computed(() => tabs().includes(tab()) ? tab() : tabs()[0]);
  const ask = computed(() => shown() ? [shown(), sort(), asked()].join("\n") : "");
  type Row = { person: PersonSummary; work?: undefined } | {
    work: WorkSummary;
    person?: undefined;
  };
  const list = usePages<Row, { next?: number | null; total: number; rows: Row[] }>({
    ask,
    read: async (offset) => {
      const now = untracked(shown);
      if (!now) return { total: 0, rows: [], next: null };
      if (now === "works") {
        const { works, ...rest } = await listWorks(untracked(asked), offset);
        return { ...rest, rows: works.map((work) => ({ work })) };
      }
      const { people, ...rest } = await listPeople(
        now,
        untracked(sort),
        untracked(asked),
        offset,
      );
      return { ...rest, rows: people.map((person) => ({ person })) };
    },
    rows: (answer) => answer.rows,
  });
  const none = computed(() => !!known.value() && !tabs().length);
  const unmatched = computed(() =>
    !!shown() && !!list.first() && !list.loading() && !list.problem() && !list.rows().length
  );
  const problem = computed(() => known.problem() || list.problem());
  const name = (entry: Tab) => entry === "works" ? t("Works") : roles()[entry][1];
  const works = computed(() => shown() === "works");
  return (
    <Page flush id="music-people" restoreAfterLayout>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 8 }}>
        <Text role="header" style={type.page}>{t("Credits")}</Text>
        <Text style={[type.body, { color: ink.secondary, maxWidth: 640 }]}>
          {t("Everyone named on your music, from the tags in its files.")}
        </Text>
      </View>
      {none()
        ? (
          <Empty
            title={t("No credits yet")}
            text={t(
              "Composers, conductors and players show here once your music has them in its tags.",
            )}
            action={t("Browse albums")}
            press={() => openSection("Music", "Albums")}
          />
        )
        : (
          <>
            <View
              style={[row, {
                gap: 10,
                flexWrap: "wrap",
                paddingHorizontal: inset(),
                paddingTop: 20,
              }]}
            >
              <SearchField
                id="people-search"
                label={works() ? t("Search works") : t("Search names")}
                value={text()}
                change={(value) => {
                  kept.text = value;
                  text.set(value);
                  clearTimeout(timer);
                  timer = setTimeout(search, 250);
                }}
                submit={search}
              />
              {!works()
                ? (
                  <Pick
                    id="people-sort"
                    label={t("Sort")}
                    value={sort()}
                    items={[{ id: "name", label: t("Name (A–Z)") }, {
                      id: "tracks",
                      label: t("Most songs"),
                    }]}
                    choose={(id) => picked.set(kept.sort = id as PeopleSort)}
                  />
                )
                : null}
            </View>
            <View style={{ paddingHorizontal: inset() - 5, paddingTop: 10 }}>
              {shown()
                ? (
                  <FilterBar
                    items={tabs().map(name)}
                    keys={tabs()}
                    active={shown()!}
                    choose={(key) => tab.set(kept.tab = key as Tab)}
                  />
                )
                : null}
            </View>
            <Rows
              items={list.rows()}
              keyOf={(r) => r.person ? r.person.key : r.work.key}
              cell={(r) => r.person ? <PersonLine person={r.person} /> : <WorkLine work={r.work} />}
            />
          </>
        )}
      <View
        style={{ paddingHorizontal: inset(), paddingTop: 18, gap: 12, alignItems: "flex-start" }}
      >
        {unmatched()
          ? (
            <Text style={type.body}>
              {asked()
                ? t("Nothing matches “{asked}”.", { asked: asked() })
                : t("Nothing here yet.")}
            </Text>
          )
          : null}
        {problem()
          ? (
            <Notice
              text={problem()}
              action={
                <Retry
                  small
                  label={t("Try again")}
                  press={() => known.problem() ? known.retry() : list.load()}
                />
              }
            />
          )
          : list.loading()
          ? <Text style={type.meta}>{t("Loading…")}</Text>
          : list.more()
          ? <Button small id="people-more" label={t("Show more")} press={list.load} />
          : null}
      </View>
    </Page>
  );
}

/** The head of a person's or a work's page. */
function Head(p: {
  eyebrow: string;
  title: string;
  note: string;
  mark: string;
  round?: boolean;
  children: JSX.Element;
}) {
  const size = () => compact() ? 84 : 132;
  return (
    <View
      style={[row, {
        gap: compact() ? 16 : 28,
        paddingHorizontal: inset(),
        paddingTop: compact() ? 22 : 34,
        alignItems: "center",
      }]}
    >
      <View
        style={[center, {
          width: size(),
          height: size(),
          borderRadius: p.round ? radius.round : radius.card,
          borderCurve: curve(),
          backgroundColor: ink.raised,
          borderWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Text style={[type.display, { fontSize: compact() ? 26 : 40, color: ink.accent }]}>
          {p.mark}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 10, alignItems: "flex-start" }}>
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(p.eyebrow)}</Text>
        <Text role="header" style={compact() ? type.section : type.display}>{p.title}</Text>
        <Text style={type.meta}>{p.note}</Text>
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>{p.children}</View>
      </View>
    </View>
  );
}

function Waiting(p: { problem: string; retry: () => void }) {
  return (
    <Page>
      {p.problem
        ? (
          <Notice
            text={p.problem}
            action={<Retry small label={t("Try again")} press={p.retry} />}
          />
        )
        : <Text style={type.body}>{t("Loading…")}</Text>}
    </Page>
  );
}

export function PersonPage(p: { person: string }) {
  const role = signal<MusicRole | undefined>(undefined);
  const owned = signal<Artist>();
  const albums = signal<{ artist: Artist; album: Album }[]>([]);
  const songs = usePages<Playable, Awaited<ReturnType<typeof readPerson>>>({
    ask: () => p.person + "\n" + (role() ?? ""),
    read: (offset) => readPerson(p.person, untracked(role), offset),
    // Every answer names the albums; only the first one of a role needs them.
    rows: async (answer, fresh) => {
      const [tracks, releases, artist] = await Promise.all([
        resolveTracks(answer.track_ids),
        fresh ? resolveAlbums(answer.album_ids) : undefined,
        fresh && answer.artist_id ? hydrate([answer.artist_id]) : undefined,
      ]);
      if (releases) albums.set(releases);
      if (artist) {
        owned.set(
          artist.titlesOn("results").find((entry): entry is Artist => entry.kind === "artist"),
        );
      }
      return tracks;
    },
  });
  const person = songs.first;
  const ready = computed(() => !!person());
  const label = (r: MusicRole) => roles()[r][0];
  const play = (mixed: boolean) => {
    const source = queueSourceForPage(person()?.name ?? "");
    void playFrom(
      "person",
      () => songs.more() ? personTracks(p.person, untracked(role)) : Promise.resolve(songs.rows()),
      mixed ? (items) => shuffle(items, source) : source,
    );
  };
  /** Known for one role. Someone with several has tracks that count for more than one. */
  const tracks = computed(() => {
    const all = person()?.roles ?? [];
    const one = role() ? all.find((r) => r.role === role()) : all.length === 1 ? all[0] : undefined;
    return one?.tracks ?? (songs.more() ? 0 : songs.rows().length);
  });
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View style={{ flex: 1 }}>
      {ready()
        ? (
          <Page flush id="music-person" restoreAfterLayout>
            <Head
              round
              eyebrow={person()!.roles.map((r) => label(r.role)).join("  ·  ")}
              title={person()!.name}
              note={[
                albums().length
                  ? plural([albums().length, count(albums().length)], "{n} album", "{n} albums")
                  : "",
                tracks() ? plural([tracks(), count(tracks())], "{n} song", "{n} songs") : "",
              ].filter(Boolean).join("  ·  ")}
              mark={initials(person()!.name)}
            >
              <Button
                primary
                small={compact()}
                icon="play"
                id="person-play"
                label={t("Play")}
                disabled={!songs.rows().length}
                press={() => play(false)}
              />
              <Button
                small={compact()}
                icon="shuffle"
                label={t("Shuffle")}
                disabled={!songs.rows().length}
                press={() => play(true)}
              />
              {owned()
                ? (
                  <Button
                    small={compact()}
                    icon="user"
                    id="person-artist"
                    label={t("Artist page")}
                    press={() => openTitle(owned()!)}
                  />
                )
                : null}
            </Head>
            {person()!.roles.length > 1
              ? (
                <View style={{ paddingHorizontal: inset() - 5, paddingTop: 22 }}>
                  <FilterBar
                    items={[t("Everything"), ...person()!.roles.map((r) => label(r.role))]}
                    keys={["", ...person()!.roles.map((r) => r.role)]}
                    active={role() ?? ""}
                    choose={(key) => role.set(key ? key as MusicRole : undefined)}
                  />
                </View>
              )
              : null}
            {albums().length
              ? (
                <View style={{ paddingTop: 24 }}>
                  <Rail
                    mono
                    id="person-albums"
                    title={t("Albums")}
                    note={String(albums().length)}
                    items={albums()}
                    itemWidth={cardWidth(mainWidth(), true)}
                    keyOf={(entry) => entry.album.id}
                    cell={(entry) => (
                      <AlbumCard
                        album={entry.album}
                        artist={entry.artist}
                        credits
                      />
                    )}
                  />
                </View>
              )
              : null}
            <View style={{ paddingTop: 26, gap: 14 }}>
              {songs.rows().length
                ? (
                  <Section mono title={t("Songs")}>
                    <View>
                      <Tracks showArt items={songs.rows()} />
                    </View>
                  </Section>
                )
                : null}
              <View style={{ paddingHorizontal: inset(), alignItems: "flex-start" }}>
                {songs.problem()
                  ? (
                    <Notice
                      text={songs.problem()}
                      action={<Retry small label={t("Try again")} press={songs.load} />}
                    />
                  )
                  : songs.loading()
                  ? <Text style={type.meta}>{t("Loading songs…")}</Text>
                  : songs.more()
                  ? <Button small label={t("Show more")} press={songs.load} />
                  : null}
              </View>
            </View>
          </Page>
        )
        : <Waiting problem={songs.problem()} retry={songs.load} />}
    </View>
  );
}

export function WorkPage(p: { work: string }) {
  const answer = useAnswer(() => p.work, async () => {
    const work = await readWork(p.work);
    const ids = work.recordings.flatMap((r) => r.tracks.map((entry) => entry.id));
    const [releases, tracks] = await Promise.all([
      resolveAlbums(work.recordings.map((r) => r.album_id)),
      resolveTracks(ids),
    ]);
    const byTrack = new Map(tracks.map((entry) => [trackId(entry), entry]));
    return {
      work,
      recordings: work.recordings.flatMap((r) => {
        const release = releases.find((item) => item.album.id === r.album_id);
        const items = r.tracks.flatMap((entry) => byTrack.get(entry.id) ?? []);
        return release && items.length
          ? [{
            ...release,
            items,
            // A movement's own name says more than a title that repeats the work.
            notes: Object.fromEntries(
              r.tracks.map((
                entry,
              ) => [
                entry.id,
                [
                  entry.number ? t("Movement {number}", { number: entry.number }) : "",
                  entry.movement,
                ].filter(Boolean)
                  .join("  ·  "),
              ]),
            ),
          }]
          : [];
      }),
    };
  });
  const ready = computed(() => !!answer.value());
  const work = () => answer.value()!.work;
  const recordings = () => answer.value()!.recordings;
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View style={{ flex: 1 }}>
      {ready()
        ? (
          <Page flush id="music-work" restoreAfterLayout>
            <Head
              eyebrow={tx("a composition", "Work")}
              title={work().title}
              note={plural(
                [recordings().length, count(recordings().length)],
                "{n} recording in your library",
                "{n} recordings in your library",
              )}
              mark={initials(work().composers[0]?.name ?? work().title)}
            >
              <Each of={work().composers} key={(c) => c.key}>
                {(composer) => (
                  <Button
                    small={compact()}
                    icon="user"
                    id={"work-composer-" + composer().key}
                    label={composer().name}
                    press={() => openSection("Music", personArea(composer().key))}
                  />
                )}
              </Each>
            </Head>
            <View style={{ gap: 30, paddingTop: 30 }}>
              <Each of={recordings()} key={(r) => r.album.id}>
                {(r) => (
                  <Section
                    mono
                    title={r().album.title}
                    note={[r().artist.title, r().album.year, compact() ? "" : r().album.quality]
                      .filter(Boolean)
                      .join("  ·  ")}
                    extra={
                      <View style={[row, { gap: 8 }]}>
                        <Button
                          small
                          icon="play"
                          id={"work-play-" + r().album.id}
                          label={t("Play")}
                          press={() =>
                            start(r().items, 0, true, { source: queueSourceForPage(work().title) })}
                        />
                        {compact()
                          ? (
                            <Circle
                              icon="right"
                              label={t("Open {title}", { title: r().album.title })}
                              press={() => openAlbum(r().artist, r().album)}
                            />
                          )
                          : (
                            <Button
                              small
                              quiet
                              label={t("Open album")}
                              press={() => openAlbum(r().artist, r().album)}
                            />
                          )}
                      </View>
                    }
                  >
                    <View>
                      <Tracks items={r().items} notes={r().notes} />
                    </View>
                  </Section>
                )}
              </Each>
            </View>
          </Page>
        )
        : <Waiting problem={answer.problem()} retry={answer.retry} />}
    </View>
  );
}

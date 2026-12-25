import { Clipboard, computed, effect, type JSX, List, signal, Text, untracked, View } from "nsh";
import {
  chapterQueue,
  episodeQueue,
  languageName,
  longDate,
  minutes,
  type Playable,
  time,
} from "../library";
import { failure, fixtures, sessionVersion } from "../api/client";
import { audiobooks, latest, podcasts } from "../api/catalog";
import {
  addShow,
  allEpisodes,
  ensureShows,
  episodeFinished,
  episodeHeard,
  episodeModel,
  episodePlayable,
  episodesOf,
  isServerEpisode,
  isSubscribed,
  keepPreview,
  listedPlayable,
  loadEpisodes,
  loadShowDetail,
  loadShows,
  markPlayed,
  markShowPlayed,
  podcastBrowse,
  podcastShelf,
  podcastStatus,
  previewFeed,
  previewPages,
  refreshShow,
  removeShow,
  resumeAt,
  savedShowId,
  serverShows,
  setSubscribed,
  showDetail,
  showEpisodeSearch,
  showModel,
  showRecord,
  subscribedShows,
  undoShowPlayed,
} from "../api/podcasts";
import { addressProblem, listenProblem } from "../api/radio";
import { podcastCategories, type PodcastCategory } from "../api/directory";
import type { Art, Audiobook, Podcast, PodcastEpisode } from "../model";
import {
  back,
  current,
  heard as storeHeard,
  isPlayed as storePlayed,
  openAudiobook,
  openLibrary,
  openSection,
  openTitle,
  paused,
  playing,
  position,
  positions,
  queue,
  queueIndex,
  rate,
  seek,
  selectFilter,
  setPlayed as storeSetPlayed,
  start,
  subscriptions,
  togglePause,
  toggleSubscribed,
} from "../store";
import {
  cardWidth,
  center,
  compact,
  factsWidth,
  fill,
  gap,
  headline,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  type,
  within,
} from "../theme";
import { addNext, Card } from "../components/Cards";
import { CategoryShows, DiscoverShows, SearchField, ShowSuggestions, Welcome } from "./Discover";
import { EpisodeShelf } from "./podcasts/Shelf";
import { ShowNotices } from "../components/ShowNotices";
import { newCount, newFilter } from "../api/newEpisodes";
import { ArtView, Button, Circle, Empty, Progress, Tap } from "../components/Controls";
import { type Cell, Facts, Ledger, LinkChip, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { Path, PathBar, type PathPart } from "../components/Path";
import { Icon } from "../components/Icon";
import { speedLabel } from "../components/ListeningControls";
import { FilterBar, Page, Rail } from "../components/Layout";
import { Modal } from "../components/Modal";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { notify } from "../components/Toast";
import { SeeAll } from "../components/BrowseControls";
import { confirmation, Field, Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

// Shared by the podcast and audiobook pages ---------------------------------

// A server episode keeps its place in api/podcasts.ts, which saves it to the
// server. Sample episodes and audiobook chapters keep theirs in the store.
const heard = (item: Playable) => (isServerEpisode(item) ? episodeHeard(item) : storeHeard(item));
const isPlayed = (
  item: Playable,
) => (isServerEpisode(item) ? episodeFinished(item) : storePlayed(item));
/** Marks items played or unplayed. Either way, the next play starts from the beginning. */
function setPlayed(items: Playable[], value: boolean) {
  const local = items.filter((i) => !isServerEpisode(i));
  if (local.length) storeSetPlayed(local, value);
  for (const item of items.filter(isServerEpisode)) {
    void markPlayed(item, value).catch((e) =>
      notify(
        "Could not mark " + item.title + (value ? " as played. " : " as unplayed. ") +
          listenProblem(e),
        {
          tone: "poor",
          action: { label: "Retry", run: () => setPlayed([item], value) },
        },
      )
    );
  }
}

const runtime = (items: Playable[]) =>
  minutes(Math.round(items.reduce((s, t) => s + t.duration, 0) / 60));
/** Minutes left of an item at the chosen speed. */
export const minutesLeft = (item: Playable) =>
  Math.max(1, Math.ceil((item.duration - heard(item)) / 60 / rate()));
export const started = (item: Playable) => heard(item) > 0 && !isPlayed(item);
const unplayed = (p: Podcast) => episodeQueue(p).filter((e) => !isPlayed(e));

/** What plays when a listener resumes an item: the rest of its show or book. */
export function resumeQueue(item: Playable): [Playable[], number] {
  if (item.audiobook) {
    const all = chapterQueue(item.audiobook);
    return [
      all,
      Math.max(
        0,
        all.findIndex((c) => c.id === item.id),
      ),
    ];
  }
  if (isServerEpisode(item)) {
    // Pages list the newest first; the queue goes on to the newer episodes in order.
    const list = episodesOf(item.episode.show).items;
    const at = list.findIndex((e) => e.id === item.id);
    const newer = at > 0
      ? list.slice(0, at).reverse().map((e) => episodePlayable(item.podcast!, e))
      : [];
    return [[item, ...newer.filter((e) => !isPlayed(e))], 0];
  }
  if (item.podcast) {
    const all = episodeQueue(item.podcast);
    const at = all.findIndex((e) => e.id === item.id);
    return [[item, ...all.slice(at + 1).filter((e) => !isPlayed(e))], 0];
  }
  return [[item], 0];
}
export function resume(item: Playable, fromStart = false, savedPosition?: number) {
  const [items, index] = resumeQueue(item);
  // The store starts an item at its saved place; a server episode's comes from the server.
  if (isServerEpisode(item) && playing()?.id !== item.id) {
    positions.update((all) => ({ ...all, [item.id]: savedPosition ?? resumeAt(item) }));
  }
  start(items, index, fromStart);
}

const categoryArea = "category:";
/** The server's Podcasts tab: its pages, the followed shows, and the categories. */
function serverGroups(): SideGroup[] {
  return [
    { links: [{ name: "Overview", icon: "home" }] },
    {
      heading: "My podcasts",
      icon: "podcast",
      page: true,
      links: subscribedShows().map((p) => ({
        name: p.title,
        id: "side-" + p.id,
        cover: p.cover || undefined,
        note: p.publisher,
      })),
    },
    {
      links: [
        { name: "New episodes", icon: "calendar", count: newCount() ?? podcastBrowse()?.unplayed },
        { name: "In progress", icon: "restart", count: podcastBrowse()?.in_progress },
        { name: "Discover", icon: "globe" },
      ],
    },
    {
      heading: "Categories",
      links: podcastCategories.map((c) => ({ name: c.label, key: categoryArea + c.id })),
    },
  ];
}
function groups(audiobookCount?: number): SideGroup[] {
  if (!fixtures()) {
    return [{
      links: [
        { name: "Overview", icon: "home" },
        { name: "Audiobooks", icon: "headphones", count: audiobookCount },
      ],
    }];
  }
  const mine = podcasts().filter((p) => subscriptions().includes(p.id));
  const shows = podcasts().length > 0;
  return [
    {
      links: [
        { name: "Overview", icon: "home" },
        ...(shows ? [{ name: "Shows", icon: "podcast" as const, count: podcasts().length }] : []),
        { name: "Audiobooks", icon: "headphones", count: audiobooks().length },
      ],
    },
    ...(shows
      ? [
        {
          heading: "Subscriptions",
          links: mine.map((p) => {
            const left = unplayed(p).length;
            return {
              name: p.title,
              id: "side-" + p.id,
              cover: p.cover,
              note: left ? left + " unplayed" : "Up to date",
            };
          }),
        },
      ]
      : []),
  ];
}
/** The Add podcast dialog is open. */
const adding = signal(false);

/**
 * The Podcasts tab: its sidebar around shows, audiobooks, and their pages.
 * A server keeps audiobooks under Books and its own podcasts here.
 */
export function ListenFrame(
  p: {
    active: string;
    art?: Art;
    children: JSX.Element;
    audiobookCount?: number;
    libraryId?: string;
  },
) {
  if (!untracked(fixtures) && untracked(current).tab === "Podcasts") {
    return (
      <Sidebar
        tab="Podcasts"
        active={p.active}
        art={p.art}
        groups={serverGroups()}
        onSelect={(name, id) => {
          // The narrow layout's filter bar names the show without its link ID.
          const show = serverShows().find((s) => (id ? "side-" + s.id === id : s.title === name));
          if (show) openTitle(show);
          else openSection("Podcasts", name === "Overview" ? "" : name);
        }}
      >
        {p.children}
        {adding() ? <AddPodcast close={() => adding.set(false)} /> : null}
      </Sidebar>
    );
  }
  return (
    <Sidebar
      tab={fixtures() ? "Podcasts" : "Books"}
      active={p.active}
      art={p.art}
      groups={groups(p.audiobookCount)}
      onSelect={(name) => {
        if (!fixtures()) {
          return name === "Audiobooks"
            ? openLibrary({ group: "audiobooks", library_id: p.libraryId })
            : openSection("Books", p.libraryId ? "dashboard:" + p.libraryId : "");
        }
        const show = podcasts().find((s) => s.title === name);
        if (show) openTitle(show);
        else openSection("Podcasts", name === "Overview" ? "" : name);
      }}
    >
      {p.children}
    </Sidebar>
  );
}

function Tag(p: { text: string; color?: string }) {
  return (
    <Text
      style={[
        type.mono,
        {
          fontSize: 9.5,
          letterSpacing: 0.8,
          color: p.color ?? ink.muted,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: 4,
          borderWidth: 1,
          borderColor: ink.rule,
        },
      ]}
    >
      {p.text}
    </Text>
  );
}

/**
 * One podcast episode or audiobook chapter: its place, played state,
 * progress, and actions. Episodes with notes or chapters expand in place.
 */
export function EpisodeRow(p: {
  item: Playable;
  number: number;
  play: () => void;
  markPlayed?: (finished: boolean) => void;
  showArt?: boolean;
  description?: string;
  date?: string;
  /** Offer Play next also in a narrow window. */
  keepNext?: boolean;
}) {
  const open = signal(false);
  const active = () => playing()?.id === p.item.id;
  const done = () => isPlayed(p.item);
  const partly = () => started(p.item);
  // Only an episode of a show that the account follows can be new to it.
  const followed = () => {
    const e = p.item.episode as { audio?: string; show?: string; fresh?: boolean } | undefined;
    return !e?.audio || (e.fresh ?? isSubscribed(e.show ?? ""));
  };
  // A list may recycle the row for another item: read the item each time.
  const episode = () => p.item.episode as PodcastEpisode | undefined;
  const more = () => !!(episode()?.notes || p.item.chapters?.length);
  const label = () =>
    (partly() ? "Resume " : "Play ") + p.item.title +
    (partly() ? " at " + time(heard(p.item)) : "");
  return (
    <View style={{ borderBottomWidth: 1, borderColor: ink.rule }}>
      <View style={[row, { gap: 4 }]}>
        <Tap
          id={"episode-" + p.item.id}
          label={label()}
          press={p.play}
          style={[
            row,
            {
              flex: 1,
              minWidth: 0,
              gap: 14,
              borderRadius: radius.button,
              paddingHorizontal: 12,
              minHeight: 60,
              paddingVertical: 11,
              alignItems: "flex-start",
              backgroundColor: active() ? ink.selected : ink.clear,
            },
          ]}
        >
          <View style={[center, { width: 24, height: 22 }]}>
            {active()
              ? <Icon name="music" size={17} color={ink.accent} />
              : done()
              ? <Icon name="check" size={16} color={ink.muted} />
              : p.number
              ? <Text style={[type.meta, { fontVariant: ["tabular-nums"] }]}>{p.number}</Text>
              : null}
          </View>
          {p.showArt
            ? (
              <View style={{ width: 48, height: 48 }}>
                <ArtView src={p.item.image} radius={6} />
              </View>
            )
            : null}
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Text
                style={[
                  type.title,
                  {
                    flexShrink: 1,
                    numberOfLines: 1,
                    color: active() ? ink.accent : done() ? ink.muted : ink.text,
                  },
                ]}
              >
                {p.item.title}
              </Text>
              {done() && !active() ? <Tag text="PLAYED" /> : null}
              {!done() && !partly() && !active() && p.date && followed()
                ? <Tag text="NEW" color={ink.accent} />
                : null}
            </View>
            <Text style={[type.meta, { numberOfLines: 1 }]}>
              {[
                p.showArt ? p.item.subtitle : "",
                p.date ? longDate(p.date) : "",
                minutes(Math.round(p.item.duration / 60)),
              ]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            {p.description && !compact()
              ? (
                <Text
                  style={[type.meta, { numberOfLines: 2, color: ink.secondary, lineHeight: 19 }]}
                >
                  {p.description}
                </Text>
              )
              : null}
            {partly() || (active() && !done())
              ? (
                <View style={[row, { gap: 10, marginTop: 3, maxWidth: 360 }]}>
                  <View style={{ flex: 1 }}>
                    <Progress fraction={heard(p.item) / p.item.duration} />
                  </View>
                  <Text style={[type.time, { color: ink.accent }]}>
                    {minutesLeft(p.item)} min left
                  </Text>
                </View>
              )
              : null}
          </View>
        </Tap>
        <View style={[row, { gap: 4, alignSelf: "center" }]}>
          {!compact() || p.keepNext
            ? (
              <Circle
                id={"next-" + p.item.id}
                label={"Play " + p.item.title + " next"}
                icon="playNext"
                size={17}
                color={ink.secondary}
                press={() => addNext([p.item])}
              />
            )
            : null}
          <Circle
            id={"played-" + p.item.id}
            label={done()
              ? "Mark " + p.item.title + " as unplayed"
              : "Mark " + p.item.title + " as played"}
            icon="check"
            size={17}
            selected={done()}
            color={done() ? ink.accent : ink.secondary}
            press={() => p.markPlayed ? p.markPlayed(!done()) : setPlayed([p.item], !done())}
          />
          {more()
            ? (
              <Circle
                id={"notes-" + p.item.id}
                label={(open() ? "Hide notes for " : "Show notes for ") + p.item.title}
                icon="info"
                size={17}
                selected={open()}
                color={open() ? ink.accent : ink.secondary}
                press={() => open.update((v) => !v)}
              />
            )
            : null}
        </View>
      </View>
      {open() && more()
        ? (
          <View
            style={{
              paddingLeft: compact() ? 12 : 50,
              paddingRight: 12,
              paddingBottom: 18,
              gap: 14,
            }}
          >
            {episode()?.notes
              ? (
                <View style={{ gap: 8, maxWidth: 720 }}>
                  <Text style={type.mono}>SHOW NOTES</Text>
                  <Text style={type.body}>{episode()!.notes}</Text>
                </View>
              )
              : null}
            {p.item.chapters?.length
              ? (
                <View style={{ gap: 4, maxWidth: 520 }}>
                  <Text style={[type.mono, { marginBottom: 4 }]}>
                    CHAPTERS · {p.item.chapters.length}
                  </Text>
                  <Each of={p.item.chapters}>
                    {(c, i) => (
                      <Tap
                        id={"chapter-" + p.item.id + "-" + i()}
                        label={"Play " + p.item.title + " from " + c().title}
                        press={() => {
                          if (playing()?.id !== p.item.id) p.play();
                          seek(c().start);
                        }}
                        style={[row, {
                          gap: 14,
                          minHeight: 44,
                          paddingHorizontal: 8,
                          borderRadius: radius.button,
                        }]}
                      >
                        <Text style={[type.time, { width: 44, color: ink.muted }]}>
                          {time(c().start)}
                        </Text>
                        <Text style={[type.label, { flex: 1, color: ink.secondary }]}>
                          {c().title}
                        </Text>
                        <Icon name="play" size={13} color={ink.muted} />
                      </Tap>
                    )}
                  </Each>
                </View>
              )
              : null}
            {partly()
              ? (
                <View style={{ alignItems: "flex-start" }}>
                  <Button
                    small
                    icon="restart"
                    label="Play from start"
                    press={() => resume(p.item, true)}
                  />
                </View>
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
}

/** A started episode or chapter: art, progress, and the time left. */
export function ListenCard(p: { item: Playable }) {
  const label = () => {
    if (p.item.audiobook) {
      const index = p.item.audiobook.chapters.findIndex((c) => c.id === p.item.id);
      return "CHAPTER " + (index + 1);
    }
    return p.item.episode?.number ? "EPISODE " + p.item.episode.number : "EPISODE";
  };
  return (
    <Tap
      id={"continue-" + p.item.id}
      label={"Resume " + p.item.title + " at " + time(heard(p.item))}
      press={() => resume(p.item)}
      hover={{ opacity: 0.86 }}
      style={{ gap: 10, borderRadius: radius.art }}
    >
      <View style={{ width: "100%", aspectRatio: 1, borderRadius: radius.art, overflow: "hidden" }}>
        <ArtView src={p.item.image} fallback={p.item.subtitle} />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            justifyContent: "space-between",
            padding: 11,
          }]}
        >
          <Text
            style={[
              type.mono,
              {
                alignSelf: "flex-start",
                color: ink.onArt,
                fontSize: 9.5,
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 4,
                backgroundColor: ink.badge,
              },
            ]}
          >
            {playing()?.id === p.item.id ? "PLAYING" : label()}
          </Text>
          <View style={{ gap: 9 }}>
            <View style={[row, { justifyContent: "space-between" }]}>
              <View
                style={[
                  center,
                  {
                    width: 31,
                    height: 31,
                    borderRadius: 18,
                    backgroundColor: ink.artPill,
                    borderColor: ink.track,
                    borderWidth: 1,
                  },
                ]}
              >
                <Icon name="play" size={14} />
              </View>
              <Text style={[type.time, { color: ink.onArt }]}>{minutesLeft(p.item)} min left</Text>
            </View>
            <Progress fraction={heard(p.item) / p.item.duration} />
          </View>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.item.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>{p.item.subtitle}</Text>
      </View>
    </Tap>
  );
}

export function AudiobookCard(p: { book: Audiobook; prefix: string }) {
  const chapters = chapterQueue(p.book);
  const at = () => chapters.findIndex((c) => started(c) || playing()?.id === c.id);
  const badge = () => {
    const record = latest(p.book.server);
    if (!record) {
      return at() >= 0
        ? "Chapter " + (at() + 1) + " of " + chapters.length
        : chapters.length + " chapters";
    }
    if (record.finished) return "Played";
    const total = record.total_count;
    const number = record.next?.number;
    if (number && record.watch_state === "in_progress") {
      return "Chapter " + number + (total ? " of " + total : "");
    }
    return total == null ? undefined : total + (total === 1 ? " chapter" : " chapters");
  };
  return (
    <Card
      id={p.prefix + "-" + p.book.id}
      title={p.book.title}
      subtitle={p.book.author}
      icon="headphones"
      shape="square"
      src={p.book.cover}
      badge={badge()}
      press={() => openAudiobook(p.book)}
    />
  );
}

function ShowCard(p: { show: Podcast; prefix: string }) {
  const fresh = () => (subscriptions().includes(p.show.id) ? unplayed(p.show).length : 0);
  return (
    <Card
      id={p.prefix + "-" + p.show.id}
      title={p.show.title}
      subtitle={p.show.publisher}
      shape="square"
      src={p.show.cover}
      badge={fresh()
        ? fresh() + " new"
        : subscriptions().includes(p.show.id)
        ? "Subscribed"
        : undefined}
      press={() => openTitle(p.show)}
    />
  );
}

function Grid<T>(p: { items: T[]; keyOf: (t: T) => string; cell: (t: T) => JSX.Element }) {
  const tile = () => cardWidth(mainWidth(), true);
  return (
    <View
      style={{
        paddingHorizontal: inset(),
        paddingTop: 22,
        flexDirection: "row",
        flexWrap: "wrap",
        gap: gap(),
        rowGap: 26,
      }}
    >
      <Each of={p.items} key={p.keyOf}>
        {(t) => <View style={{ width: tile() }}>{p.cell(t())}</View>}
      </Each>
    </View>
  );
}

// The Podcasts tab -----------------------------------------------------------

const everything =
  () => [...podcasts().flatMap(episodeQueue), ...audiobooks().flatMap(chapterQueue)];

function Overview() {
  const mine = computed(() => podcasts().filter((p) => subscriptions().includes(p.id)));
  // The playing item first, then the rest in library order.
  const going = computed(() => {
    const list = everything().filter((i) => started(i) || (playing()?.id === i.id && !isPlayed(i)));
    return list.sort((a, b) => Number(playing()?.id === b.id) - Number(playing()?.id === a.id));
  });
  const latest = computed(() =>
    mine()
      .flatMap((p) => episodeQueue(p).filter((e) => !isPlayed(e)))
      .sort((a, b) => (b.episode?.aired ?? "").localeCompare(a.episode?.aired ?? ""))
      .slice(0, 6)
  );
  const upNext = computed(() =>
    playing() && (playing().podcast || playing().audiobook)
      ? queue().slice(queueIndex() + 1, queueIndex() + 6)
      : []
  );
  const cells = (): Cell[] => [
    {
      label: "Subscriptions",
      value: String(mine().length),
      note: podcasts().length + " shows in library",
    },
    {
      label: "Unplayed",
      value: String(mine().reduce((n, p) => n + unplayed(p).length, 0)),
      color: ink.accent,
    },
    { label: "In progress", value: String(going().length) },
    { label: "Audiobooks", value: String(audiobooks().length), note: "LibriVox" },
    { label: "Speed", value: speedLabel(rate()), note: "Spoken audio" },
  ];
  const square = () => cardWidth(mainWidth(), true);
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 8 }}>
        <Text style={[type.mono, { color: ink.accent }]}>LIBRARY · LISTENING</Text>
        <Text style={compact() ? type.page : type.display}>Podcasts</Text>
      </View>
      <Ledger cells={cells()} />
      {going().length
        ? (
          <Rail
            title="Continue listening"
            id="continue-listening"
            note={going().length + " started"}
            items={going()}
            itemWidth={square()}
            keyOf={(i) => i.id}
            cell={(i) => <ListenCard item={i} />}
          />
        )
        : null}
      {upNext().length
        ? (
          <View style={{ marginTop: 28 }}>
            <Section title="Up next" count={upNext().length}>
              <View>
                <Each of={upNext()} key={(i) => i.id}>
                  {(i, n) => (
                    <EpisodeRow
                      item={i()}
                      number={n() + 1}
                      showArt
                      date={i().episode?.aired}
                      play={() => start(queue(), queueIndex() + 1 + n())}
                    />
                  )}
                </Each>
              </View>
            </Section>
          </View>
        )
        : null}
      {mine().length
        ? (
          <Rail
            title="Your shows"
            id="your-shows"
            note={mine().length + " subscribed"}
            more={() => openSection("Podcasts", "Shows")}
            extra={
              <SeeAll
                id="see-all-shows"
                label="shows"
                press={() => openSection("Podcasts", "Shows")}
              />
            }
            items={mine()}
            itemWidth={square()}
            keyOf={(p) => p.id}
            cell={(p) => <ShowCard show={p} prefix="show" />}
          />
        )
        : (
          <View style={{ marginTop: 28 }}>
            <Section title="Your shows" count={0}>
              <Empty
                title="No subscriptions yet"
                text="Subscribe to a podcast to follow new episodes here."
                action="Browse shows"
                press={() => openSection("Podcasts", "Shows")}
              />
            </Section>
          </View>
        )}
      <View style={{ marginTop: 28 }}>
        <Section title="Latest episodes" count={latest().length}>
          {latest().length
            ? (
              <View>
                <Each of={latest()} key={(i) => i.id}>
                  {(i, n) => (
                    <EpisodeRow
                      item={i()}
                      number={n() + 1}
                      showArt
                      date={i().episode?.aired}
                      description={i().episode?.summary}
                      play={() => resume(i())}
                    />
                  )}
                </Each>
              </View>
            )
            : (
              <View style={{ paddingVertical: 12, gap: 12, alignItems: "flex-start" }}>
                <Text style={type.body}>
                  You are up to date. New episodes from your subscriptions appear here.
                </Text>
                <Button small label="Browse shows" press={() => openSection("Podcasts", "Shows")} />
              </View>
            )}
        </Section>
      </View>
      {audiobooks().length
        ? (
          <Rail
            title="Audiobooks"
            id="audiobooks"
            note={audiobooks().length + (audiobooks().length === 1 ? " audiobook" : " audiobooks") +
              " · LibriVox"}
            more={() => openSection("Podcasts", "Audiobooks")}
            extra={
              <SeeAll
                id="see-all-audiobooks"
                label="audiobooks"
                press={() => openSection("Podcasts", "Audiobooks")}
              />
            }
            items={audiobooks()}
            itemWidth={square()}
            keyOf={(b) => b.id}
            cell={(b) => <AudiobookCard book={b} prefix="audiobook" />}
          />
        )
        : null}
    </Page>
  );
}

export function Podcasts() {
  if (!untracked(fixtures)) return <ServerPodcasts />;
  const page = untracked(current);
  const active = page.area || "Overview";
  return (
    <ListenFrame active={active} art={podcasts()[0]?.cover}>
      {active === "Shows"
        ? (
          <Page flush>
            <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
              <Text style={type.page}>Shows</Text>
              <Text style={type.mono}>
                {podcasts().length} SHOWS · {subscriptions().length} SUBSCRIBED
              </Text>
            </View>
            {podcasts().length
              ? (
                <Grid
                  items={podcasts()}
                  keyOf={(p) => p.id}
                  cell={(p) => <ShowCard show={p} prefix="show" />}
                />
              )
              : (
                <Empty
                  title="No shows yet"
                  text="Add podcast feeds to see shows here."
                  action="Back to overview"
                  press={() => openSection("Podcasts")}
                />
              )}
          </Page>
        )
        : active === "Audiobooks"
        ? (
          <Page flush>
            <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 6 }}>
              <Text style={type.page}>Audiobooks</Text>
              <Text style={type.mono}>{audiobooks().length} BOOKS · LIBRIVOX RECORDINGS</Text>
            </View>
            {audiobooks().length
              ? (
                <Grid
                  items={audiobooks()}
                  keyOf={(b) => b.id}
                  cell={(b) => <AudiobookCard book={b} prefix="audiobook" />}
                />
              )
              : (
                <Empty
                  title="No audiobooks yet"
                  text="Add an audiobook library to listen here."
                  action="Back to overview"
                  press={() => openSection("Podcasts")}
                />
              )}
          </Page>
        )
        : <Overview />}
    </ListenFrame>
  );
}

// A show ----------------------------------------------------------------------

const filters = ["All", "Unplayed", "In progress", "Played"];

/** Where a show's page is: Podcasts > the show. */
const showPath = (title: string): PathPart[] => [
  { id: "go-to-podcasts", label: "Podcasts", open: () => openSection("Podcasts") },
  { id: "go-to-show", label: title },
];

export function PodcastPage(p: { podcast: Podcast }) {
  if (!untracked(fixtures)) return <ServerShowPage podcast={p.podcast} />;
  const show = p.podcast;
  const page = untracked(current);
  const all = episodeQueue(show);
  const newest = all.slice().reverse();
  const filter = () => page.filter || "All";
  const shown = computed(() =>
    newest.filter((e) =>
      filter() === "Unplayed"
        ? !isPlayed(e)
        : filter() === "In progress"
        ? started(e)
        : filter() === "Played"
        ? isPlayed(e)
        : true
    )
  );
  const subscribed = () => subscriptions().includes(show.id);
  // The next action: resume a started episode, or the newest unplayed one.
  const next = computed(() => {
    const going = newest.find((e) => started(e) || (playing()?.id === e.id && !isPlayed(e)));
    if (going) return { item: going, resume: true };
    return { item: newest.find((e) => !isPlayed(e)) ?? newest[0], resume: false };
  });
  const here = () => playing()?.podcast?.id === show.id;
  const action = () => {
    const n = next();
    if (!n.item) return { label: "Unavailable", detail: "", icon: "play" as const };
    const now = playing();
    if (here() && !paused()) {
      return { label: "Pause", detail: "EPISODE " + now.episode!.number, icon: "pause" as const };
    }
    if (here()) {
      return {
        label: "Resume episode " + now.episode!.number,
        detail: "AT " + time(position()),
        icon: "play" as const,
      };
    }
    if (n.resume) {
      return {
        label: "Resume episode " + n.item.episode!.number,
        detail: "AT " + time(heard(n.item)),
        icon: "play" as const,
      };
    }
    return {
      label: n.item === newest[0] ? "Play latest" : "Play episode " + n.item.episode!.number,
      detail: minutes(Math.round(n.item.duration / 60)).toUpperCase(),
      icon: "play" as const,
    };
  };
  const primary = () => {
    if (!all.length) return;
    if (here()) togglePause();
    else resume(next().item);
  };
  const cells = (): Cell[] => [
    { label: "Episodes", value: String(all.length), note: all.length ? runtime(all) : undefined },
    { label: "Unplayed", value: String(all.filter((e) => !isPlayed(e)).length), color: ink.accent },
    { label: "In progress", value: String(all.filter(started).length) },
    ...(newest[0]?.episode?.aired
      ? [{ label: "Latest", value: longDate(newest[0].episode.aired), note: show.schedule }]
      : []),
    { label: "Language", value: show.language ?? "Unknown" },
  ];
  const play = (e: Playable) => resume(e);
  return (
    <ListenFrame active={subscribed() ? show.title : "Shows"} art={show.cover}>
      <CollapsingPage
        at={300}
        bar={
          <>
            <PathBar
              parts={showPath(show.title)}
              note={show.publisher}
              art={show.cover}
              shape="square"
            />
            <Button
              small
              primary
              disabled={!all.length}
              icon={action().icon}
              label={action().label}
              press={primary}
            />
          </>
        }
      >
        <View
          style={[
            row,
            {
              gap: compact() ? 17 : 33,
              paddingHorizontal: inset(),
              paddingTop: compact() ? 22 : 34,
              paddingBottom: 26,
              alignItems: "flex-start",
            },
          ]}
        >
          <View style={{ width: compact() ? 118 : 224, aspectRatio: 1 }}>
            <ArtView src={show.cover} radius={radius.card} fallback={show.title} />
          </View>
          <View style={{ gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}>
            <Path parts={showPath(show.title).slice(0, 1)} accent={ink.accent} />
            <Text style={[type.mono, within]}>
              {show.genres.join("  ·  ").toUpperCase()}
            </Text>
            <Text role="header" style={headline(show.title)}>
              {show.title}
            </Text>
            <Text style={[type.title, within, { color: ink.accent }]}>{show.publisher}</Text>
            {!compact() ? <Text style={[type.body, { maxWidth: 640 }]}>{show.summary}</Text> : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                id="show-play"
                primary
                disabled={!all.length}
                small={compact()}
                icon={action().icon}
                label={action().label}
                detail={action().detail}
                press={primary}
              />
              <Button
                id="subscribe"
                small={compact()}
                icon={subscribed() ? "check" : "plus"}
                label={subscribed() ? "Subscribed" : "Subscribe"}
                selected={subscribed()}
                press={() => toggleSubscribed(show.id)}
              />
              {all.some((e) => !isPlayed(e))
                ? (
                  <Button
                    id="mark-all"
                    small={compact()}
                    quiet
                    icon="check"
                    label="Mark all played"
                    press={() => setPlayed(all, true)}
                  />
                )
                : null}
            </View>
          </View>
        </View>
        {compact()
          ? (
            <Text style={[type.body, { paddingHorizontal: inset(), paddingBottom: 20 }]}>
              {show.summary}
            </Text>
          )
          : null}
        <Ledger cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section title="Episodes" count={shown().length}>
            <View style={{ gap: 6 }}>
              <View style={{ marginLeft: -5 }}>
                <FilterBar
                  items={filters}
                  active={filter()}
                  choose={(value) => selectFilter(value, "All")}
                />
              </View>
              {!all.length
                ? (
                  <Empty
                    title="No episodes yet"
                    text="New episodes appear here once they are added."
                    action="Browse shows"
                    press={() => openSection("Podcasts", "Shows")}
                  />
                )
                : shown().length
                ? (
                  <View>
                    <Each of={shown()} key={(e) => e.id}>
                      {(e) => (
                        <EpisodeRow
                          item={e()}
                          number={e().episode!.number}
                          date={e().episode?.aired}
                          description={e().episode?.summary}
                          play={() => play(e())}
                        />
                      )}
                    </Each>
                  </View>
                )
                : (
                  <View style={{ paddingVertical: 20, gap: 12, alignItems: "flex-start" }}>
                    <Text style={type.body}>No {filter().toLowerCase()} episodes.</Text>
                    <Button
                      small
                      label="Show all episodes"
                      press={() => selectFilter("All", "All")}
                    />
                  </View>
                )}
            </View>
          </Section>
          <Section title="About">
            <Facts
              rows={[
                ["Publisher", show.publisher],
                ["Schedule", show.schedule ?? ""],
                ["Language", show.language ?? ""],
                ["Genres", show.genres.join(", ")],
                ["Episodes", all.length + " in library  ·  " + runtime(all)],
              ]}
            />
          </Section>
        </View>
      </CollapsingPage>
    </ListenFrame>
  );
}

// A server's podcasts ------------------------------------------------------------

/** Sends a feed address (POST /v1/podcasts). The server reads the feed before it adds the show. */
function AddPodcast(p: { close: () => void }) {
  const url = signal("");
  const busy = signal(false);
  const error = signal("");
  const checked = signal(false);
  async function save() {
    if (untracked(busy)) return;
    checked.set(true);
    if (addressProblem(untracked(url))) return;
    busy.set(true);
    error.set("");
    try {
      const show = await addShow(untracked(url).trim());
      p.close();
      notify("Added " + show.title + ".", {
        tone: "good",
        action: { label: "Open", run: () => openTitle(showModel(show)) },
      });
    } catch (e) {
      error.set(listenProblem(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Add podcast"
      title="Add podcast"
      eyebrow="Podcast feed"
      closeId="close-add-podcast"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="podcast-feed"
          label="Feed address"
          value={url()}
          change={(v) => url.set(v)}
          placeholder="https://"
          autoComplete="url"
          error={checked() ? addressProblem(url()) : ""}
          hint="The show's public RSS or Atom feed. The server reads it before it adds the show."
          submit={() => void save()}
        />
        {error() ? <Notice id="add-podcast-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="add-podcast-save"
            primary
            icon="plus"
            label={busy() ? "Reading the feed…" : "Add podcast"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

const addPodcast = () => (
  <Button
    id="add-podcast"
    primary
    small={compact()}
    icon="plus"
    label="Add podcast"
    press={() => adding.set(true)}
  />
);

/** The show list while it loads or after it failed, with a retry. */
function ShowStatus() {
  return (
    <>
      {podcastStatus().error
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 18 }}>
            <Notice
              id="podcasts-error"
              tone={podcastStatus().loaded ? "fair" : "poor"}
              text={(podcastStatus().loaded
                ? "Could not refresh your podcasts. "
                : "Could not load your podcasts. ") +
                listenProblem(podcastStatus().error)}
              action={
                <Retry
                  small
                  id="podcasts-retry"
                  icon="restart"
                  label="Retry"
                  press={() => void loadShows()}
                />
              }
            />
          </View>
        )
        : !podcastStatus().loaded
        ? (
          <Text
            accessibilityState={{ busy: true }}
            style={[type.mono, {
              color: ink.accent,
              paddingHorizontal: inset(),
              paddingBottom: 18,
            }]}
          >
            LOADING PODCASTS…
          </Text>
        )
        : null}
    </>
  );
}

function ServerShowCard(p: { show: Podcast; prefix: string }) {
  return (
    <Card
      id={p.prefix + "-" + p.show.id}
      title={p.show.title}
      subtitle={p.show.publisher}
      shape="square"
      icon="podcast"
      src={p.show.cover || undefined}
      badge={isSubscribed(p.show.id) ? "Subscribed" : undefined}
      press={() => openTitle(p.show)}
    />
  );
}

function NoShows() {
  return (
    <Empty
      title="You follow no podcasts yet"
      text="Find shows to follow, or add one by its feed address."
      action="Discover podcasts"
      press={() => openSection("Podcasts", "Discover")}
    />
  );
}

function ServerOverview() {
  const mine = subscribedShows;
  const going = computed(() => podcastShelf("continuing"));
  const latest = computed(() => podcastShelf("latest"));
  // The directory follows the account's own shows, so nothing above it moves later.
  const suggest = computed(() => podcastStatus().loaded);
  const upNext = computed(() =>
    playing() && isServerEpisode(playing()) ? queue().slice(queueIndex() + 1, queueIndex() + 6) : []
  );
  const cells = (): Cell[] => [
    {
      label: "Subscriptions",
      value: String(mine().length),
      note: podcastBrowse()?.total + " shows saved",
    },
    { label: "In progress", value: String(podcastBrowse()?.in_progress ?? 0) },
    { label: "Speed", value: speedLabel(rate()), note: "Spoken audio" },
  ];
  const square = () => cardWidth(mainWidth(), true);
  return (
    <Page flush>
      <View
        style={[row, {
          paddingHorizontal: inset(),
          paddingTop: 26,
          paddingBottom: 22,
          gap: 16,
          alignItems: "flex-end",
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
          <Text style={[type.mono, { color: ink.accent }]}>LIBRARY · LISTENING</Text>
          <Text style={compact() ? type.page : type.display}>Podcasts</Text>
        </View>
        {addPodcast()}
      </View>
      <ShowStatus />
      {podcastStatus().loaded && !serverShows().length
        ? (
          <Welcome
            title="You follow no podcasts yet"
            text="Choose a show to follow it here, or add one by its feed address."
          />
        )
        : serverShows().length
        ? (
          <>
            <Ledger cells={cells()} />
            {going().length
              ? (
                <Rail
                  title="Continue listening"
                  id="continue-listening"
                  note={podcastBrowse()?.in_progress + " started"}
                  items={going()}
                  itemWidth={square()}
                  keyOf={(i) => i.id}
                  cell={(i) => <ListenCard item={i} />}
                />
              )
              : null}
            {upNext().length
              ? (
                <View style={{ marginTop: 28 }}>
                  <Section title="Up next" count={upNext().length}>
                    <View>
                      <Each
                        of={upNext()}
                        key={(i) => i.id}
                      >
                        {(i, n) => (
                          <EpisodeRow
                            item={i()}
                            number={0}
                            showArt
                            date={i().episode?.aired}
                            play={() => start(queue(), queueIndex() + 1 + n())}
                          />
                        )}
                      </Each>
                    </View>
                  </Section>
                </View>
              )
              : null}
            {mine().length
              ? (
                <Rail
                  title="Your shows"
                  id="your-shows"
                  note={mine().length + " subscribed"}
                  more={() => openSection("Podcasts", "My podcasts")}
                  extra={
                    <SeeAll
                      id="see-all-shows"
                      label="shows"
                      press={() => openSection("Podcasts", "My podcasts")}
                    />
                  }
                  items={mine()}
                  itemWidth={square()}
                  keyOf={(p) => p.id}
                  cell={(p) => <ServerShowCard show={p} prefix="show" />}
                />
              )
              : (
                <View style={{ marginTop: 28 }}>
                  <Section title="Your shows" count={0}>
                    <Empty
                      title="No subscriptions"
                      text="Subscribe to a show to follow its new episodes here."
                      action="Browse shows"
                      press={() => openSection("Podcasts", "My podcasts")}
                    />
                  </Section>
                </View>
              )}
            {mine().length
              ? (
                <View style={{ marginTop: 28 }}>
                  <Section title="Latest episodes" count={podcastBrowse()?.unplayed}>
                    {latest().length
                      ? (
                        <View>
                          <Each
                            of={latest()}
                            key={(i) => i.id}
                          >
                            {(i) => (
                              <EpisodeRow
                                item={i()}
                                number={0}
                                showArt
                                date={i().episode?.aired}
                                description={i().episode?.summary}
                                play={() => resume(i())}
                              />
                            )}
                          </Each>
                        </View>
                      )
                      : (
                        <View style={{ paddingVertical: 12, gap: 12, alignItems: "flex-start" }}>
                          <Text style={type.body}>
                            You are up to date. New episodes from your subscriptions appear here.
                          </Text>
                          <Button
                            small
                            label="Browse shows"
                            press={() => openSection("Podcasts", "My podcasts")}
                          />
                        </View>
                      )}
                  </Section>
                </View>
              )
              : null}
          </>
        )
        : null}
      {suggest() ? <ShowSuggestions /> : null}
    </Page>
  );
}

/** New episodes and In progress: the server's short lists over all followed shows. */
function ShelfPage(p: { shelf: "latest" | "continuing" }) {
  const latest = p.shelf === "latest";
  // A server that counts the new episodes also lists them; an older one lists the unplayed.
  const fresh = untracked(newCount) !== undefined ? newFilter : "unplayed";
  const list = allEpisodes(latest ? fresh : "in_progress");
  const items = computed(() => list.items().map(listedPlayable));
  const page = untracked(current);
  const searching = () => !!list.query().q.trim();
  // What is new or started changed, such as after marking one: read the list again.
  if (page.query) list.set({ q: page.query });
  else list.ensure();
  let known = untracked(podcastBrowse);
  effect(() => {
    const now = podcastBrowse();
    if (known && now && now !== known) untracked(list.submit);
    known = now ?? known;
  });
  const change = (q: string) => {
    page.query = q;
    list.set({ q }, true);
  };
  return (
    <EpisodeShelf
      title={latest ? "New episodes" : "In progress"}
      note={list.total() === undefined
        ? ""
        : list.total() + (list.total() === 1 ? " EPISODE" : " EPISODES")}
      items={items}
      loaded={list.loaded()}
      loading={list.loading()}
      error={list.error()}
      retry={list.retry}
      more={list.hasMore() ? list.more : undefined}
      searching={searching()}
      clear={() => change("")}
      search={
        <View style={[row, { paddingBottom: 6 }]}>
          <SearchField
            id="episode-search"
            label="Search episodes"
            value={list.query().q}
            change={change}
            submit={list.submit}
          />
        </View>
      }
      status={<ShowStatus />}
      emptyTitle={latest ? "No new episodes" : "Nothing in progress"}
      emptyText={latest
        ? "New episodes of the shows you follow appear here."
        : "Episodes that you started appear here."}
      emptyAction={latest ? "Discover podcasts" : "See new episodes"}
      emptyPress={() => openSection("Podcasts", latest ? "Discover" : "New episodes")}
      row={(i) => (
        <EpisodeRow
          item={i()}
          number={0}
          showArt
          keepNext
          date={i().episode?.aired}
          description={i().episode?.summary}
          play={() => resume(i())}
        />
      )}
    />
  );
}

function ServerPodcasts() {
  const page = untracked(current);
  const active = page.area || "Overview";
  void loadShows();
  const category = active.startsWith(categoryArea)
    ? active.slice(categoryArea.length) as PodcastCategory
    : undefined;
  return (
    <ListenFrame active={active} art={serverShows()[0]?.cover || undefined}>
      {category
        ? <CategoryShows category={category} />
        : active === "New episodes"
        ? <ShelfPage shelf="latest" />
        : active === "In progress"
        ? <ShelfPage shelf="continuing" />
        : active === "Discover"
        ? <DiscoverShows />
        : active === "My podcasts"
        ? (
          <Page flush>
            <View
              style={[row, {
                paddingHorizontal: inset(),
                paddingTop: 26,
                gap: 16,
                alignItems: "flex-end",
              }]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                <Text style={type.page}>My podcasts</Text>
                <Text style={type.mono}>
                  {podcastBrowse()?.total} SHOWS · {podcastBrowse()?.subscriptions.length}
                  {" SUBSCRIBED"}
                </Text>
              </View>
              {addPodcast()}
            </View>
            <View style={{ height: 18 }} />
            <ShowStatus />
            {serverShows().length
              ? (
                <Grid
                  items={serverShows()}
                  keyOf={(p) => p.id}
                  cell={(p) => <ServerShowCard show={p} prefix="show" />}
                />
              )
              : podcastStatus().loaded
              ? <NoShows />
              : null}
          </Page>
        )
        : <ServerOverview />}
    </ListenFrame>
  );
}

/** A server show, followed or not: one page for both, chosen by what the account has saved. */
function ServerShowPage(p: { podcast: Podcast }) {
  ensureShows();
  const feed = previewFeed(p.podcast.id);
  const saved = computed(() => (feed ? savedShowId(feed) ?? "" : p.podcast.id));
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Each of={[saved()]} key={(id) => id}>
        {(id) => (id()
          ? <SavedShowPage id={id()} podcast={p.podcast} />
          : <PreviewShowPage podcast={p.podcast} />)}
      </Each>
    </View>
  );
}

const matchesEpisode = (text: string) => {
  const q = text.trim().toLowerCase();
  return (e: Playable) =>
    !q || (e.title + " " + (e.episode?.summary ?? "")).toLowerCase().includes(q);
};

/** The search box of a show's episodes. The page keeps its text for the way back. */
function episodeSearch() {
  const page = untracked(current);
  const query = signal(page.query);
  const change = (text: string) => {
    page.query = text;
    query.set(text);
  };
  const field = () => (
    <View style={[row, { paddingBottom: 6 }]}>
      <SearchField
        id="episode-search"
        label="Search episodes"
        value={query()}
        change={change}
        submit={() => {}}
      />
    </View>
  );
  return { query, change, field };
}

/**
 * The layout of a show's page: the cover and actions on top, the episodes in
 * the main column and the facts of the show at the right, or above the
 * episodes in a narrow window.
 */
function ShowLayout(p: {
  info: () => Podcast;
  next: () => string | undefined;
  action: () => { label: string; detail: string; icon: "play" | "pause" };
  canPlay: () => boolean;
  primary: () => void;
  buttons: JSX.Element;
  badge?: JSX.Element;
  cells: () => Cell[] | undefined;
  facts: () => [string, string][];
  website?: () => string | null | undefined;
  feed: () => string;
  /** The followed show whose notifications can be turned off here. */
  show?: string;
  episodes: JSX.Element;
}) {
  const wide = computed(() => mainWidth() >= 860);
  const counted = computed(() => !!p.cells());
  const site = computed(() => p.website?.() || "");
  const addressed = computed(() => !!p.feed());
  const about = (column: boolean) => (
    <Section title="About" flush={column}>
      <View style={{ gap: 18 }}>
        <Facts rows={p.facts()} />
        <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
          {site() ? <LinkChip name="Website" url={site()} /> : null}
          {addressed()
            ? (
              <Button
                id="copy-feed"
                small
                label="Copy feed address"
                press={() => void copyFeed(p.feed())}
              />
            )
            : null}
        </View>
        {p.show ? <ShowNotices show={p.show} /> : null}
      </View>
    </Section>
  );
  return (
    <CollapsingPage
      at={300}
      bar={
        <>
          <PathBar
            parts={showPath(p.info().title)}
            note={p.info().publisher}
            art={p.info().cover || undefined}
            shape="square"
          />
          <Button
            small
            primary
            disabled={!p.canPlay()}
            icon={p.action().icon}
            label={p.action().label}
            press={p.primary}
          />
        </>
      }
    >
      <View
        style={[
          row,
          {
            gap: compact() ? 17 : 33,
            paddingHorizontal: inset(),
            paddingTop: compact() ? 22 : 34,
            paddingBottom: 26,
            alignItems: "flex-start",
          },
        ]}
      >
        <View style={{ width: compact() ? 118 : 224, aspectRatio: 1 }}>
          <ArtView
            src={p.info().cover || undefined}
            radius={radius.card}
            fallbackIcon="podcast"
          />
        </View>
        <View style={{ gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}>
          <Path parts={showPath(p.info().title).slice(0, 1)} accent={ink.accent} />
          <Text role="header" style={headline(p.info().title)}>
            {p.info().title}
          </Text>
          <Text style={[type.title, within, { color: ink.accent }]}>{p.info().publisher}</Text>
          {!compact() && p.info().summary
            ? (
              <Text style={[type.body, { maxWidth: 640, numberOfLines: 6 }]}>
                {p.info().summary}
              </Text>
            )
            : null}
          {p.next() ? <Text style={[type.meta, { numberOfLines: 1 }]}>{p.next()}</Text> : null}
          {p.badge ?? null}
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Button
              id="show-play"
              primary
              disabled={!p.canPlay()}
              small={compact()}
              icon={p.action().icon}
              label={p.action().label}
              detail={p.action().detail}
              press={p.primary}
            />
            {p.buttons}
          </View>
        </View>
      </View>
      {compact() && p.info().summary
        ? (
          <Text style={[type.body, { paddingHorizontal: inset(), paddingBottom: 20 }]}>
            {p.info().summary}
          </Text>
        )
        : null}
      <View>{counted() ? <Ledger cells={p.cells()!} /> : null}</View>
      <View style={{ flexDirection: "row", alignItems: "flex-start", paddingTop: 26 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View>
            {wide() ? null : <View style={{ paddingBottom: 30 }}>{about(false)}</View>}
          </View>
          {p.episodes}
        </View>
        <View>
          {wide()
            ? <View style={{ width: factsWidth(), marginRight: inset() }}>{about(true)}</View>
            : null}
        </View>
      </View>
    </CollapsingPage>
  );
}

/** What the server read from a show's feed beyond its title and text. */
interface FeedAbout {
  categories?: string[];
  website?: string | null;
  last_checked?: string | null;
}

/** The facts that a show has, in the words of the page. */
const showFacts = (
  info: Podcast,
  about?: FeedAbout,
  extra: [string, string][] = [],
) => {
  const categories = about?.categories?.length ? about.categories : info.genres;
  return [
    ["Author", info.publisher],
    ["Language", info.language ? languageName(info.language) : ""],
    [categories.length > 1 ? "Categories" : "Category", categories.join(", ")],
    ...extra,
    ["Last checked", about?.last_checked ? longDate(about.last_checked.slice(0, 10)) : ""],
  ] as [string, string][];
};

async function copyFeed(address: string) {
  const copied = await Clipboard.writeText(address).catch(() => "failed");
  if (copied === "failed") notify("Could not copy the feed address.", { tone: "poor" });
  else notify("Feed address copied.", { tone: "good" });
}

/**
 * A saved show: its newest episodes a page at a time, loading the next
 * page as the list nears its end, with progress the server saved.
 */
function SavedShowPage(p: { id: string; podcast: Podcast }) {
  const id = p.id;
  const page = untracked(current);
  void loadShowDetail(id);
  const filter = () => page.filter || "All";
  const previous = untracked(() => episodesOf(id));
  if (!previous.loaded || previous.filter !== untracked(filter)) {
    void loadEpisodes(id, "first", untracked(filter));
  }
  const select = (value: string) => selectFilter(value, "All");
  const summary = () => showDetail(id)?.show;
  const showError = () => showDetail(id)?.error;
  const info = () => {
    const record = summary() ?? showRecord(id);
    return record ? showModel(record) : p.podcast;
  };
  const gone = () => showError()?.kind === "missing" || showError()?.kind === "forbidden";
  const shelf = () => episodesOf(id);
  const all = computed(() => shelf().items.map((e) => episodePlayable(info(), e)));
  // A branch on the list itself would mount the list again for each page.
  const any = computed(() => all().length > 0);
  const search = episodeSearch();
  const searching = () => !!search.query().trim();
  const found = showEpisodeSearch(id);
  effect(() => {
    const q = search.query().trim();
    const chosen = filter().toLowerCase().replace(" ", "_");
    if (q) untracked(() => found.set({ q, filter: chosen as "all" }, true));
  });
  const matches = computed(() =>
    found.items().map((e) => episodePlayable(info(), episodeModel(id, e)))
  );
  const shown = computed(() => (searching() ? matches() : all()));
  const subscribed = () => isSubscribed(id);
  const total = () => summary()?.total_count;
  const watched = () => summary()?.watched_count ?? 0;
  const unplayedCount = () => summary()?.unplayed_count ?? (total() ?? 0) - watched();
  const startedCount = () => summary()?.started_count ?? 0;
  const count = () => {
    if (searching()) return found.total() || undefined;
    if (!summary()) return undefined;
    if (filter() === "Unplayed") return unplayedCount();
    if (filter() === "In progress") return startedCount();
    if (filter() === "Played") return watched();
    return total();
  };
  const next = computed(() => {
    const record = summary();
    const episode = record?.next_episode;
    return episode && episode.id === record?.next
      ? {
        item: episodePlayable(info(), episodeModel(id, episode)),
        seconds: (episode.progress?.position_ms ?? 0) / 1000,
      }
      : undefined;
  });
  const playingHere = () => playing()?.podcast?.id === id && !paused();
  const action = computed(() => {
    if (playingHere()) return { label: "Pause", detail: "", icon: "pause" as const };
    const n = next();
    if (n && (summary()?.primary === "resume" || (summary()?.primary === undefined && n.seconds))) {
      return { label: "Resume", detail: "AT " + time(n.seconds), icon: "play" as const };
    }
    return {
      label: "Play",
      detail: n?.item.duration
        ? minutes(Math.max(1, Math.round(n.item.duration / 60))).toUpperCase()
        : "",
      icon: "play" as const,
    };
  });
  const primary = () => {
    if (playingHere()) {
      togglePause();
      return;
    }
    const n = next();
    if (!n) return;
    if (playing()?.id === n.item.id) {
      seek(n.seconds);
      togglePause();
    } else resume(n.item, false, n.seconds);
  };
  const subscribe = () => {
    const on = !subscribed();
    void setSubscribed(id, on).catch((e) =>
      notify("Could not " + (on ? "subscribe. " : "unsubscribe. ") + listenProblem(e), {
        tone: "poor",
        action: { label: "Retry", run: subscribe },
      })
    );
  };
  const refreshing = signal(false);
  const marking = signal<"played" | "unplayed" | "undo" | null>(null);
  const reportFailure = (session: number, error: unknown, text: string, retry: () => void) => {
    if (session !== untracked(sessionVersion)) return;
    const kind = failure(error).kind;
    const inaccessible = kind === "missing" || kind === "forbidden";
    if (inaccessible) void loadShowDetail(id);
    notify(text + listenProblem(error), {
      tone: "poor",
      action: inaccessible ? undefined : { label: "Retry", run: retry },
    });
  };
  const undoMarkAll = async (undo: string, session: number) => {
    if (session !== untracked(sessionVersion) || untracked(marking)) return;
    marking.set("undo");
    try {
      const result = await undoShowPlayed(id, undo);
      if (result?.skipped) notify("Some episodes were played since; they were kept");
    } catch (e) {
      reportFailure(
        session,
        e,
        "Could not undo the change. ",
        () => void undoMarkAll(undo, session),
      );
    } finally {
      marking.set(null);
    }
  };
  const markAll = async (finished: boolean, session = untracked(sessionVersion)) => {
    if (session !== untracked(sessionVersion) || untracked(marking) || untracked(refreshing)) {
      return;
    }
    const label = finished ? "played" : "unplayed";
    marking.set(label);
    try {
      const result = await markShowPlayed(id, finished);
      if (result?.changed) {
        const { changed, undo } = result;
        notify("Marked " + changed + (changed === 1 ? " episode " : " episodes ") + label + ".", {
          action: undo ? { label: "Undo", run: () => void undoMarkAll(undo, session) } : undefined,
        });
      }
    } catch (e) {
      reportFailure(
        session,
        e,
        "Could not mark all episodes as " + label + ". ",
        () => void markAll(finished, session),
      );
    } finally {
      marking.set(null);
    }
  };
  const refresh = async () => {
    if (untracked(refreshing) || untracked(marking)) return;
    refreshing.set(true);
    try {
      await refreshShow(id);
      notify("Checked " + info().title + " for new episodes.", { tone: "good" });
    } catch (e) {
      notify("Could not check for new episodes. " + listenProblem(e), {
        tone: "poor",
        action: { label: "Retry", run: () => void refresh() },
      });
    } finally {
      refreshing.set(false);
    }
  };
  // Removing deletes the episodes and their progress on the server, so it confirms first.
  const ask = confirmation();
  const remove = () =>
    ask.ask({
      title: "Remove " + info().title,
      text: "Remove " +
        info().title +
        " and your progress in its episodes? To keep your progress, unsubscribe instead. You can add the feed again later.",
      action: "Remove podcast",
      run: async () => {
        const title = info().title;
        await removeShow(id);
        back();
        notify("Removed " + title + ".");
      },
    });
  const more = () => {
    if (searching()) found.more();
    else if (!shelf().reloading) void loadEpisodes(id, "more");
  };
  const retryEpisodes = () =>
    void loadEpisodes(id, shelf().reloading ? "reload" : shelf().loaded ? "more" : "first");
  const cells = (): Cell[] => [
    { label: "Episodes", value: String(total()) },
    { label: "Unplayed", value: String(unplayedCount()), color: ink.accent },
    { label: "In progress", value: String(startedCount()) },
  ];
  const episodes = (
    <Section title="Episodes" count={count()}>
      <View style={{ gap: 6 }}>
        {showError()
          ? (
            <Notice
              id="show-progress-error"
              tone="fair"
              text={"Could not update show progress. " + listenProblem(showError())}
              action={<Retry small label="Retry" press={() => void loadShowDetail(id)} />}
            />
          )
          : null}
        {total() || any()
          ? (
            <View style={{ gap: 8 }}>
              {search.field()}
              <View style={{ marginLeft: -5 }}>
                <FilterBar items={filters} active={filter()} choose={select} />
              </View>
            </View>
          )
          : null}
        {shelf().error && !shelf().loaded
          ? (
            <Notice
              id="episodes-error"
              tone="poor"
              text={"Could not load the episodes. " + listenProblem(shelf().error)}
              action={
                <Retry
                  small
                  id="episodes-retry"
                  icon="restart"
                  label="Retry"
                  press={retryEpisodes}
                />
              }
            />
          )
          : !shelf().loaded
          ? (
            <Text
              accessibilityState={{ busy: true }}
              style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
            >
              LOADING EPISODES…
            </Text>
          )
          : !any() && filter() === "All"
          ? (
            <Empty
              title="No episodes yet"
              text="The feed lists no playable episodes. Check it again later."
              action="Check for new episodes"
              press={() => void refresh()}
            />
          )
          : (
            <>
              {searching() && found.error()
                ? (
                  <Notice
                    id="episode-search-error"
                    tone="fair"
                    text={"Could not search the episodes. " + listenProblem(found.error())}
                    action={<Retry small label="Retry" icon="restart" press={found.retry} />}
                  />
                )
                : null}
              {shown().length || (searching() && (found.loading() || found.error()))
                ? null
                : (
                  <View style={{ paddingVertical: 20, gap: 12, alignItems: "flex-start" }}>
                    <Text style={type.body}>
                      {searching()
                        ? "No episodes match your search."
                        : "No " + filter().toLowerCase() + " episodes."}
                    </Text>
                    {searching()
                      ? <Button small label="Clear search" press={() => search.change("")} />
                      : <Button small label="Show all episodes" press={() => select("All")} />}
                  </View>
                )}
              <List
                testID="episodes"
                viewport="parent"
                each={shown()}
                keyExtractor={(e) => e.id}
                estimatedItemSize={compact() ? 76 : 96}
                onLoadMore={more}
              >
                {(e) => (
                  <EpisodeRow
                    item={e()}
                    number={0}
                    keepNext
                    date={e().episode?.aired}
                    description={e().episode?.summary}
                    play={() => resume(e())}
                  />
                )}
              </List>
              {searching()
                ? (
                  <View>
                    {found.loading()
                      ? (
                        <Text
                          accessibilityState={{ busy: true }}
                          style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
                        >
                          SEARCHING…
                        </Text>
                      )
                      : null}
                  </View>
                )
                : shelf().error
                ? (
                  <Notice
                    id="episodes-more-error"
                    tone="fair"
                    text={(shelf().reloading
                      ? "Could not refresh the episodes. "
                      : "Could not load more episodes. ") + listenProblem(shelf().error)}
                    action={
                      <Retry
                        small
                        id="episodes-more-retry"
                        icon="restart"
                        label="Retry"
                        press={retryEpisodes}
                      />
                    }
                  />
                )
                : shelf().loading
                ? (
                  <Text
                    accessibilityState={{ busy: true }}
                    style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
                  >
                    {shelf().reloading ? "REFRESHING EPISODES…" : "LOADING MORE EPISODES…"}
                  </Text>
                )
                : shelf().next === null && total() !== undefined
                ? (
                  <Text style={[type.mono, { paddingVertical: 12 }]}>
                    {total() + (total() === 1 ? " EPISODE" : " EPISODES")}
                  </Text>
                )
                : null}
            </>
          )}
      </View>
    </Section>
  );
  return (
    <ListenFrame
      active={subscribed() ? info().title : "My podcasts"}
      art={info().cover || undefined}
    >
      {gone()
        ? (
          <Page>
            <Empty
              title="This show is gone"
              text="It is no longer in your podcasts. Add its feed again to follow it."
              action="Back to my podcasts"
              press={() => openSection("Podcasts", "My podcasts")}
            />
          </Page>
        )
        : (
          <ShowLayout
            info={info}
            next={() => (next() && !playingHere() ? next()!.item.title : undefined)}
            action={action}
            canPlay={() => !!next() || playingHere()}
            primary={primary}
            badge={
              <View>
                {summary()?.watch_state === "watched" ? <Tag text="ALL EPISODES PLAYED" /> : null}
              </View>
            }
            buttons={
              <>
                <Button
                  id="show-play-next"
                  small={compact()}
                  icon="playNext"
                  label="Play next"
                  disabled={!next()}
                  press={() => next() && addNext([next()!.item])}
                />
                <Button
                  id="subscribe"
                  small={compact()}
                  icon={subscribed() ? "check" : "plus"}
                  label={subscribed() ? "Subscribed" : "Subscribe"}
                  selected={subscribed()}
                  press={subscribe}
                />
                {unplayedCount() > 0
                  ? (
                    <Button
                      id="mark-all"
                      small={compact()}
                      quiet
                      icon="check"
                      label={marking() === "played" ? "Marking…" : "Mark all played"}
                      disabled={!!marking() || refreshing()}
                      press={() => void markAll(true)}
                    />
                  )
                  : null}
                {watched() > 0 || startedCount() > 0
                  ? (
                    <Button
                      id="mark-all-unplayed"
                      small={compact()}
                      quiet
                      icon="restart"
                      label={marking() === "unplayed" ? "Marking…" : "Mark all unplayed"}
                      disabled={!!marking() || refreshing()}
                      press={() => void markAll(false)}
                    />
                  )
                  : null}
                <Button
                  id="show-refresh"
                  small={compact()}
                  quiet
                  icon="restart"
                  label={refreshing() ? "Checking…" : "Check for new episodes"}
                  disabled={refreshing() || !!marking()}
                  press={() => void refresh()}
                />
                <Button
                  id="show-remove"
                  small={compact()}
                  quiet
                  disabled={!!marking()}
                  icon="close"
                  label="Remove podcast"
                  press={remove}
                />
              </>
            }
            cells={() => (summary() ? cells() : undefined)}
            facts={() => {
              const record = summary() ?? showRecord(id);
              return showFacts(info(), record);
            }}
            show={id}
            feed={() => (summary() ?? showRecord(id))?.feed_url ?? ""}
            website={() => (summary() ?? showRecord(id))?.website}
            episodes={episodes}
          />
        )}
      {ask.view()}
    </ListenFrame>
  );
}

/**
 * A show the account does not follow: its feed's episodes, read
 * without saving it. Subscribe saves it, and the page becomes the saved one.
 */
function PreviewShowPage(p: { podcast: Podcast }) {
  const url = previewFeed(p.podcast.id)!;
  const { about, episodes: feed } = previewPages(url);
  const info = computed((): Podcast => {
    const data = about();
    return {
      ...p.podcast,
      title: data?.title || p.podcast.title,
      publisher: data?.publisher || p.podcast.publisher,
      summary: data?.summary.trim() ?? "",
      cover: data?.image_url || p.podcast.cover,
      language: data?.language ?? undefined,
    };
  });
  const models = computed(() => feed.items().map((e) => episodeModel(p.podcast.id, e)));
  const all = computed(() => models().map((e) => episodePlayable(info(), e)));
  const any = computed(() => all().length > 0);
  effect(() => {
    const list = models();
    if (list.length) untracked(() => keepPreview(p.podcast.id, list));
  });
  const search = episodeSearch();
  const shown = computed(() => all().filter(matchesEpisode(search.query())));
  const searching = () => !!search.query().trim();
  // A feed has no search of its own, so a search reads the pages that are left.
  effect(() => {
    if (searching() && feed.hasMore() && !feed.loading() && !feed.error()) {
      untracked(feed.more);
    }
  });
  const playingHere = () => playing()?.podcast?.id === p.podcast.id && !paused();
  const next = computed(() => all().find((e) => started(e)) ?? all()[0]);
  const action = () => {
    if (playingHere()) return { label: "Pause", detail: "", icon: "pause" as const };
    const n = next();
    const going = !!n && started(n);
    return {
      label: going ? "Resume" : "Play",
      detail: !n
        ? ""
        : going
        ? "AT " + time(heard(n))
        : n.duration
        ? runtime([n]).toUpperCase()
        : "",
      icon: "play" as const,
    };
  };
  const primary = () => {
    if (playingHere()) return togglePause();
    const n = next();
    if (!n) return;
    if (playing()?.id === n.id) togglePause();
    else resume(n);
  };
  const busy = signal(false);
  const subscribe = async () => {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      const made = await addShow(url);
      notify("Subscribed to " + made.title + ".", { tone: "good" });
    } catch (e) {
      notify("Could not subscribe. " + listenProblem(e), {
        tone: "poor",
        action: { label: "Retry", run: () => void subscribe() },
      });
    } finally {
      busy.set(false);
    }
  };
  return (
    <ListenFrame active="Discover" art={info().cover || undefined}>
      <ShowLayout
        info={info}
        next={() => (playingHere() ? undefined : next()?.title)}
        action={action}
        canPlay={() => !!next() || playingHere()}
        primary={primary}
        buttons={
          <>
            <Button
              id="show-play-next"
              small={compact()}
              icon="playNext"
              label="Play next"
              disabled={!next()}
              press={() => next() && addNext([next()!])}
            />
            <Button
              id="subscribe"
              small={compact()}
              icon="plus"
              label={busy() ? "Reading the feed…" : "Subscribe"}
              disabled={busy()}
              press={() => void subscribe()}
            />
          </>
        }
        cells={() => undefined}
        facts={() => showFacts(info(), about(), [["Episodes", String(feed.total() || "")]])}
        feed={() => url}
        website={() => about()?.website}
        episodes={
          <Section
            title="Episodes"
            count={(searching() ? shown().length : feed.total()) || undefined}
          >
            <View testID="preview-episodes" style={{ gap: 6 }}>
              {feed.error() && !feed.loaded()
                ? (
                  <Notice
                    id="preview-error"
                    tone="poor"
                    text={"Could not read the feed. " + listenProblem(feed.error())}
                    action={
                      <Retry
                        small
                        id="preview-retry"
                        icon="restart"
                        label="Retry"
                        press={feed.retry}
                      />
                    }
                  />
                )
                : !feed.loaded()
                ? (
                  <Text
                    accessibilityState={{ busy: true }}
                    style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
                  >
                    READING THE FEED…
                  </Text>
                )
                : !any()
                ? (
                  <Empty
                    title="No episodes yet"
                    text="The feed lists no playable episodes."
                    action="Back to Discover"
                    press={() => openSection("Podcasts", "Discover")}
                  />
                )
                : (
                  <>
                    {search.field()}
                    {shown().length || feed.hasMore()
                      ? null
                      : (
                        <View style={{ paddingVertical: 20, gap: 12, alignItems: "flex-start" }}>
                          <Text style={type.body}>No episodes match your search.</Text>
                          <Button small label="Clear search" press={() => search.change("")} />
                        </View>
                      )}
                    <List
                      testID="preview-list"
                      viewport="parent"
                      each={shown()}
                      keyExtractor={(e) => e.id}
                      estimatedItemSize={compact() ? 76 : 96}
                      onLoadMore={feed.more}
                    >
                      {(e) => (
                        <EpisodeRow
                          item={e()}
                          number={0}
                          keepNext
                          date={e().episode?.aired}
                          description={e().episode?.summary}
                          play={() => resume(e())}
                        />
                      )}
                    </List>
                    {feed.error()
                      ? (
                        <Notice
                          id="preview-more-error"
                          tone="fair"
                          text={"Could not load more episodes. " + listenProblem(feed.error())}
                          action={<Retry small label="Retry" icon="restart" press={feed.retry} />}
                        />
                      )
                      : feed.loading()
                      ? (
                        <Text
                          accessibilityState={{ busy: true }}
                          style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
                        >
                          LOADING MORE EPISODES…
                        </Text>
                      )
                      : null}
                    <Text style={[type.meta, { paddingVertical: 12 }]}>
                      Subscribe to keep your place in these episodes on the server.
                    </Text>
                  </>
                )}
            </View>
          </Section>
        }
      />
    </ListenFrame>
  );
}

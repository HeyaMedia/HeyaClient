// The page of one podcast on a server, saved or only looked at.
import { computed, effect, type JSX, List, signal, Text, untracked, View } from "nsh";
import { capitals, inside, later, plural, said, t } from "../../i18n";
import { failure, sessionVersion } from "../../api/client";
import {
  addShow,
  ensureShows,
  episodeModel,
  episodePlayable,
  episodesOf,
  isSubscribed,
  keepPreview,
  loadEpisodes,
  loadShowDetail,
  markShowPlayed,
  previewFeed,
  previewPages,
  refreshShow,
  removeShow,
  savedShowId,
  setSubscribed,
  showDetail,
  showEpisodeSearch,
  showModel,
  showRecord,
  undoShowPlayed,
} from "../../api/podcasts";
import { listenProblem } from "../../api/radio";
import { addNext } from "../../components/Cards";
import { ArtView, Button, Empty } from "../../components/Controls";
import { type Cell, Facts, LinkChip, MediaFacts, Section } from "../../components/Details";
import { CollapsingPage } from "../../components/Hero";
import { FilterBar, Page } from "../../components/Layout";
import { Path, PathBar, type PathPart } from "../../components/Path";
import { Retry } from "../../components/Retry";
import { ShowNotices } from "../../components/ShowNotices";
import { copyText, notify } from "../../components/Toast";
import { languageName, longDate, minutes, type Playable, runtime, time } from "../../library";
import { type Podcast } from "../../model";
import {
  back,
  current,
  openSection,
  paused,
  playing,
  seek,
  selectFilter,
  togglePause,
} from "../../store";
import {
  compact,
  factsWidth,
  handheld,
  headline,
  ink,
  inset,
  mainWidth,
  phoneCover,
  radius,
  row,
  type,
  within,
} from "../../theme";
import { SearchField } from "../Discover";
import { confirmation, Notice } from "../admin/parts";
import { EpisodeRow, Tag } from "./Cards";
import { ListenFrame } from "./Frame";
import { heard, resume, started } from "./play";

export const filters = [
  later("All"),
  later("Unplayed"),
  later("In progress"),
  later("Played"),
];

/** Where a show's page is: Podcasts > the show. */
const showPath = (title: string): PathPart[] => [
  { id: "go-to-podcasts", label: t("Podcasts"), open: () => openSection("Podcasts") },
  { id: "go-to-show", label: title },
];

/** A server show, followed or not: one page for both, chosen by what the account has saved. */
export function ServerShowPage(p: { podcast: Podcast }) {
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
        label={t("Search episodes")}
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
    <Section title={t("About")} flush={column}>
      <View style={{ gap: 18 }}>
        <Facts rows={p.facts()} />
        <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
          {site() ? <LinkChip name={t("Website")} url={site()} /> : null}
          {addressed()
            ? (
              <Button
                id="copy-feed"
                small
                label={t("Copy feed address")}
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
      tone={[p.info().cover]}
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
            ...(handheld() && { flexDirection: "column", alignItems: "center" }),
          },
        ]}
      >
        <View style={{ width: handheld() ? phoneCover() : compact() ? 118 : 224, aspectRatio: 1 }}>
          <ArtView
            src={p.info().cover || undefined}
            radius={radius.card}
            fallbackIcon="podcast"
          />
        </View>
        <View
          style={handheld()
            ? { gap: 10, width: "100%", alignItems: "center" }
            : { gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}
        >
          <Path parts={showPath(p.info().title).slice(0, 1)} />
          <Text
            role="header"
            style={[headline(p.info().title), { textAlign: handheld() ? "center" : undefined }]}
          >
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
          <View
            style={[row, {
              gap: 10,
              flexWrap: "wrap",
              justifyContent: handheld() ? "center" : undefined,
            }]}
          >
            <Button
              id="show-play"
              primary
              wide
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
      <View>{counted() ? <MediaFacts cells={p.cells()!} /> : null}</View>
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
    [t("Author"), info.publisher],
    [t("Language"), info.language ? languageName(info.language) : ""],
    [categories.length > 1 ? t("Categories") : t("Category"), categories.join(", ")],
    ...extra,
    [t("Last checked"), about?.last_checked ? longDate(about.last_checked.slice(0, 10)) : ""],
  ] as [string, string][];
};

const copyFeed = (address: string) =>
  copyText(address, t("Feed address copied."), t("Could not copy the feed address."));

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
    const chosen = inside(said(filter())).replace(" ", "_");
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
    if (playingHere()) return { label: t("Pause"), detail: "", icon: "pause" as const };
    const n = next();
    if (n && (summary()?.primary === "resume" || (summary()?.primary === undefined && n.seconds))) {
      return {
        label: t("Resume"),
        detail: capitals(t("At {seconds}", { seconds: time(n.seconds) })),
        icon: "play" as const,
      };
    }
    return {
      label: t("Play"),
      detail: n?.item.duration
        ? capitals(minutes(Math.max(1, Math.round(n.item.duration / 60))))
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
      notify(
        on
          ? t("Could not subscribe. {listenProblem}", { listenProblem: listenProblem(e) })
          : t("Could not unsubscribe. {listenProblem}", { listenProblem: listenProblem(e) }),
        {
          tone: "poor",
          action: { label: t("Retry"), run: subscribe },
        },
      )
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
      action: inaccessible ? undefined : { label: t("Retry"), run: retry },
    });
  };
  const undoMarkAll = async (undo: string, session: number) => {
    if (session !== untracked(sessionVersion) || untracked(marking)) return;
    marking.set("undo");
    try {
      const result = await undoShowPlayed(id, undo);
      if (result?.skipped) notify(t("Some episodes were played since; they were kept"));
    } catch (e) {
      reportFailure(
        session,
        e,
        t("Could not undo the change.") + " ",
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
        notify(
          finished
            ? plural(changed, "Marked {n} episode played.", "Marked {n} episodes played.")
            : plural(changed, "Marked {n} episode unplayed.", "Marked {n} episodes unplayed."),
          {
            action: undo
              ? { label: t("Undo"), run: () => void undoMarkAll(undo, session) }
              : undefined,
          },
        );
      }
    } catch (e) {
      reportFailure(
        session,
        e,
        (finished
          ? t("Could not mark all episodes as played.")
          : t("Could not mark all episodes as unplayed.")) + " ",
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
      notify(t("Checked {title} for new episodes.", { title: info().title }), { tone: "good" });
    } catch (e) {
      notify(
        t("Could not check for new episodes. {listenProblem}", { listenProblem: listenProblem(e) }),
        {
          tone: "poor",
          action: { label: t("Retry"), run: () => void refresh() },
        },
      );
    } finally {
      refreshing.set(false);
    }
  };
  // Removing deletes the episodes and their progress on the server, so it confirms first.
  const ask = confirmation();
  const remove = () =>
    ask.ask({
      title: t("Remove {title}", { title: info().title }),
      text: t(
        "Remove {title} and your progress in its episodes? To keep your progress, unsubscribe instead. You can add the feed again later.",
        { title: info().title },
      ),
      action: t("Remove podcast"),
      run: async () => {
        const title = info().title;
        await removeShow(id);
        back();
        notify(t("Removed {title}.", { title }));
      },
    });
  const more = () => {
    if (searching()) found.more();
    else if (!shelf().reloading) void loadEpisodes(id, "more");
  };
  const retryEpisodes = () =>
    void loadEpisodes(id, shelf().reloading ? "reload" : shelf().loaded ? "more" : "first");
  const cells = (): Cell[] => [
    { label: t("Episodes"), value: String(total()) },
    { label: t("Unplayed"), value: String(unplayedCount()), color: ink.accent },
    { label: t("In progress"), value: String(startedCount()) },
  ];
  const episodes = (
    <Section title={t("Episodes")} count={count()}>
      <View style={{ gap: 6 }}>
        {showError()
          ? (
            <Notice
              id="show-progress-error"
              tone="fair"
              text={t("Could not update show progress. {showError}", {
                showError: listenProblem(showError()),
              })}
              action={<Retry small label={t("Retry")} press={() => void loadShowDetail(id)} />}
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
              text={t("Could not load the episodes. {error}", {
                error: listenProblem(shelf().error),
              })}
              action={
                <Retry
                  small
                  id="episodes-retry"
                  icon="restart"
                  label={t("Retry")}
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
              {capitals(t("Loading episodes…"))}
            </Text>
          )
          : !any() && filter() === "All"
          ? (
            <Empty
              title={t("No episodes yet")}
              text={t("The feed lists no playable episodes. Check it again later.")}
              action={t("Check for new episodes")}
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
                    text={t("Could not search the episodes. {error}", {
                      error: listenProblem(found.error()),
                    })}
                    action={<Retry small label={t("Retry")} icon="restart" press={found.retry} />}
                  />
                )
                : null}
              {shown().length || (searching() && (found.loading() || found.error()))
                ? null
                : (
                  <View style={{ paddingVertical: 20, gap: 12, alignItems: "flex-start" }}>
                    <Text style={type.body}>
                      {searching()
                        ? t("No episodes match your search.")
                        : t("No {filter} episodes.", { filter: inside(said(filter())) })}
                    </Text>
                    {searching()
                      ? <Button small label={t("Clear search")} press={() => search.change("")} />
                      : <Button small label={t("Show all episodes")} press={() => select("All")} />}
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
                          {capitals(t("Searching…"))}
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
                    text={shelf().reloading
                      ? t("Could not refresh the episodes. {error}", {
                        error: listenProblem(shelf().error),
                      })
                      : t("Could not load more episodes. {error}", {
                        error: listenProblem(shelf().error),
                      })}
                    action={
                      <Retry
                        small
                        id="episodes-more-retry"
                        icon="restart"
                        label={t("Retry")}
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
                    {shelf().reloading
                      ? capitals(t("Refreshing episodes…"))
                      : capitals(t("Loading more episodes…"))}
                  </Text>
                )
                : shelf().next === null && total() !== undefined
                ? (
                  <Text style={[type.mono, { paddingVertical: 12 }]}>
                    {capitals(plural(total() ?? 0, "{n} episode", "{n} episodes"))}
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
              title={t("This show is gone")}
              text={t("It is no longer in your podcasts. Add its feed again to follow it.")}
              action={t("Back to my podcasts")}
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
                {summary()?.watch_state === "watched"
                  ? <Tag text={capitals(t("All episodes played"))} />
                  : null}
              </View>
            }
            buttons={
              <>
                <Button
                  id="show-play-next"
                  small={compact()}
                  icon="playNext"
                  label={t("Play next")}
                  disabled={!next()}
                  press={() => next() && addNext([next()!.item])}
                />
                <Button
                  id="subscribe"
                  small={compact()}
                  icon={subscribed() ? "check" : "plus"}
                  label={subscribed() ? t("Subscribed") : t("Subscribe")}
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
                      label={marking() === "played" ? t("Marking…") : t("Mark all played")}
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
                      label={marking() === "unplayed" ? t("Marking…") : t("Mark all unplayed")}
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
                  label={refreshing() ? t("Checking…") : t("Check for new episodes")}
                  disabled={refreshing() || !!marking()}
                  press={() => void refresh()}
                />
                <Button
                  id="show-remove"
                  small={compact()}
                  quiet
                  disabled={!!marking()}
                  icon="close"
                  label={t("Remove podcast")}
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
    if (playingHere()) return { label: t("Pause"), detail: "", icon: "pause" as const };
    const n = next();
    const going = !!n && started(n);
    return {
      label: going ? t("Resume") : t("Play"),
      detail: !n
        ? ""
        : going
        ? capitals(t("At {heard}", { heard: time(heard(n)) }))
        : n.duration
        ? capitals(runtime([n]))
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
      notify(t("Subscribed to {title}.", { title: made.title }), { tone: "good" });
    } catch (e) {
      notify(t("Could not subscribe. {listenProblem}", { listenProblem: listenProblem(e) }), {
        tone: "poor",
        action: { label: t("Retry"), run: () => void subscribe() },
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
              label={t("Play next")}
              disabled={!next()}
              press={() => next() && addNext([next()!])}
            />
            <Button
              id="subscribe"
              small={compact()}
              icon="plus"
              label={busy() ? t("Reading the feed…") : t("Subscribe")}
              disabled={busy()}
              press={() => void subscribe()}
            />
          </>
        }
        cells={() => undefined}
        facts={() => showFacts(info(), about(), [[t("Episodes"), String(feed.total() || "")]])}
        feed={() => url}
        website={() => about()?.website}
        episodes={
          <Section
            title={t("Episodes")}
            count={(searching() ? shown().length : feed.total()) || undefined}
          >
            <View testID="preview-episodes" style={{ gap: 6 }}>
              {feed.error() && !feed.loaded()
                ? (
                  <Notice
                    id="preview-error"
                    tone="poor"
                    text={t("Could not read the feed. {error}", {
                      error: listenProblem(feed.error()),
                    })}
                    action={
                      <Retry
                        small
                        id="preview-retry"
                        icon="restart"
                        label={t("Retry")}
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
                    {capitals(t("Reading the feed…"))}
                  </Text>
                )
                : !any()
                ? (
                  <Empty
                    title={t("No episodes yet")}
                    text={t("The feed lists no playable episodes.")}
                    action={t("Back to Discover")}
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
                          <Text style={type.body}>{t("No episodes match your search.")}</Text>
                          <Button small label={t("Clear search")} press={() => search.change("")} />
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
                          text={t("Could not load more episodes. {error}", {
                            error: listenProblem(feed.error()),
                          })}
                          action={
                            <Retry small label={t("Retry")} icon="restart" press={feed.retry} />
                          }
                        />
                      )
                      : feed.loading()
                      ? (
                        <Text
                          accessibilityState={{ busy: true }}
                          style={[type.mono, { color: ink.accent, paddingVertical: 12 }]}
                        >
                          {capitals(t("Loading more episodes…"))}
                        </Text>
                      )
                      : null}
                    <Text style={[type.meta, { paddingVertical: 12 }]}>
                      {t("Subscribe to keep your place in these episodes on the server.")}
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

// The podcast pages of a server: the overview, its shelves and the categories.
import { computed, effect, Text, untracked, View } from "nsh";
import { type PodcastCategory } from "../../api/directory";
import { newCount, newFilter } from "../../api/newEpisodes";
import {
  allEpisodes,
  isServerEpisode,
  isSubscribed,
  listedPlayable,
  loadShows,
  podcastBrowse,
  podcastShelf,
  podcastStatus,
  serverShows,
  subscribedShows,
} from "../../api/podcasts";
import { listenProblem } from "../../api/radio";
import { SeeAll } from "../../components/BrowseControls";
import { Card } from "../../components/Cards";
import { Button, Empty } from "../../components/Controls";
import { type Cell, Ledger, Section } from "../../components/Details";
import { Page, Rail } from "../../components/Layout";
import { speedLabel } from "../../components/ListeningControls";
import { Retry } from "../../components/Retry";
import { type Podcast } from "../../model";
import {
  current,
  openSection,
  openTitle,
  playing,
  queue,
  queueIndex,
  rate,
  start,
} from "../../store";
import { cardWidth, compact, ink, inset, mainWidth, row, type } from "../../theme";
import { CategoryShows, DiscoverShows, SearchField, ShowSuggestions, Welcome } from "../Discover";
import { Notice } from "../admin/parts";
import { EpisodeRow, Grid, ListenCard } from "./Cards";
import { addPodcast, categoryArea, ListenFrame } from "./Frame";
import { EpisodeShelf } from "./Shelf";
import { resume } from "./play";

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
    if (known && now && now !== known) untracked(list.reload);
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

export function ServerPodcasts() {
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

// Shared by the podcast and audiobook pages ---------------------------------
import { computed, Text, untracked, View } from "nsh";
import { audiobooks, podcasts } from "../api/catalog";
import { fixtures } from "../api/client";
import { SeeAll } from "../components/BrowseControls";
import { ArtView, Button, Empty } from "../components/Controls";
import { type Cell, Facts, Ledger, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { FilterBar, Page, Rail } from "../components/Layout";
import { speedLabel } from "../components/ListeningControls";
import { Path, PathBar } from "../components/Path";
import { chapterQueue, episodeQueue, longDate, minutes, type Playable, time } from "../library";
import { type Podcast } from "../model";
import {
  current,
  openSection,
  paused,
  playing,
  position,
  queue,
  queueIndex,
  rate,
  selectFilter,
  start,
  subscriptions,
  togglePause,
  toggleSubscribed,
} from "../store";
import {
  cardWidth,
  compact,
  headline,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  type,
  within,
} from "../theme";
import { AudiobookCard, EpisodeRow, Grid, ListenCard, ShowCard } from "./podcasts/Cards";
import { ListenFrame } from "./podcasts/Frame";
import { ServerPodcasts } from "./podcasts/Server";
import { filters, ServerShowPage, showPath } from "./podcasts/Show";
import { heard, isPlayed, resume, runtime, setPlayed, started, unplayed } from "./podcasts/play";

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

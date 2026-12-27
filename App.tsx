import { cleanup, computed, effect, mount, platform, Text, untracked, View } from "nsh";
import { currentWindow, isAvailable, Menu, Window } from "nsh/desktop";
import { HistorySwipes } from "heya-native";
import { onLibraryChange, restored, signedIn } from "./api/client";
import { Connect } from "./pages/Connect";
import * as catalog from "./api/catalog";
import { alike } from "./api/alike";
import type { Artist } from "./model";
import { clearArtwork } from "./api/artwork";
import { forgetAnswers } from "./api/live";
import { rereadProfile } from "./api/userState";
import { pickingList } from "./components/ListButton";
import { Button, Tap } from "./components/Controls";
import { Backdrop } from "./components/Backdrop";
import { pageStart } from "./components/Sidebar";
import { Toasts } from "./components/Toast";
import { PageEnd, PageStatus } from "./components/BrowseControls";
import { onPageEnd } from "./components/Layout";
import { useBrowseRecords } from "./api/browseList";
import { followPages, pageArea } from "./shell/focus";
import { Bar, TabBar } from "./shell/Bar";
import { CommandPalette } from "./shell/CommandPalette";
import { navigationInputs } from "./shell/inputs";
import { appMenu } from "./shell/menus";
import { shownLanguage, t } from "./i18n";
import { keepLanguage, languageKnown } from "./i18n/choice";
import { keepPlace, placeKnown, playerKept } from "./shell/place";
import { KeepUpdated } from "./shell/updates";
import { Home } from "./pages/Home";
import { Library } from "./pages/Library";
import { Opening } from "./pages/Opening";
import { VideoDetail } from "./pages/Video";
import { Music } from "./pages/Music";
import { AlbumPage, ArtistPage } from "./pages/Artist";
import { Dashboard } from "./pages/Dashboard";
import { BookPage } from "./pages/Book";
import { Reader } from "./pages/Reader";
import { PodcastPage, Podcasts } from "./pages/Podcasts";
import { Radio, StationPage } from "./pages/Radio";
import { AudiobookPage } from "./pages/Audiobook";
import { Preferences } from "./pages/Preferences";
import { PersonPage } from "./pages/Person";
import { EpisodePage, SeasonPage } from "./pages/Season";
import {
  AudioBar,
  IdleBar,
  NowPlayingView,
  PlayerSidePanel,
  sidePanelWidth,
  useMusicPanel,
} from "./player/Player";
import { VideoPlayer } from "./player/VideoPlayer";
import { visualizerOpen, VisualizerView } from "./player/Visualizer";
import { RemoteBar, RemoteControl } from "./player/Remote";
import { ServerMessage } from "./player/ServerMessage";
import { remotePlayer } from "./api/players";
import { PartyConnection } from "./party/Connect";
import { PartyPlayer } from "./party/Player";
import { inParty } from "./party/state";
import { ServerAudio } from "./player/ServerAudio";
import { StationSongs } from "./api/onAir";
import { KeepRights } from "./api/rights";
import { AnalyzeSongs } from "./api/songAnalysis";
import { KeepSongs } from "./api/songStore";
import { KeepWay } from "./api/way";
import { StationSound, streamState } from "./components/ListeningControls";
import { ServerListening } from "./api/podcasts";
import { NewEpisodes } from "./api/newEpisodes";
import { DiscordPresence } from "./player/Discord";
import { MediaSession } from "./player/MediaSession";
import { SongNotices } from "./player/SongNotices";
import { SettingsKeeper } from "./pages/settings/prefs";
import { shuffleLibrary } from "./pages/music/play";
import {
  activeSection,
  audioActive,
  back,
  closeNowPlaying,
  current,
  expanded,
  forward,
  listSection,
  nowOpen,
  openingVideo,
  parked,
  playbackError,
  playbackRetry,
  resetLibrary,
  resetPreferencesForLibrary,
  type Route,
} from "./store";
import {
  barHeight,
  center,
  ink,
  inset,
  phone,
  rounding,
  row,
  stageWhile,
  standsBeside,
  type,
} from "./theme";

function Content(props: { route: Route }) {
  const r = props.route;
  if (r.page === "section" && (r.name === "Profile" || r.name === "Settings")) {
    return <Preferences profile={r.name === "Profile"} />;
  }
  return (
    <>
      {!signedIn()
        ? <Connect />
        : !catalog.ready()
        ? (
          <View style={[center, { flex: 1, gap: 16, paddingHorizontal: inset() }]}>
            <Text style={type.body}>{catalog.status().error || t("Loading your library…")}</Text>
            {catalog.status().trying
              ? <Text style={type.meta}>{t("Heya keeps trying until the server answers.")}</Text>
              : null}
            {catalog.status().error
              ? (
                <Button
                  id="catalog-retry"
                  icon="restart"
                  label={t("Retry")}
                  press={catalog.status().retry}
                />
              )
              : null}
          </View>
        )
        : <CatalogRoute route={r} />}
    </>
  );
}
const recordId = (r: Route) =>
  r.page === "album"
    ? r.album.id
    : r.page === "detail"
    ? r.title.id
    : r.page === "season"
    ? r.series.seasons[r.season]?.id
    : r.page === "episode"
    ? r.episode.id
    : r.page === "audiobook"
    ? r.book.id
    : undefined;
function CatalogRoute(props: { route: Route }) {
  const r = props.route;
  const id = recordId(r);
  // A server podcast is a listening source, not a library item.
  if (!id || (r.page === "detail" && r.title.kind === "podcast")) {
    return <LibraryContent route={r} />;
  }
  const page = untracked(current);
  // The record comes with its first children. An artist's releases past a
  // hundred, or a season's episodes past two hundred, load as the page nears
  // its end, and each page's records join the earlier ones.
  const remote = useBrowseRecords(
    () => ({ view: "detail", id, library_id: page.libraryScope }),
    page,
  );
  const context = remote.model;
  onPageEnd(page, () => {
    const detail = context()?.page?.detail;
    if (!detail || detail.sections.some((section) => section.more?.view === "detail")) {
      remote.loadMore();
    }
  });
  const fresh = computed((): Route | undefined => {
    const model = context();
    if (!model) return;
    if (r.page === "detail") {
      const title = model.all.find((subject) => subject.id === id);
      if (title) return { page: "detail", title };
    }
    if (r.page === "album") {
      const album = model.albums.find((a) => a.album.id === id);
      if (album) return { page: "album", ...album };
    }
    if (r.page === "audiobook") {
      const book = model.spoken.find((b) => b.id === id);
      if (book) return { page: "audiobook", book };
    }
    if (r.page === "season" || r.page === "episode") {
      // An episode or season can move to another series while this route is open.
      for (const series of model.tv) {
        if (r.page === "season") {
          const season = series.seasons.findIndex((s) => s.id === id);
          if (season >= 0) return { page: "season", season, series };
        } else {
          for (const season of series.seasons) {
            const episode = season.episodes.find((ep) => ep.id === id);
            if (episode) return { page: "episode", episode, series };
          }
        }
      }
    }
  });
  // The page stays while new copies of its record arrive. The book pages read
  // their record once, so they start again when it changed.
  // An open list menu or dialog on the opening page is not swept away by the swap.
  const found = computed<boolean>((before) => !!fresh() && (!!before || !pickingList()));
  const answered = computed(() => !!context() && !fresh());
  const failed = computed(() => !!remote.problem());
  const once = r.page === "audiobook" || (r.page === "detail" && r.title.kind === "book");
  const shown = computed<Route | undefined>((before) => {
    const next = fresh();
    return once && before && alike(before, next) ? before : next;
  });
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {found()
        ? (
          <Each of={[shown()!]} key={(route) => (once ? route : 0)}>
            {(route) => (
              <LibraryContent route={route()} context={context()} loadMore={remote.loadMore} />
            )}
          </Each>
        )
        : answered()
        ? <Text style={type.body}>{t("This item is no longer available.")}</Text>
        : failed()
        ? <PageStatus state={remote} />
        : <Opening route={r} state={remote} />}
      <PageEnd state={remote} />
    </View>
  );
}
function LibraryContent(
  props: { route: Route; context?: catalog.PageModel; loadMore?: () => void },
) {
  const r = props.route;
  if (r.page === "reader") return <Reader book={r.book} />;
  if (r.page === "album") {
    const route = () => props.route as Extract<Route, { page: "album" }>;
    return <AlbumPage artist={route().artist} album={route().album} />;
  }
  if (r.page === "person") return <PersonPage id={r.person} />;
  if (r.page === "season") {
    const route = () => props.route as Extract<Route, { page: "season" }>;
    return <SeasonPage series={route().series} season={route().season} loadMore={props.loadMore} />;
  }
  if (r.page === "episode") {
    const route = () => props.route as Extract<Route, { page: "episode" }>;
    return (
      <Each
        of={[route()]}
        key={({ series, episode }) => series.id + "/" + (episode.server?.parent_id ?? episode.id)}
      >
        {(entry) => <EpisodePage series={entry().series} episode={entry().episode} />}
      </Each>
    );
  }
  if (r.page === "station") return <StationPage station={r.station} />;
  if (r.page === "audiobook") return <AudiobookPage book={r.book} />;
  if (r.page === "detail") {
    const title = r.title;
    if (title.kind === "artist") {
      const artist = () => (props.route as Extract<Route, { page: "detail" }>).title as Artist;
      return <ArtistPage artist={artist()} library={props.context?.music} />;
    }
    if (title.kind === "podcast") return <PodcastPage podcast={title} />;
    if (title.kind === "book") return <BookPage book={title} />;
    const screen = () => (props.route as Extract<Route, { page: "detail" }>).title as typeof title;
    return <VideoDetail item={screen()} context={props.context} />;
  }
  switch (r.name) {
    case "Home":
      return <Home />;
    case "Music":
      return <Music />;
    case "Movies":
    case "TV":
    case "Books":
      return <Dashboard name={r.name} />;
    case "Radio":
      return <Radio />;
    case "Podcasts":
      return <Podcasts />;
    case "Profile":
    case "Settings":
      return <Preferences profile={r.name === "Profile"} />;
    default: {
      const section = listSection(untracked(current));
      return section ? <Dashboard name={section} /> : <Library name={r.name} />;
    }
  }
}
// A saved queue that only waits to be continued shows in Music, and on every page when music
// played as Heya closed.
const barOpen = computed(() =>
  audioActive() && (!parked() || playerKept() || activeSection() === "Music")
);
standsBeside(() => barOpen() ? sidePanelWidth() : 0);
const remoteOpen = computed(() => signedIn() && !!remotePlayer());
stageWhile(() => expanded() || visualizerOpen() || nowOpen());
function Shell() {
  const inputs = navigationInputs();
  useMusicPanel();
  keepPlace();
  keepLanguage();
  // macOS's menu bar, and the menus Windows and Linux show in the bar.
  if (isAvailable) {
    const win = currentWindow();
    const fullScreen = computed(() => win.state()?.mode === "fullScreen");
    effect(() => {
      shownLanguage();
      Menu.setApplicationMenu(appMenu(win, fullScreen()));
    });
  }
  // A phone-width window keeps the main sections in a tab bar at the bottom.
  const tabBar = () => phone() && placeKnown() && !expanded() && signedIn();
  // The visualizer takes the whole window, like a playing video: no bars, one set of controls.
  const visualizing = computed(() =>
    audioActive() && current().views?.["now-playing"] === "visualizer"
  );
  cleanup(onLibraryChange(resetLibrary));
  catalog.watchCatalog(() => {
    // The page, the music and the queue stay. A title that is gone says so on its own page, and a
    // song that the server refuses is skipped.
    rereadProfile();
    clearArtwork();
    forgetAnswers();
  }, () => {
    const page = current();
    return {
      key: page.key,
      id: recordId(page.route),
      home: activeSection() === "Home",
      covered: expanded(),
    };
  });
  // Settings can change what Home shows. The menus follow at once, Home when it opens.
  let lastSection = "";
  effect(() => {
    const section = activeSection();
    const left = lastSection === "Settings" && section !== "Settings";
    lastSection = section;
    if (!left || !signedIn()) return;
    queueMicrotask(() => void (section === "Home" ? catalog.refresh() : catalog.refreshMenus()));
  });
  const area = pageArea();
  followPages();
  let initial = true;
  effect(() => {
    const connected = signedIn();
    if (!restored()) return;
    if (initial) {
      initial = false;
      queueMicrotask(resetPreferencesForLibrary);
    }
    if (connected) queueMicrotask(() => void catalog.refresh());
  });
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: ink.page,
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: tabBar() ? 0 : "env(safe-area-inset-bottom)",
      }}
      {...inputs}
    >
      {!placeKnown() || !languageKnown()
        ? null
        : expanded()
        ? <VideoPlayer />
        : visualizing()
        ? <VisualizerView close={back} />
        : (
          // Another language draws the pages again. What plays goes on: it lives below.
          <Each of={[shownLanguage()]} key={(language) => language}>
            {() => (
              <View style={{ flex: 1, minHeight: 0 }}>
                <Backdrop />
                <Bar />
                <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
                  <View
                    ref={area.ref}
                    focusable={area.focusable()}
                    onBlur={area.onBlur}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <Each
                      of={[current()]}
                      key={(p) =>
                        p.route.page === "reader" && !p.views?.["now-playing"]
                          ? "reader:" + p.route.book.id
                          : p.key}
                    >
                      {(p) =>
                        nowOpen()
                          ? (
                            audioActive()
                              ? <NowPlayingView />
                              : (
                                <View style={[center, { flex: 1, gap: 12 }]}>
                                  <Text style={type.body}>{t("Nothing is playing.")}</Text>
                                  <Button
                                    id="close-now-playing"
                                    label={t("Close now playing")}
                                    press={closeNowPlaying}
                                  />
                                </View>
                              )
                          )
                          : <Content route={p().route} />}
                    </Each>
                    {openingVideo() || playbackError()
                      ? (
                        <View
                          accessibilityLiveRegion="polite"
                          style={[
                            row,
                            {
                              position: "absolute",
                              bottom: 20,
                              left: pageStart() + inset(),
                              right: inset(),
                              padding: 16,
                              borderWidth: 1,
                              borderColor: ink.rule,
                              ...rounding.button,
                              gap: 16,
                              // Solid: a message is read over lyrics and pictures too.
                              backgroundColor: ink.raised.slice(0, 7),
                            },
                          ]}
                        >
                          <Text style={[type.body, { flex: 1 }]}>
                            {playbackError() || t("Opening video…")}
                          </Text>
                          {playbackError() && playbackRetry()
                            ? (
                              // A changed file can play again after a scan: Try again takes the focus.
                              <Tap
                                depth="primary"
                                id="playback-retry"
                                label={t("Try again")}
                                press={() => playbackRetry()!()}
                                node={(node) => queueMicrotask(() => node.focus())}
                                hover={{ backgroundColor: ink.text }}
                                style={[row, center, {
                                  paddingHorizontal: 14,
                                  minHeight: 39,
                                  ...rounding.button,
                                  backgroundColor: ink.primary,
                                }]}
                              >
                                <Text style={[type.label, { color: ink.onPrimary }]}>
                                  {t("Try again")}
                                </Text>
                              </Tap>
                            )
                            : null}
                          {playbackError()
                            ? (
                              <Button
                                small
                                label={t("Dismiss")}
                                press={() => playbackError.set("")}
                              />
                            )
                            : null}
                        </View>
                      )
                      : null}
                    <Toasts />
                  </View>
                  {barOpen() ? <PlayerSidePanel /> : null}
                </View>
                {barOpen()
                  ? <AudioBar />
                  : remoteOpen()
                  ? <RemoteBar />
                  : activeSection() === "Music" && signedIn()
                  ? <IdleBar shuffle={shuffleLibrary} />
                  : null}
                {tabBar() ? <TabBar /> : null}
              </View>
            )}
          </Each>
        )}
      {platform.os === "macos" ? <HistorySwipes onBack={back} onForward={forward} /> : null}
      <StationSound />
      {signedIn()
        ? (
          <>
            <KeepRights />
            <KeepSongs />
            <KeepWay />
            <AnalyzeSongs />
            <PartyConnection />
            {inParty() ? <PartyPlayer /> : <ServerAudio />}
            <RemoteControl />
            <ServerListening />
            <NewEpisodes />
            <StationSongs sounds={() => streamState() === "playing"} />
          </>
        )
        : null}
      <MediaSession />
      <DiscordPresence />
      {isAvailable ? <SongNotices /> : null}
      <KeepUpdated />
      <SettingsKeeper />
      <CommandPalette />
      <ServerMessage />
    </View>
  );
}
function App() {
  return (
    <Window
      id="main"
      title="Heya"
      defaultSize={{ width: 1380, height: 910 }}
      minSize={{ width: 360, height: 520 }}
      titleBar={{ style: "hidden", height: barHeight }}
      closeOnEscape={false}
      restoreBounds
    >
      <Shell />
    </Window>
  );
}
mount(App);

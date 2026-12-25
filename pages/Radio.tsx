import { computed, type JSX, signal, Text, untracked, View } from "nsh";
import { stations, time } from "../library";
import type { Station } from "../model";
import { fixtures } from "../api/client";
import {
  addDirectoryStation,
  addressProblem,
  addStation,
  ensureStations,
  isFavoriteStation,
  listenProblem,
  loadStations,
  radioBrowse,
  radioStatus,
  recentStations,
  removeStation,
  restoreStation,
  savedStation,
  serverStations,
  setFavoriteStation,
  stationAction,
} from "../api/radio";
import {
  back,
  current,
  favorites,
  openSection,
  openStation,
  paused,
  playing,
  position,
  radioStreams,
  selectFilter,
  stop,
  togglePause,
  tunedIn,
  tuneIn,
} from "../store";
import {
  cardWidth,
  center,
  compact,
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
import { Card } from "../components/Cards";
import { ArtView, Button, Circle, Empty, Progress, Tap } from "../components/Controls";
import { type Cell, Facts, Ledger, LinkChip, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { Path, PathBar, type PathPart } from "../components/Path";
import { radioCountries } from "../api/directory";
import {
  directoryGroups,
  listArea,
  listTitle,
  parseArea,
  radioPath,
  showAll,
  StationListPage,
} from "./radio/Lists";
import { NameDialog, StationMenu } from "./radio/Names";
import { Icon, type SymbolName } from "../components/Icon";
import { FilterBar, Page, Rail } from "../components/Layout";
import { songOnAir } from "../api/onAir";
import { onAir, retryStream, streamState } from "../components/ListeningControls";
import { Modal } from "../components/Modal";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { notify } from "../components/Toast";
import { SeeAll } from "../components/BrowseControls";
import { confirmation, Field, Notice } from "./admin/parts";
import { DiscoverStations, StationSuggestions, Welcome } from "./Discover";
import { Retry } from "../components/Retry";

// Stations browse by three facets. Each value is a sidebar link and an
// area of the Radio tab.
const facets: {
  name: string;
  one: string;
  icon: SymbolName;
  of: (s: Station) => string | undefined;
}[] = [
  { name: "Genres", one: "Genre", icon: "music", of: (s) => s.genre },
  { name: "Countries", one: "Country", icon: "globe", of: (s) => s.country },
  { name: "Languages", one: "Language", icon: "captions", of: (s) => s.language },
];
/** The stations of this mode: the samples, or the signed-in account's own, favorites first. */
const all = () => (fixtures() ? stations : serverStations());
const values = (of: (s: Station) => string | undefined) =>
  [...new Set(all().map(of).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
const counted = (of: (s: Station) => string | undefined, value: string) =>
  all().filter((s) => of(s) === value).length;
const stationIndex = computed(() => new Map(all().map((s) => [s.id, s])));
const byId = (ids: string[]) => ids.flatMap((id) => stationIndex().get(id) ?? []);
const recentlyPlayed = () => fixtures() ? byId(tunedIn()) : recentStations();
/** Stations open their real stream: on a server always, in fixtures while the setting is on. */
const streams = () => radioStreams() || !fixtures();
/** Facets with at least one value. The server groups the genres of its stations itself. */
const shownFacets = () =>
  facets.filter((f) => (fixtures() || f !== facets[0]) && values(f.of).length);
const genres = () =>
  fixtures() ? values((s) => s.genre) : (radioBrowse()?.genres ?? []).map((g) => g.title);
const genreStations = (name: string) =>
  fixtures()
    ? stations.filter((s) => s.genre === name)
    : byId(radioBrowse()?.genres.find((g) => g.title === name)?.ids ?? []);
const favoriteIds = () => fixtures() ? favorites() : radioBrowse()?.favorites ?? [];
const stationCount = () => fixtures() ? stations.length : radioBrowse()?.total ?? 0;
const available = (s: Station) => fixtures() || (stationAction(s.id)?.listen ?? !!s.stream);

/** Adds or removes a favorite. A server saves it; a failure puts it back and offers a retry. */
function favorite(s: Station) {
  void setFavoriteStation(s, !untracked(() => isFavoriteStation(s))).catch((e) =>
    notify("Could not save the favorite. " + listenProblem(e), {
      tone: "poor",
      action: { label: "Retry", run: () => favorite(s) },
    })
  );
}
/** The Add station dialog is open. */
const adding = signal(false);

function groups(): SideGroup[] {
  return [
    {
      links: [
        { name: "Browse", icon: "home" },
        { name: "Favorites", icon: "heart", count: favoriteIds().length },
        { name: "Recently played", icon: "restart", count: recentlyPlayed().length },
        ...(fixtures() ? [] : [{ name: "Discover", icon: "globe" as const }]),
      ],
    },
    // A server's sidebar leads into the public directory; samples only have their own.
    ...(fixtures()
      ? shownFacets().map((f) => ({
        heading: f.name,
        icon: f.icon,
        links: values(f.of).map((v) => ({ name: v, id: "side-" + v, count: counted(f.of, v) })),
      }))
      : directoryGroups()),
  ];
}

export function RadioFrame(p: { active: string; art?: Station["cover"]; children: JSX.Element }) {
  return (
    <Sidebar
      tab="Radio"
      active={p.active}
      art={p.art}
      groups={groups()}
      onSelect={(name) => {
        if (!showAll(name)) openSection("Radio", name === "Browse" ? "" : name);
      }}
    >
      {p.children}
      {adding() ? <AddStation close={() => adding.set(false)} /> : null}
      <NameDialog />
    </Sidebar>
  );
}

/** Sends a station's title, public stream address, genre and description (POST /v1/radio). */
function AddStation(p: { close: () => void }) {
  const title = signal("");
  const url = signal("");
  const genre = signal("");
  const description = signal("");
  const busy = signal(false);
  const error = signal("");
  const checked = signal(false);
  const problems = () => ({
    title: !title().trim()
      ? "Enter the station's name."
      : title().trim().length > 240
      ? "Use at most 240 characters."
      : "",
    url: addressProblem(url(), true),
    genre: genre().trim().length > 120 ? "Use at most 120 characters." : "",
    description: description().trim().length > 4000 ? "Use at most 4000 characters." : "",
  });
  async function save() {
    if (untracked(busy)) return;
    checked.set(true);
    if (Object.values(untracked(problems)).some(Boolean)) return;
    busy.set(true);
    error.set("");
    try {
      const made = await addStation({
        title: untracked(title).trim(),
        stream_url: untracked(url).trim(),
        ...(untracked(genre).trim() ? { genre: untracked(genre).trim() } : {}),
        ...(untracked(description).trim() ? { description: untracked(description).trim() } : {}),
      });
      p.close();
      notify("Added " + (made?.title ?? untracked(title).trim()) + ".", { tone: "good" });
    } catch (e) {
      error.set(listenProblem(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Add station"
      title="Add station"
      eyebrow="Internet radio"
      closeId="close-add-station"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="station-title"
          label="Name"
          value={title()}
          change={(v) => title.set(v)}
          error={checked() ? problems().title : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        <Field
          id="station-url"
          label="Stream address"
          value={url()}
          change={(v) => url.set(v)}
          placeholder="https://"
          autoComplete="url"
          error={checked() ? problems().url : ""}
          hint="The public address of the audio stream, not the station's website."
          submit={() => void save()}
        />
        <Field
          id="station-genre"
          label="Genre (optional)"
          value={genre()}
          change={(v) => genre.set(v)}
          error={checked() ? problems().genre : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        <Field
          id="station-description"
          label="Description (optional)"
          value={description()}
          change={(v) => description.set(v)}
          error={checked() ? problems().description : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        {error() ? <Notice id="add-station-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="add-station-save"
            primary
            icon="plus"
            label={busy() ? "Adding…" : "Add station"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** A server's station list while it loads or after it failed, with a retry. */
function ServerStatus() {
  return (
    <>
      {fixtures()
        ? null
        : radioStatus().error
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 18 }}>
            <Notice
              id="radio-error"
              tone={radioStatus().loaded ? "fair" : "poor"}
              text={(radioStatus().loaded
                ? "Could not refresh your stations. "
                : "Could not load your stations. ") +
                listenProblem(radioStatus().error)}
              action={
                <Retry
                  small
                  id="radio-retry"
                  icon="restart"
                  label="Retry"
                  press={() => void loadStations()}
                />
              }
            />
          </View>
        )
        : !radioStatus().loaded
        ? (
          <Text
            accessibilityState={{ busy: true }}
            style={[type.mono, {
              color: ink.accent,
              paddingHorizontal: inset(),
              paddingBottom: 18,
            }]}
          >
            LOADING STATIONS…
          </Text>
        )
        : null}
    </>
  );
}

/** What a station reports as on air: its rotation while it plays, else its last report. */
function nowLine(s: Station) {
  if (playing()?.id === s.id) {
    const now = onAir(s, position());
    if (now) return now.track.title + "  ·  " + now.track.artist;
    const song = songOnAir(s);
    if (song) return [song.title, song.artist].filter(Boolean).join("  ·  ");
  }
  return s.now;
}

function StationTile(p: { station: Station; id?: string }) {
  const s = p.station;
  const on = () => playing()?.id === s.id;
  const liked = () => isFavoriteStation(s);
  return (
    <View style={{ gap: 4 }}>
      <Card
        id={p.id ?? s.id}
        title={s.title}
        subtitle={[s.genre, s.country].filter(Boolean).join("  ·  ")}
        shape="square"
        icon="radio"
        src={s.cover || undefined}
        badge={on() ? "On air" : undefined}
        press={() => {
          if (available(s)) tuneIn(s);
        }}
      />
      <View style={[row, { gap: 4 }]}>
        <Tap
          id={"open-" + (p.id ?? s.id)}
          label={"Open " + s.title}
          press={() => openStation(s)}
          style={[row, {
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            gap: 4,
            paddingHorizontal: 2,
            borderRadius: radius.button,
          }]}
          hover={{ opacity: 0.75 }}
        >
          {
            /* Two lines: the 44 pt row holds them, and one line left a tile
              width only "After Closin…". */
          }
          <Text
            style={[type.meta, {
              flex: 1,
              minWidth: 0,
              numberOfLines: 2,
              fontSize: 12,
              color: on() ? ink.accent : ink.muted,
            }]}
          >
            {nowLine(s)}
          </Text>
          <Icon name="right" size={12} color={ink.muted} />
        </Tap>
        <Circle
          id={"favorite-" + (p.id ?? s.id)}
          label={liked()
            ? "Remove " + s.title + " from favorites"
            : "Add " + s.title + " to favorites"}
          icon={liked() ? "heartFilled" : "heart"}
          size={16}
          selected={liked()}
          color={liked() ? ink.accent : ink.muted}
          press={() => favorite(s)}
        />
      </View>
    </View>
  );
}

function Grid(p: { items: Station[] }) {
  const tile = () => cardWidth(mainWidth(), true);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: gap(), rowGap: 18 }}>
      <Each of={p.items} key={(s) => s.id}>
        {(s) => (
          <View style={{ width: tile() }}>
            <StationTile station={s()} />
          </View>
        )}
      </Each>
    </View>
  );
}

function Heading(p: { eyebrow: string; title: string; action?: JSX.Element }) {
  return (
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
        <Text style={[type.mono, { color: ink.accent }]}>{p.eyebrow}</Text>
        <Text style={compact() ? type.page : type.display}>{p.title}</Text>
      </View>
      {p.action ?? null}
    </View>
  );
}
/** The server's one way to add a station. */
const addButton = () =>
  fixtures() ? undefined : (
    <Button
      id="add-station"
      primary
      small={compact()}
      icon="plus"
      label="Add station"
      press={() => adding.set(true)}
    />
  );

function Browse() {
  const page = untracked(current);
  const filter = () => page.filter || "All";
  const matches = computed(() => filter() === "All" ? all() : genreStations(filter()));
  const loved = computed(() => byId(favoriteIds()));
  const recent = computed(recentlyPlayed);
  const cells = (): Cell[] =>
    fixtures()
      ? [
        {
          label: "Stations",
          value: String(stations.length),
          note: stations.filter((s) => s.stream).length + " public streams",
        },
        { label: "Favorites", value: String(favoriteIds().length), color: ink.accent },
        { label: "Genres", value: String(genres().length) },
        { label: "Countries", value: String(values((s) => s.country).length) },
        { label: "Languages", value: String(values((s) => s.language).length) },
        {
          label: "Streams",
          value: radioStreams() ? "On" : "Off",
          note: radioStreams() ? "Plays live audio" : "Sample audio",
        },
      ]
      : [
        { label: "Stations", value: String(stationCount()), note: "Saved to your account" },
        { label: "Favorites", value: String(favoriteIds().length), color: ink.accent },
        { label: "Genres", value: String(genres().length) },
      ];
  const tile = () => cardWidth(mainWidth(), true);
  const none = () => !fixtures() && radioStatus().loaded && !stationCount();
  // The directory follows the account's own stations, so nothing above it moves later.
  const suggest = computed(() => !fixtures() && radioStatus().loaded);
  return (
    <Page flush>
      <Heading
        eyebrow={"LIBRARY  ·  " + stationCount() +
          (stationCount() === 1 ? " STATION" : " STATIONS")}
        title="Internet radio"
        action={addButton()}
      />
      <ServerStatus />
      {none()
        ? (
          <Welcome
            title="No saved stations yet"
            text="Press a station to hear it, and its plus button to keep it here. You can also add the stream address of one you know."
          />
        )
        : null}
      {all().length ? <Ledger cells={cells()} /> : null}
      {loved().length
        ? (
          <Rail
            title="Favorites"
            id="favorite-stations"
            note={String(loved().length)}
            more={() => openSection("Radio", "Favorites")}
            extra={
              <SeeAll
                id="see-all-favorites"
                label="favorites"
                press={() => openSection("Radio", "Favorites")}
              />
            }
            items={loved()}
            itemWidth={tile()}
            keyOf={(s) => s.id}
            cell={(s) => <StationTile station={s} id={"favorite-tile-" + s.id} />}
          />
        )
        : null}
      {recent().length
        ? (
          <Rail
            title="Recently played"
            id="recent-stations"
            note={String(recent().length)}
            more={() => openSection("Radio", "Recently played")}
            extra={
              <SeeAll
                id="see-all-recent-stations"
                label="recently played"
                press={() => openSection("Radio", "Recently played")}
              />
            }
            items={recent()}
            itemWidth={tile()}
            keyOf={(s) => s.id}
            cell={(s) => <StationTile station={s} id={"recent-" + s.id} />}
          />
        )
        : null}
      {all().length
        ? (
          <View style={{ marginTop: 28 }}>
            <Section title="All stations" count={matches().length}>
              <View style={{ gap: 14 }}>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar
                    items={["All", ...genres()]}
                    active={filter()}
                    choose={(genre) => selectFilter(genre, "All")}
                  />
                </View>
                {matches().length ? <Grid items={matches()} /> : (
                  <Empty
                    title="No matching stations"
                    text="Clear the genre filter to see every station."
                    action="Show all stations"
                    press={() => selectFilter("All", "All")}
                  />
                )}
              </View>
            </Section>
          </View>
        )
        : null}
      <View
        style={{ marginTop: shownFacets().some((f) => f !== facets[0]) ? 28 : 0, gap: 28 }}
      >
        <Each of={shownFacets().filter((f) => f !== facets[0])}>
          {(f) => (
            <Section title={"By " + f().one.toLowerCase()} count={values(f().of).length}>
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={values(f().of)}>
                  {(v) => (
                    <Tap
                      id={"facet-" + v()}
                      label={v() + ", " + counted(f().of, v()) + " stations"}
                      press={() => openSection("Radio", v())}
                      style={[
                        row,
                        {
                          gap: 10,
                          minHeight: 44,
                          paddingHorizontal: 15,
                          borderRadius: radius.round,
                          backgroundColor: ink.surface,
                        },
                      ]}
                    >
                      <Icon name={f().icon} size={15} color={ink.muted} />
                      <Text style={[type.label, { color: ink.secondary }]}>{v()}</Text>
                      <Text style={[type.time, { color: ink.muted }]}>{counted(f().of, v())}</Text>
                    </Tap>
                  )}
                </Each>
              </View>
            </Section>
          )}
        </Each>
      </View>
      {suggest() ? <StationSuggestions /> : null}
    </Page>
  );
}

export function Radio() {
  const page = untracked(current);
  if (!untracked(fixtures)) ensureStations();
  const active = page.area || "Browse";
  // These two are lists of their own. On a server, any other name is a genre.
  const kept = active === "Favorites" || active === "Recently played";
  const facet = kept ? undefined : facets.find((f) => values(f.of).includes(active)) ??
    (fixtures() ? undefined : facets[0]);
  const list = active === "Favorites"
    ? () => byId(favoriteIds())
    : active === "Recently played"
    ? recentlyPlayed
    : () =>
      !fixtures() && facet === facets[0]
        ? genreStations(active)
        : all().filter((s) => facet?.of(s) === active);
  const eyebrow = () =>
    (facet ? facet.one : "Radio").toUpperCase() +
    "  ·  " +
    list().length +
    (list().length === 1 ? " STATION" : " STATIONS");
  const directory = untracked(fixtures) ? undefined : parseArea(active);
  return (
    <RadioFrame active={active} art={(list()[0] ?? all()[0])?.cover || undefined}>
      {directory
        ? <StationListPage by={directory.by} value={directory.value} />
        : active === "Browse"
        ? <Browse />
        : active === "Discover" && !fixtures()
        ? <DiscoverStations />
        : (
          <Page flush>
            <Heading eyebrow={eyebrow()} title={active} />
            <ServerStatus />
            <View style={{ paddingHorizontal: inset() }}>
              {list().length ? <Grid items={list()} /> : active === "Favorites"
                ? (
                  <Empty
                    title="No favorite stations"
                    text="Press the heart under a station to keep it here."
                    action="Browse stations"
                    press={() => openSection("Radio")}
                  />
                )
                : (
                  <Empty
                    title="Nothing played yet"
                    text="Stations you tune in to appear here, newest first."
                    action="Browse stations"
                    press={() => openSection("Radio")}
                  />
                )}
            </View>
          </Page>
        )}
    </RadioFrame>
  );
}

// A station -------------------------------------------------------------------

function LiveBadge() {
  return (
    <View
      accessible
      accessibilityLabel="Live"
      style={[row, {
        gap: 6,
        height: 24,
        paddingHorizontal: 9,
        borderRadius: radius.round,
        borderWidth: 1,
        borderColor: ink.poor,
      }]}
    >
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: ink.poor }} />
      <Text style={[type.mono, { color: ink.poor, fontSize: 10 }]}>LIVE</Text>
    </View>
  );
}

function NowPlayingCard(p: { station: Station }) {
  const s = p.station;
  const on = () => playing()?.id === s.id;
  const now = () => (on() ? onAir(s, position()) : undefined);
  const song = () => (on() ? songOnAir(s) : undefined);
  const status = () => {
    if (!on()) return "Tune in to hear what is on air.";
    if (paused()) return "Paused.";
    if (streamState() === "connecting") return "Connecting to the stream.";
    if (streamState() === "failed") {
      return fixtures()
        ? "The stream is unavailable. Playing the preview instead."
        : "The stream is unavailable. Check the station's address or try again later.";
    }
    if (streamState() === "playing") return "Streaming live.";
    if (!fixtures()) return "Connecting to the stream.";
    return s.stream
      ? "Preview. Turn on Play radio streams in Settings to hear the stream."
      : "Sample station.";
  };
  return (
    <View
      style={[
        row,
        {
          gap: compact() ? 14 : 20,
          padding: compact() ? 14 : 18,
          borderRadius: radius.card,
          backgroundColor: ink.surface,
          borderWidth: 1,
          borderColor: ink.rule,
          maxWidth: 760,
        },
      ]}
    >
      <View style={{ width: compact() ? 72 : 104, aspectRatio: 1 }}>
        <ArtView src={s.cover} radius={radius.art} fallbackIcon="radio" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
        <View style={[row, { gap: 10 }]}>
          <Text style={[type.mono, { color: ink.accent }]}>
            {on() ? "ON AIR" : s.playlist || fixtures() ? "LAST REPORTED" : "STREAM"}
          </Text>
          {on() && !paused() ? <LiveBadge /> : null}
          {on() ? <Text style={[type.time, { color: ink.muted }]}>{time(position())}</Text> : null}
        </View>
        <Text style={[type.section, { numberOfLines: 2 }]}>
          {now()?.track.title ?? song()?.title ?? s.now.split(" · ")[0]}
        </Text>
        <Text style={[type.title, { color: ink.secondary, numberOfLines: 1 }]}>
          {now()?.track.artist ??
            (s.playlist ? s.now.split(" · ")[1] ?? "" : song()?.artist || s.title)}
        </Text>
        {now()
          ? (
            <View style={[row, { gap: 10, maxWidth: 420 }]}>
              <View style={{ flex: 1 }}>
                <Progress fraction={1 - now()!.left / now()!.track.seconds} />
              </View>
              <Text style={[type.time, { color: ink.muted }]}>{time(now()!.left)} left</Text>
            </View>
          )
          : null}
        <Text
          style={[type.meta, { color: streamState() === "failed" && on() ? ink.poor : ink.muted }]}
        >
          {status()}
        </Text>
        {!fixtures() && on() && streamState() === "failed"
          ? (
            <View style={{ alignSelf: "flex-start" }}>
              <Button
                small
                id="station-stream-retry"
                icon="restart"
                label="Retry"
                press={retryStream}
              />
            </View>
          )
          : null}
        {!s.playlist && on() && !song()
          ? <Text style={type.meta}>This station does not say which song is on.</Text>
          : null}
      </View>
    </View>
  );
}

export function StationPage(p: { station: Station }) {
  const s = p.station;
  const server = !untracked(fixtures);
  if (server) ensureStations();
  const saved = () => (server ? savedStation(s) : undefined);
  const adding = signal(false);
  async function add() {
    if (untracked(adding)) return;
    adding.set(true);
    try {
      await addDirectoryStation(s);
      notify("Added " + s.title + " to your stations.", { tone: "good" });
    } catch (e) {
      notify("Could not add " + s.title + ". " + listenProblem(e), { tone: "poor" });
    } finally {
      adding.set(false);
    }
  }
  const on = () => playing()?.id === s.id;
  const liked = () => isFavoriteStation(s);
  const listen = () => (on() ? togglePause() : tuneIn(s));
  const label = () => (on() ? (paused() ? "Resume" : "Pause") : "Listen live");
  const format = s.codec
    ? s.codec + (s.bitrate ? "  ·  " + s.bitrate + " kbit/s" : "")
    : server
    ? "Live stream"
    : "Sample";
  const rotation = s.playlist ?? [];
  const airing = () => (on() ? onAir(s, position())?.index : undefined);
  const similar = () =>
    server
      ? byId(stationAction(saved()?.id ?? s.id)?.related ?? [])
      : s.genre
      ? stations.filter((x) => x.genre === s.genre && x.id !== s.id)
      : [];
  const cells = (): Cell[] => [
    ...(s.genre || !server ? [{ label: "Genre", value: s.genre || "None" }] : []),
    ...(server
      ? s.country ? [{ label: "Country", value: s.country }] : []
      : [{ label: "Country", value: s.country ?? "Unknown" }, {
        label: "Language",
        value: s.language ?? "Unknown",
      }]),
    { label: "Format", value: format },
    {
      label: "Playback",
      value: s.stream && streams() ? "Stream" : "Preview",
      note: s.stream ? (streams() ? "Public stream" : "Streams are off") : "No stream",
      color: s.stream && streams() ? ink.accent : undefined,
    },
  ];
  // Removing confirms first; an Undo then adds the station again.
  const ask = confirmation();
  const remove = () =>
    ask.ask({
      title: "Remove " + s.title,
      text: "Remove " + s.title + " from your stations? You can undo this right after.",
      action: "Remove station",
      run: async () => {
        const old = await removeStation(untracked(saved)?.id ?? s.id);
        if (playing()?.id === s.id) stop();
        back();
        notify("Removed " + s.title + ".", {
          action: old
            ? {
              label: "Undo",
              run: () =>
                void restoreStation(old).catch((e) =>
                  notify("Could not add " + s.title + " again. " + listenProblem(e), {
                    tone: "poor",
                  })
                ),
            }
            : undefined,
        });
      },
    });
  const place = () => (server ? radioCountries().find((c) => c.name === s.country) : undefined);
  const path = (): PathPart[] =>
    radioPath(
      ...(place()
        ? [{
          id: "go-to-country",
          label: listTitle("country", place()!.code),
          open: () => openSection("Radio", listArea("country", place()!.code)),
        }]
        : []),
      { id: "go-to-station", label: s.title },
    );
  return (
    <RadioFrame active={saved() || !server ? "Browse" : "Discover"} art={s.cover || undefined}>
      <CollapsingPage
        at={300}
        bar={
          <>
            <PathBar parts={path()} note={nowLine(s)} art={s.cover} shape="square" />
            <Circle
              id="bar-favorite"
              label={liked() ? "Remove from favorites" : "Add to favorites"}
              icon={liked() ? "heartFilled" : "heart"}
              size={16}
              selected={liked()}
              color={liked() ? ink.accent : ink.secondary}
              press={() => favorite(s)}
            />
            <Button
              small
              primary
              icon={on() && !paused() ? "pause" : "play"}
              label={label()}
              disabled={!on() && !available(s)}
              press={listen}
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
            <ArtView src={s.cover} radius={radius.card} fallbackIcon="radio" />
          </View>
          <View style={{ gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}>
            <Path parts={path().slice(0, -1)} accent={ink.accent} />
            <View style={[row, within, { gap: 10, flexWrap: "wrap" }]}>
              <Text style={[type.mono, within, { color: ink.accent, flexShrink: 1 }]}>
                {["Live radio", s.genre, compact() ? "" : s.country].filter(Boolean).join("  ·  ")
                  .toUpperCase()}
              </Text>
              {on() && !paused() ? <LiveBadge /> : null}
            </View>
            <Text role="header" style={headline(s.title)}>
              {s.title}
            </Text>
            {s.description && !compact()
              ? <Text style={[type.body, { maxWidth: 640 }]}>{s.description}</Text>
              : null}
            <Text style={type.meta}>{[format, s.language].filter(Boolean).join("  ·  ")}</Text>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                id="station-listen"
                primary
                small={compact()}
                icon={on() && !paused() ? "pause" : "play"}
                label={label()}
                disabled={!on() && !available(s)}
                press={listen}
              />
              <Button
                id="station-favorite"
                small={compact()}
                quiet={!liked()}
                icon={liked() ? "heartFilled" : "heart"}
                label={liked() ? "Remove from favorites" : "Add to favorites"}
                selected={liked()}
                press={() => favorite(s)}
              />
              {server && !saved()
                ? (
                  <Button
                    id="station-add"
                    small={compact()}
                    icon="plus"
                    label={adding() ? "Adding…" : "Add to your stations"}
                    disabled={adding()}
                    press={() => void add()}
                  />
                )
                : server
                ? (
                  <Button
                    id="station-remove"
                    small={compact()}
                    quiet
                    icon="close"
                    label="Remove station"
                    press={remove}
                  />
                )
                : null}
              <StationMenu directory={s.directory} title={s.title} />
            </View>
          </View>
        </View>
        {compact() && s.description
          ? (
            <Text style={[type.body, { paddingHorizontal: inset(), paddingBottom: 20 }]}>
              {s.description}
            </Text>
          )
          : null}
        <Ledger cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section title="Now playing">
            <NowPlayingCard station={s} />
          </Section>
          {rotation.length
            ? (
              <Section title="Rotation" count={rotation.length}>
                <View>
                  <Each of={rotation} key={(b) => b.title}>
                    {(b, i) => (
                      <View
                        accessible
                        accessibilityLabel={b().title + " by " + b().artist +
                          (airing() === i() ? ", on air" : "")}
                        style={[
                          row,
                          {
                            gap: 14,
                            minHeight: 52,
                            paddingHorizontal: 12,
                            borderBottomWidth: 1,
                            borderColor: ink.rule,
                            backgroundColor: airing() === i() ? ink.selected : ink.clear,
                            borderRadius: radius.button,
                          },
                        ]}
                      >
                        <View style={[center, { width: 24 }]}>
                          {airing() === i()
                            ? <Icon name="radio" size={16} color={ink.accent} />
                            : <Text style={type.meta}>{i() + 1}</Text>}
                        </View>
                        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                          <Text
                            style={[type.title, {
                              numberOfLines: 1,
                              color: airing() === i() ? ink.accent : ink.text,
                            }]}
                          >
                            {b().title}
                          </Text>
                          <Text style={[type.meta, { numberOfLines: 1 }]}>{b().artist}</Text>
                        </View>
                        {airing() === i()
                          ? <Text style={[type.mono, { color: ink.accent }]}>NOW</Text>
                          : null}
                        <Text
                          style={[type.time, { color: ink.muted, width: 44, textAlign: "right" }]}
                        >
                          {time(b().seconds)}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </Section>
            )
            : null}
          <Section title="About">
            <View style={{ gap: 18 }}>
              <Facts
                rows={server
                  ? [
                    ["Genre", s.genre],
                    ["Stream", s.stream ?? ""],
                    ["Playback", "Opens the public stream directly, without your Heya session"],
                  ]
                  : [
                    ["Genre", s.genre],
                    ["Country", s.country ?? ""],
                    ["Language", s.language ?? ""],
                    ["Format", format],
                    [
                      "Stream",
                      s.stream
                        ? "Opens live stream when Play radio streams is on"
                        : "Sample station without a stream",
                    ],
                  ]}
              />
              {s.website
                ? (
                  <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                    <LinkChip name="Station website" url={s.website} />
                  </View>
                )
                : null}
            </View>
          </Section>
          {similar().length
            ? (
              <View style={{ marginTop: -20 }}>
                <Rail
                  title={"More " + s.genre.toLowerCase()}
                  id="similar-stations"
                  note={similar().length + (similar().length === 1 ? " station" : " stations")}
                  more={() => openSection("Radio", s.genre)}
                  extra={
                    <SeeAll
                      id="see-all-similar-stations"
                      label={s.genre}
                      press={() => openSection("Radio", s.genre)}
                    />
                  }
                  items={similar()}
                  itemWidth={cardWidth(mainWidth(), true)}
                  keyOf={(x) => x.id}
                  cell={(x) => <StationTile station={x} id={"similar-" + x.id} />}
                />
              </View>
            )
            : null}
        </View>
      </CollapsingPage>
      {ask.view()}
    </RadioFrame>
  );
}

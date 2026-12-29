import { computed, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, inside, later, plural, said, t } from "../i18n";
import { time } from "../library";
import type { Station } from "../model";
import {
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
  openSection,
  openStation,
  paused,
  playing,
  position,
  selectFilter,
  stop,
  togglePause,
  tuneIn,
} from "../store";
import {
  cardWidth,
  compact,
  gap,
  handheld,
  headline,
  ink,
  inset,
  mainWidth,
  radius,
  rounding,
  row,
  slab,
  type,
  within,
} from "../theme";
import { Card } from "../components/Cards";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { type Cell, Facts, LinkChip, MediaFacts, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { Path, PathBar, type PathPart } from "../components/Path";
import { radioCountries, shownCountry } from "../api/directory";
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
import { retryStream, streamState } from "../components/ListeningControls";
import { Modal } from "../components/Modal";
import { Sidebar, type SideGroup } from "../components/Sidebar";
import { notify } from "../components/Toast";
import { SeeAll } from "../components/BrowseControls";
import { confirmation, Field, Notice } from "./admin/parts";
import { DiscoverStations, keeping, keepStation, StationSuggestions, Welcome } from "./Discover";
import { ListenStatus } from "../components/ListenStatus";

// Stations browse by three facets. Each value is a sidebar link and an
// area of the Radio tab.
const facets = (): {
  name: string;
  label: string;
  one: string;
  icon: SymbolName;
  of: (s: Station) => string | undefined;
}[] => [
  { name: "Genres", label: t("Genres"), one: t("Genre"), icon: "music", of: (s) => s.genre },
  {
    name: "Countries",
    label: t("Countries"),
    one: t("Country"),
    icon: "globe",
    of: (s) => s.country,
  },
  {
    name: "Languages",
    label: t("Languages"),
    one: t("Language"),
    icon: "captions",
    of: (s) => s.language,
  },
];
/** A value of a facet on the screen. The value itself stays English, as stations name it. */
const shownValue = (facet: { name: string }, value: string) =>
  facet.name === "Countries" ? shownCountry(value) : value;
/** The signed-in account's stations, favorites first. */
const all = () => serverStations();
const values = (of: (s: Station) => string | undefined) =>
  [...new Set(all().map(of).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
const counted = (of: (s: Station) => string | undefined, value: string) =>
  all().filter((s) => of(s) === value).length;
const stationIndex = computed(() => new Map(all().map((s) => [s.id, s])));
const byId = (ids: string[]) => ids.flatMap((id) => stationIndex().get(id) ?? []);
const recentlyPlayed = () => recentStations();
/** Facets with at least one value. The server groups the genres of its stations itself. */
const shownFacets = () => facets().filter((f) => f.name !== "Genres" && values(f.of).length);
const genres = () => (radioBrowse()?.genres ?? []).map((g) => g.title);
const genreStations = (name: string) =>
  byId(radioBrowse()?.genres.find((g) => g.title === name)?.ids ?? []);
const favoriteIds = () => radioBrowse()?.favorites ?? [];
const stationCount = () => radioBrowse()?.total ?? 0;
const available = (s: Station) => stationAction(s.id)?.listen ?? !!s.stream;

/** Adds or removes a favorite. A server saves it; a failure puts it back and offers a retry. */
function favorite(s: Station) {
  void setFavoriteStation(s, !untracked(() => isFavoriteStation(s))).catch((e) =>
    notify(t("Could not save the favorite. {listenProblem}", { listenProblem: listenProblem(e) }), {
      tone: "poor",
      action: { label: t("Retry"), run: () => favorite(s) },
    })
  );
}
/** The Add station dialog is open. */
const adding = signal(false);

function groups(): SideGroup[] {
  return [
    {
      links: [
        { name: "Browse", label: t("Browse"), icon: "home" },
        { name: "Favorites", label: t("Favorites"), icon: "heart", count: favoriteIds().length },
        {
          name: "Recently played",
          label: t("Recently played"),
          icon: "restart",
          count: recentlyPlayed().length,
        },
        { name: "Discover", label: t("Discover"), icon: "globe" as const },
      ],
    },
    ...(directoryGroups()),
  ];
}

function RadioFrame(p: { active: string; art?: Station["cover"]; children: JSX.Element }) {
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
      ? t("Enter the station's name.")
      : title().trim().length > 240
      ? t("Use at most 240 characters.")
      : "",
    url: addressProblem(url(), true),
    genre: genre().trim().length > 120 ? t("Use at most 120 characters.") : "",
    description: description().trim().length > 4000 ? t("Use at most 4000 characters.") : "",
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
      notify(t("Added {title}.", { title: made?.title ?? untracked(title).trim() }), {
        tone: "good",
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
      label={t("Add station")}
      title={t("Add station")}
      eyebrow={t("Internet radio")}
      closeId="close-add-station"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="station-title"
          label={t("Name")}
          value={title()}
          change={(v) => title.set(v)}
          error={checked() ? problems().title : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        <Field
          id="station-url"
          label={t("Stream address")}
          value={url()}
          change={(v) => url.set(v)}
          placeholder="https://"
          autoComplete="url"
          error={checked() ? problems().url : ""}
          hint={t("The public address of the audio stream, not the station's website.")}
          submit={() => void save()}
        />
        <Field
          id="station-genre"
          label={t("Genre (optional)")}
          value={genre()}
          change={(v) => genre.set(v)}
          error={checked() ? problems().genre : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        <Field
          id="station-description"
          label={t("Description (optional)")}
          value={description()}
          change={(v) => description.set(v)}
          error={checked() ? problems().description : ""}
          autoComplete="off"
          submit={() => void save()}
        />
        {error() ? <Notice id="add-station-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="add-station-save"
            primary
            icon="plus"
            label={busy() ? t("Adding…") : t("Add station")}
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
      <ListenStatus
        noun="stations"
        id="radio"
        state={radioStatus()}
        retry={() => void loadStations()}
      />
    </>
  );
}

/** What a station reports as on air. */
function nowLine(s: Station) {
  if (playing()?.id === s.id) {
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
        subtitle={[s.genre, s.country && shownCountry(s.country)].filter(Boolean).join("  ·  ")}
        shape="square"
        icon="radio"
        src={s.cover || undefined}
        badge={on() ? t("On air") : undefined}
        press={() => {
          if (available(s)) tuneIn(s);
        }}
      />
      <View style={[row, { gap: 4 }]}>
        <Tap
          id={"open-" + (p.id ?? s.id)}
          label={t("Open {title}", { title: s.title })}
          press={() => openStation(s)}
          style={[row, {
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            gap: 4,
            paddingHorizontal: 2,
            ...rounding.button,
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
              // An address has no place to break, so a phone cuts it.
              numberOfLines: handheld() && !nowLine(s).includes(" ") ? 1 : 2,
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
            ? t("Remove {title} from favorites", { title: s.title })
            : t("Add {title} to favorites", { title: s.title })}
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
const addButton = () => (
  <Button
    id="add-station"
    primary
    small={compact()}
    icon="plus"
    label={t("Add station")}
    press={() => adding.set(true)}
  />
);

function Browse() {
  const page = untracked(current);
  const filter = () => page.filter || "All";
  const matches = computed(() => filter() === "All" ? all() : genreStations(filter()));
  const loved = computed(() => byId(favoriteIds()));
  const recent = computed(recentlyPlayed);
  const cells = (): Cell[] => [
    { label: t("Stations"), value: String(stationCount()), note: t("Saved to your account") },
    { label: t("Favorites"), value: String(favoriteIds().length), color: ink.accent },
    { label: t("Genres"), value: String(genres().length) },
  ];
  const tile = () => cardWidth(mainWidth(), true);
  const none = () => radioStatus().loaded && !stationCount();
  // The directory follows the account's own stations, so nothing above it moves later.
  const suggest = computed(() => radioStatus().loaded);
  return (
    <Page flush>
      <Heading
        eyebrow={capitals(
          t("Library") + "  ·  " + plural(stationCount(), "{n} station", "{n} stations"),
        )}
        title={t("Internet radio")}
        action={addButton()}
      />
      <ServerStatus />
      {none()
        ? (
          <Welcome
            title={t("No saved stations yet")}
            text={t(
              "Press a station to hear it, and its plus button to keep it here. You can also add the stream address of one you know.",
            )}
          />
        )
        : null}
      {all().length ? <MediaFacts cells={cells()} /> : null}
      {loved().length
        ? (
          <Rail
            title={t("Favorites")}
            id="favorite-stations"
            note={String(loved().length)}
            more={() => openSection("Radio", "Favorites")}
            extra={
              <SeeAll
                id="see-all-favorites"
                label={t("favorites")}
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
            title={t("Recently played")}
            id="recent-stations"
            note={String(recent().length)}
            more={() => openSection("Radio", "Recently played")}
            extra={
              <SeeAll
                id="see-all-recent-stations"
                label={t("recently played")}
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
            <Section title={t("All stations")} count={matches().length}>
              <View style={{ gap: 14 }}>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar
                    items={[later("All"), ...genres()]}
                    active={filter()}
                    choose={(genre) => selectFilter(genre, "All")}
                  />
                </View>
                {matches().length ? <Grid items={matches()} /> : (
                  <Empty
                    title={t("No matching stations")}
                    text={t("Clear the genre filter to see every station.")}
                    action={t("Show all stations")}
                    press={() => selectFilter("All", "All")}
                  />
                )}
              </View>
            </Section>
          </View>
        )
        : null}
      <View
        style={{ marginTop: shownFacets().some((f) => f.name !== "Genres") ? 28 : 0, gap: 28 }}
      >
        <Each of={shownFacets().filter((f) => f.name !== "Genres")}>
          {(f) => (
            <Section
              title={t("By {one}", { one: inside(f().one) })}
              count={values(f().of).length}
            >
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={values(f().of)}>
                  {(v) => (
                    <Tap
                      depth="raised"
                      id={"facet-" + v()}
                      label={plural(
                        counted(f().of, v()),
                        "{value}, {n} stations",
                        "{value}, {n} stations",
                        { value: shownValue(f(), v()) },
                      )}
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
                      <Text style={[type.label, { color: ink.secondary }]}>
                        {shownValue(f(), v())}
                      </Text>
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
  ensureStations();
  const active = page.area || "Browse";
  // These two are lists of their own. On a server, any other name is a genre.
  const kept = active === "Favorites" || active === "Recently played";
  const facet = kept ? undefined : facets().find((f) => values(f.of).includes(active)) ??
    facets()[0];
  const list = active === "Favorites"
    ? () => byId(favoriteIds())
    : active === "Recently played"
    ? recentlyPlayed
    : () =>
      facet?.name === "Genres"
        ? genreStations(active)
        : all().filter((s) => facet?.of(s) === active);
  const eyebrow = () =>
    capitals(
      (facet ? facet.one : t("Radio")) + "  ·  " +
        plural(list().length, "{n} station", "{n} stations"),
    );
  const directory = parseArea(active);
  return (
    <RadioFrame active={active} art={(list()[0] ?? all()[0])?.cover || undefined}>
      {directory
        ? <StationListPage by={directory.by} value={directory.value} />
        : active === "Browse"
        ? <Browse />
        : active === "Discover"
        ? <DiscoverStations />
        : (
          <Page flush>
            <Heading
              eyebrow={eyebrow()}
              title={kept ? said(active) : facet ? shownValue(facet, active) : active}
            />
            <ServerStatus />
            <View style={{ paddingHorizontal: inset() }}>
              {list().length ? <Grid items={list()} /> : active === "Favorites"
                ? (
                  <Empty
                    title={t("No favorite stations")}
                    text={t("Press the heart under a station to keep it here.")}
                    action={t("Browse stations")}
                    press={() => openSection("Radio")}
                  />
                )
                : (
                  <Empty
                    title={t("Nothing played yet")}
                    text={t("Stations you tune in to appear here, newest first.")}
                    action={t("Browse stations")}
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
      accessibilityLabel={t("Live")}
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
      <Text style={[type.mono, { color: ink.poor, fontSize: 10 }]}>{capitals(t("Live"))}</Text>
    </View>
  );
}

function NowPlayingCard(p: { station: Station }) {
  const s = p.station;
  const on = () => playing()?.id === s.id;
  const song = () => (on() ? songOnAir(s) : undefined);
  const status = () => {
    if (!on()) return t("Tune in to hear what is on air.");
    if (paused()) return t("Paused.");
    if (streamState() === "connecting") return t("Connecting to the stream.");
    if (streamState() === "failed") {
      return t("The stream is unavailable. Check the station's address or try again later.");
    }
    if (streamState() === "playing") return t("Streaming live.");
    return t("Connecting to the stream.");
  };
  return (
    <View
      style={[
        row,
        {
          gap: compact() ? 14 : 20,
          padding: compact() ? 14 : 18,
          ...rounding.card,
          backgroundColor: ink.surface,
          ...slab(),
          borderWidth: 1,
          borderColor: ink.rule,
          maxWidth: 760,
        },
      ]}
    >
      <View style={{ width: compact() ? 72 : 104, aspectRatio: 1 }}>
        <ArtView src={s.cover} radius={radius.art} fallbackIcon="radio" stands />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
        <View style={[row, { gap: 10 }]}>
          <Text style={[type.mono, { color: ink.accent }]}>
            {on() ? capitals(t("On air")) : capitals(t("Stream"))}
          </Text>
          {on() && !paused() ? <LiveBadge /> : null}
          {on() ? <Text style={[type.time, { color: ink.muted }]}>{time(position())}</Text> : null}
        </View>
        <Text style={[type.section, { numberOfLines: 2 }]}>
          {song()?.title ?? s.now.split(" · ")[0]}
        </Text>
        <Text style={[type.title, { color: ink.secondary, numberOfLines: 1 }]}>
          {song()?.artist || s.title}
        </Text>
        <Text
          style={[type.meta, { color: streamState() === "failed" && on() ? ink.poor : ink.muted }]}
        >
          {status()}
        </Text>
        {on() && streamState() === "failed"
          ? (
            <View style={{ alignSelf: "flex-start" }}>
              <Button
                small
                id="station-stream-retry"
                icon="restart"
                label={t("Retry")}
                press={retryStream}
              />
            </View>
          )
          : null}
        {on() && !song()
          ? <Text style={type.meta}>{t("This station does not say which song is on.")}</Text>
          : null}
      </View>
    </View>
  );
}

export function StationPage(p: { station: Station }) {
  const s = p.station;
  ensureStations();
  const saved = () => savedStation(s);
  const on = () => playing()?.id === s.id;
  const liked = () => isFavoriteStation(s);
  const listen = () => (on() ? togglePause() : tuneIn(s));
  const label = () => (on() ? (paused() ? t("Resume") : t("Pause")) : t("Listen live"));
  const format = s.codec
    ? s.codec + (s.bitrate ? ("  ·  " + t("{bitrate} kbit/s", { bitrate: s.bitrate })) : "")
    : t("Live stream");
  const similar = () => byId(stationAction(saved()?.id ?? s.id)?.related ?? []);
  const cells = (): Cell[] => [
    ...(s.genre ? [{ label: t("Genre"), value: s.genre || t("None") }] : []),
    ...(s.country ? [{ label: t("Country"), value: shownCountry(s.country) }] : []),
    { label: t("Format"), value: format },
    {
      label: t("Playback"),
      value: s.stream ? t("Stream") : t("Preview"),
      note: s.stream ? (t("Public stream")) : t("No stream"),
      color: s.stream ? ink.accent : undefined,
    },
  ];
  // Removing confirms first; an Undo then adds the station again.
  const ask = confirmation();
  const remove = () =>
    ask.ask({
      title: t("Remove {title}", { title: s.title }),
      text: t("Remove {title} from your stations? You can undo this right after.", {
        title: s.title,
      }),
      action: t("Remove station"),
      run: async () => {
        const old = await removeStation(untracked(saved)?.id ?? s.id);
        if (playing()?.id === s.id) stop();
        back();
        notify(t("Removed {title}.", { title: s.title }), {
          action: old
            ? {
              label: t("Undo"),
              run: () =>
                void restoreStation(old).catch((e) =>
                  notify(
                    t("Could not add {title} again. {listenProblem}", {
                      title: s.title,
                      listenProblem: listenProblem(e),
                    }),
                    {
                      tone: "poor",
                    },
                  )
                ),
            }
            : undefined,
        });
      },
    });
  const place = () => radioCountries().find((c) => c.name === s.country);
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
    <RadioFrame active={saved() ? "Browse" : "Discover"} art={s.cover || undefined}>
      <CollapsingPage
        at={300}
        bar={
          <>
            <PathBar parts={path()} note={nowLine(s)} art={s.cover} shape="square" />
            <Circle
              id="bar-favorite"
              label={liked() ? t("Remove from favorites") : t("Add to favorites")}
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
            <ArtView src={s.cover} radius={radius.card} fallbackIcon="radio" stands />
          </View>
          <View style={{ gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}>
            <Path parts={path().slice(0, -1)} accent={ink.accent} />
            <View style={[row, within, { gap: 10, flexWrap: "wrap" }]}>
              <Text style={[type.mono, within, { color: ink.accent, flexShrink: 1 }]}>
                {capitals(
                  [t("Live radio"), s.genre, compact() || !s.country ? "" : shownCountry(s.country)]
                    .filter(Boolean).join(
                      "  ·  ",
                    ),
                )}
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
                label={liked() ? t("Remove from favorites") : t("Add to favorites")}
                selected={liked()}
                press={() => favorite(s)}
              />
              {!saved()
                ? (
                  <Button
                    id="station-add"
                    small={compact()}
                    icon="plus"
                    label={keeping(s) ? t("Adding…") : t("Add to your stations")}
                    disabled={keeping(s)}
                    press={() => void keepStation(s)}
                  />
                )
                : (
                  <Button
                    id="station-remove"
                    small={compact()}
                    quiet
                    icon="close"
                    label={t("Remove station")}
                    press={remove}
                  />
                )}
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
        <MediaFacts cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section title={t("Now playing")}>
            <NowPlayingCard station={s} />
          </Section>
          <Section title={t("About")}>
            <View style={{ gap: 18 }}>
              <Facts
                rows={[
                  [t("Genre"), s.genre],
                  [t("Stream"), s.stream ?? ""],
                  [t("Playback"), t("Opens the public stream directly, without your Heya session")],
                ]}
              />
              {s.website
                ? (
                  <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                    <LinkChip name={t("Station website")} url={s.website} />
                  </View>
                )
                : null}
            </View>
          </Section>
          {similar().length
            ? (
              <View style={{ marginTop: -20 }}>
                <Rail
                  title={t("More {genre}", { genre: inside(s.genre) })}
                  id="similar-stations"
                  note={plural(similar().length, "{n} station", "{n} stations")}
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

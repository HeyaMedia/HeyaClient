// Discover: the public radio and podcast directories, on the Radio and
// Podcasts tabs of a server. A station plays before it is saved. A show is
// subscribed to first, because the server reads its feed.
import { computed, type JSX, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { capitals, inside, later, said, t } from "../i18n";
import { type ApiError, request } from "../api/client";
import { live } from "../api/live";
import {
  categoryShows,
  type DirectoryPodcast,
  type DirectoryStation,
  ensureCountries,
  homeCountry,
  nearbyStations,
  podcastCategories,
  type PodcastCategory,
  podcastSearch,
  popularShows,
  popularStations,
  radioCountries,
  radioGenres,
  radioLanguages,
  shownCountry,
  stationSearch,
  stationTags,
} from "../api/directory";
import { isSubscribed, previewId, savedShowId, showModel, showRecord } from "../api/podcasts";
import type { Station } from "../model";
import { addDirectoryStation, directoryStation, listenProblem, savedStation } from "../api/radio";
import { Button, Circle, Empty, Tap } from "../components/Controls";
import { SeeAll } from "../components/BrowseControls";
import { Card } from "../components/Cards";
import { Section } from "../components/Details";
import { Icon } from "../components/Icon";
import { FilterBar, Page, Rail } from "../components/Layout";
import { Path, type PathPart } from "../components/Path";
import { notify } from "../components/Toast";
import {
  openSection,
  openStation,
  openTitle,
  paused,
  playing,
  togglePause,
  tuneIn,
} from "../store";
import {
  cardWidth,
  compact,
  fieldText,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  ring,
  rounding,
  row,
  sunken,
  type,
} from "../theme";
import { Notice, Pick } from "./admin/parts";
import { Retry } from "../components/Retry";

export function SearchField(p: {
  id: string;
  label: string;
  value: string;
  change: (text: string) => void;
  submit: () => void;
  /** Fits a column narrower than a page, such as the sidebar. */
  narrow?: boolean;
}) {
  return (
    <View
      style={[row, {
        flex: 1,
        minWidth: p.narrow ? 0 : 200,
        maxWidth: 520,
        paddingLeft: 14,
        paddingRight: 4,
        gap: 10,
        height: 46,
        ...rounding.button,
        backgroundColor: ink.glass,
        ...sunken(),
      }]}
      focusWithinStyle={ring()}
    >
      <Icon name="search" size={17} color={ink.secondary} />
      <Input
        testID={p.id}
        accessibilityLabel={p.label}
        placeholder={p.label}
        value={p.value}
        onChange={(e) => p.change(e.value)}
        onSubmit={p.submit}
        submitBehavior="submit"
        autoCorrect={false}
        style={{
          flex: 1,
          height: 44,
          fontSize: fieldText(15),
          color: ink.text,
          caretColor: ink.accent,
          placeholderColor: ink.muted,
        }}
      />
      {p.value
        ? (
          <Circle
            id={p.id + "-clear"}
            label={t("Clear search")}
            icon="close"
            size={14}
            press={() => {
              p.change("");
              p.submit();
            }}
          />
        )
        : null}
    </View>
  );
}

/** The page around either directory: heading, search, filters, results and their states. */
export function Directory<T>(p: {
  eyebrow?: string;
  /** Where the page is, in place of the eyebrow. */
  path?: PathPart[];
  title: string;
  text: string;
  tools: JSX.Element;
  chips: JSX.Element | null;
  items: () => T[];
  keyOf: (item: T) => string;
  cell: (item: T) => JSX.Element;
  loading: () => boolean;
  error: () => ApiError | undefined;
  retry: () => void;
  clear: () => void;
  more?: () => (() => void) | undefined;
}) {
  const tile = () => cardWidth(mainWidth(), true);
  const waiting = () => p.loading() && !p.items().length;
  const none = () => !p.loading() && !p.error() && !p.items().length;
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 8 }}>
        <View style={row}>
          {p.path
            ? <Path parts={p.path} accent={ink.accent} />
            : <Text style={[type.mono, { color: ink.accent }]}>{p.eyebrow}</Text>}
        </View>
        <Text role="header" style={compact() ? type.page : type.display}>{p.title}</Text>
        <Text style={[type.body, { maxWidth: 640, color: ink.secondary }]}>{p.text}</Text>
      </View>
      <View
        style={[row, { gap: 10, flexWrap: "wrap", paddingHorizontal: inset(), paddingTop: 20 }]}
      >
        {p.tools}
      </View>
      <View style={{ paddingHorizontal: inset() - 5, paddingTop: 10 }}>{p.chips}</View>
      {p.error()
        ? (
          <View style={{ paddingHorizontal: inset(), paddingTop: 16 }}>
            <Notice
              id="directory-error"
              tone="poor"
              text={t("Could not read the directory. {error}", { error: listenProblem(p.error()) })}
              action={
                <Retry
                  small
                  id="directory-retry"
                  icon="restart"
                  label={t("Retry")}
                  press={p.retry}
                />
              }
            />
          </View>
        )
        : null}
      {waiting()
        ? (
          <Text
            accessibilityState={{ busy: true }}
            style={[type.mono, { color: ink.accent, paddingHorizontal: inset(), paddingTop: 24 }]}
          >
            {capitals(t("Searching…"))}
          </Text>
        )
        : null}
      {none()
        ? (
          <Empty
            title={t("Nothing found")}
            text={t("Try fewer words, or clear the filters.")}
            action={t("Clear search")}
            press={p.clear}
          />
        )
        : null}
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: 20,
          flexDirection: "row",
          flexWrap: "wrap",
          gap: gap(),
          rowGap: 22,
          opacity: p.loading() ? 0.6 : 1,
        }}
      >
        <Each of={p.items()} key={p.keyOf}>
          {(item) => <View style={{ width: tile() }}>{p.cell(item())}</View>}
        </Each>
      </View>
      {p.more?.()
        ? (
          <View style={{ alignItems: "center", paddingTop: 26 }}>
            <Button
              id="directory-more"
              label={p.loading() ? t("Loading…") : t("Show more")}
              disabled={p.loading()}
              press={() => p.more?.()?.()}
            />
          </View>
        )
        : null}
    </Page>
  );
}

export const countryName = (code: string) => {
  const found = radioCountries().find((c) => c.code === code);
  return found && shownCountry(found.name, code);
};

/** The heading of a start page without anything saved. The suggestions follow it. */
export function Welcome(p: { title: string; text: string }) {
  return (
    <View style={{ paddingHorizontal: inset(), paddingBottom: 6, gap: 6 }}>
      <Text style={type.section}>{p.title}</Text>
      <Text style={[type.body, { maxWidth: 640, color: ink.secondary }]}>{p.text}</Text>
    </View>
  );
}

/** A row of directory entries on a start page, with its loading and failed states. */
function Suggestions<T>(p: {
  id: string;
  title: string;
  note?: string;
  shelf: {
    items: () => T[];
    state: () => "new" | "loading" | "loaded" | "failed";
    ensure: () => void;
  };
  all: () => void;
  keyOf: (item: T) => string;
  cell: (item: T) => JSX.Element;
}) {
  p.shelf.ensure();
  const failed = computed(() => p.shelf.state() === "failed");
  const waiting = computed(() => p.shelf.state() === "loading");
  const some = computed(() => waiting() || p.shelf.items().length > 0);
  return (
    <View>
      {some()
        ? (
          <Rail
            title={p.title}
            id={p.id}
            note={p.note}
            more={p.all}
            extra={<SeeAll id={"see-all-" + p.id} label={inside(p.title)} press={p.all} />}
            items={p.shelf.items()}
            waiting={waiting()}
            itemWidth={cardWidth(mainWidth(), true)}
            keyOf={p.keyOf}
            cell={p.cell}
          />
        )
        : failed()
        ? (
          <View style={{ marginTop: 20 }}>
            <Section title={p.title}>
              <Notice
                id={p.id + "-error"}
                tone="fair"
                text={t("The public directory did not answer.")}
                action={
                  <Retry
                    small
                    id={p.id + "-retry"}
                    icon="restart"
                    label={t("Retry")}
                    press={p.shelf.ensure}
                  />
                }
              />
            </Section>
          </View>
        )
        : null}
    </View>
  );
}

/** Links into a directory: its genres, categories or countries. */
function Topics(p: {
  title: string;
  items: { id: string; label: string }[];
  open: (id: string) => void;
}) {
  return (
    <View style={{ marginTop: 28 }}>
      <Section title={p.title}>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Each of={p.items} key={(item) => item.id}>
            {(item) => (
              <Tap
                depth="raised"
                id={"find-" + item().id}
                label={item().label}
                press={() => p.open(item().id)}
                style={[row, {
                  minHeight: 44,
                  paddingHorizontal: 16,
                  borderRadius: radius.round,
                  backgroundColor: ink.surface,
                }]}
              >
                <Text style={[type.label, { color: ink.secondary }]}>{item().label}</Text>
              </Tap>
            )}
          </Each>
        </View>
      </Section>
    </View>
  );
}

// Stations --------------------------------------------------------------------

const adding = signal<readonly string[]>([]);
/** Runs one save per address at a time and says what went wrong. */
async function once(key: string, title: string, run: () => Promise<unknown>) {
  if (untracked(adding).includes(key)) return;
  adding.set([...untracked(adding), key]);
  try {
    await run();
  } catch (e) {
    notify(
      t("Could not add {title}. {listenProblem}", { title, listenProblem: listenProblem(e) }),
      {
        tone: "poor",
        action: { label: t("Retry"), run: () => void once(key, title, run) },
      },
    );
  } finally {
    adding.set(untracked(adding).filter((k) => k !== key));
  }
}

/** Saves a station of the directory, from its card or its page. */
export const keepStation = (s: Station) =>
  once(s.stream ?? "", s.title, async () => {
    await addDirectoryStation(s);
    notify(t("Added {title} to your stations.", { title: s.title }), { tone: "good" });
  });
export const keeping = (s: Station) => adding().includes(s.stream ?? "");

export function StationTile(p: { station: DirectoryStation; id: string }) {
  const s = p.station;
  const model = directoryStation(s);
  const saved = () => savedStation(model);
  const on = () => playing()?.station?.stream === s.stream_url;
  const quality = [s.codec, s.bitrate_kbps ? t("{n} kbit/s", { n: s.bitrate_kbps }) : ""]
    .filter(Boolean).join(" ");
  return (
    <View style={{ gap: 4 }}>
      <Card
        id={p.id}
        title={s.title}
        subtitle={[
          s.genre === s.country ? "" : s.genre,
          model.country && shownCountry(model.country),
        ].filter(Boolean)
          .join("  ·  ")}
        label={on() && !paused()
          ? t("Pause {title}", { title: s.title })
          : t("Play {title}", { title: s.title })}
        shape="square"
        icon="radio"
        src={s.image_url ?? undefined}
        badge={on() ? t("On air") : undefined}
        press={() => (on() ? togglePause() : tuneIn(model))}
      />
      <View style={[row, { gap: 4 }]}>
        <Tap
          id={"open-" + p.id}
          label={t("Open {title}", { title: s.title })}
          press={() => openStation(model)}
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
          <Text style={[type.meta, { flexShrink: 1, numberOfLines: 1, fontSize: 12 }]}>
            {quality || t("Details")}
          </Text>
          <Icon name="right" size={12} color={ink.muted} />
        </Tap>
        <Circle
          id={"add-" + p.id}
          label={saved()
            ? t("Open {title} in your stations", { title: s.title })
            : t("Add {title} to your stations", { title: s.title })}
          icon={saved() ? "check" : "plus"}
          size={16}
          selected={!!saved()}
          disabled={keeping(model)}
          color={saved() ? ink.accent : ink.secondary}
          press={() => (saved() ? openStation(model) : void keepStation(model))}
        />
      </View>
    </View>
  );
}

/** The directory's largest genres, and well-known ones until it answered. */
function topGenres() {
  const known = [...radioGenres.items()].sort((a, b) => b.stations - a.stations);
  return known.length ? known.slice(0, 24).map((g) => g.name) : stationTags;
}

/** The device's own country leads, then the largest. */
const countriesBySize = () => {
  const own = homeCountry();
  return [...radioCountries()].sort((a, b) =>
    Number(b.code === own) - Number(a.code === own) || b.stations - a.stations
  );
};

/** The directory on the Radio start page: popular stations, genres and countries. */
export function StationSuggestions() {
  void ensureCountries();
  untracked(radioGenres.ensure);
  const find = (change: { tag?: string; country?: string }) => {
    stationSearch.set({ q: "", tag: "", country: "", language: "", ...change });
    openSection("Radio", "Discover");
  };
  const largest = computed(() =>
    [...radioCountries()].sort((a, b) => b.stations - a.stations).slice(0, 16)
      .map((c) => ({ id: c.code, label: shownCountry(c.name, c.code) }))
  );
  const tile = (prefix: string, shelf: typeof popularStations) => (s: DirectoryStation) => (
    <StationTile
      station={s}
      id={prefix + untracked(shelf.items).findIndex((i) => i.stream_url === s.stream_url)}
    />
  );
  return (
    <View>
      <Suggestions
        id="nearby-stations"
        title={t("Popular in your country")}
        note={countryName(homeCountry())}
        shelf={nearbyStations}
        all={() => find({ country: untracked(homeCountry) })}
        keyOf={(s) => s.stream_url}
        cell={tile("nearby-", nearbyStations)}
      />
      <Suggestions
        id="popular-stations"
        title={t("Popular worldwide")}
        shelf={popularStations}
        all={() => find({})}
        keyOf={(s) => s.stream_url}
        cell={tile("popular-", popularStations)}
      />
      <Topics
        title={t("Find by genre")}
        items={topGenres().map((tag) => ({ id: tag, label: tag }))}
        open={(tag) => find({ tag })}
      />
      {largest().length
        ? (
          <Topics
            title={t("Find by country")}
            items={largest()}
            open={(country) => find({ country })}
          />
        )
        : null}
    </View>
  );
}

export function DiscoverStations() {
  void ensureCountries();
  untracked(radioLanguages.ensure);
  untracked(radioGenres.ensure);
  stationSearch.ensure();
  const query = stationSearch.query;
  const countries = () => [
    { id: "all", label: t("Everywhere") },
    ...countriesBySize().map((c) => ({ id: c.code, label: shownCountry(c.name, c.code) })),
  ];
  return (
    <Directory
      eyebrow={capitals(t("Radio-browser.info  ·  public directory"))}
      title={t("Discover stations")}
      text={t("Press a station to hear it. Add the ones you like to your stations.")}
      tools={
        <>
          <SearchField
            id="station-search"
            label={t("Search stations by name")}
            value={query().q}
            change={(q) => stationSearch.set({ q }, true)}
            submit={stationSearch.submit}
          />
          <Pick
            id="station-country"
            label={t("Country")}
            value={query().country || "all"}
            items={countries()}
            choose={(id) => stationSearch.set({ country: id === "all" ? "" : id })}
          />
          <Pick
            id="station-language"
            label={t("Language")}
            value={query().language || "all"}
            items={[
              { id: "all", label: t("Any language") },
              ...radioLanguages.items().map((l) => ({ id: l.name, label: l.name })),
            ]}
            choose={(id) => stationSearch.set({ language: id === "all" ? "" : id })}
          />
        </>
      }
      chips={
        <FilterBar
          items={[later("All"), ...topGenres()]}
          active={query().tag || "All"}
          choose={(tag) => stationSearch.set({ tag: tag === "All" ? "" : tag })}
        />
      }
      items={stationSearch.items}
      keyOf={(s) => s.stream_url}
      cell={(s) => (
        <StationTile
          station={s}
          id={"directory-" +
            untracked(stationSearch.items).findIndex((i) => i.stream_url === s.stream_url)}
        />
      )}
      loading={stationSearch.loading}
      error={stationSearch.error}
      retry={stationSearch.retry}
      clear={() => stationSearch.set({ q: "", tag: "", country: "", language: "" })}
      more={() => (stationSearch.hasMore() ? stationSearch.more : undefined)}
    />
  );
}

// Shows -----------------------------------------------------------------------

const followed = (feed: string, id?: string | null) => {
  const saved = savedShowId(feed, id);
  return !!saved && isSubscribed(saved);
};

/** Opens a show's page, also of one that the account does not follow. */
function openShow(s: DirectoryPodcast) {
  const saved = untracked(() => savedShowId(s.feed_url, s.saved));
  const record = saved ? showRecord(saved) : undefined;
  openTitle(
    record ? showModel(record) : {
      id: previewId(s.feed_url),
      kind: "podcast",
      title: s.title,
      publisher: s.publisher ?? "",
      genres: s.genre ? [s.genre] : [],
      summary: "",
      cover: s.image_url ?? "",
      episodes: [],
    },
  );
}

function ShowTile(p: { show: DirectoryPodcast; id: string }) {
  const s = p.show;
  return (
    <Card
      id={p.id}
      title={s.title}
      subtitle={s.publisher ?? s.genre ?? ""}
      shape="square"
      icon="podcast"
      src={s.image_url ?? undefined}
      badge={followed(s.feed_url, s.saved) ? t("Subscribed") : undefined}
      press={() => openShow(s)}
    />
  );
}

/** The directory on the Podcasts start page: the chart and the categories. */
export function ShowSuggestions() {
  void ensureCountries();
  const find = (category: PodcastCategory | "") => {
    podcastSearch.set({ q: "", category, country: "" });
    openSection("Podcasts", "Discover");
  };
  return (
    <View>
      <Suggestions
        id="popular-shows"
        title={t("Popular shows")}
        note={countryName(homeCountry())}
        shelf={popularShows}
        all={() => find("")}
        keyOf={(s) => s.feed_url}
        cell={(s) => (
          <ShowTile
            show={s}
            id={"popular-" +
              untracked(popularShows.items).findIndex((i) => i.feed_url === s.feed_url)}
          />
        )}
      />
      <Topics
        title={t("Find by category")}
        items={podcastCategories.map((c) => ({ id: c.id, label: said(c.label) }))}
        open={(id) => find(id as PodcastCategory)}
      />
    </View>
  );
}

/** The device's own country leads, also when it is not among the largest. */
function showCountries() {
  const own = homeCountry() || "US";
  return [
    { id: own, label: countryName(own) ?? own },
    ...radioCountries().filter((c) => c.code !== own).slice(0, 60)
      .map((c) => ({ id: c.code, label: shownCountry(c.name, c.code) })),
  ];
}

/** The account's own shows of a category, above its chart. */
function OwnShows(p: { category: PodcastCategory }) {
  const own = live(() =>
    request("GET", "/v1/podcasts", { query: { category: p.category, limit: 100 } })
  );
  const shows = () => own.data()?.items ?? [];
  const any = computed(() => shows().length > 0);
  return (
    <View>
      {any()
        ? (
          <View testID="own-category-shows" style={{ paddingHorizontal: 5, gap: 12 }}>
            <Text style={type.mono}>{capitals(t("Your shows"))}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: gap(), rowGap: 22 }}>
              <Each of={shows()} key={(s) => s.id}>
                {(s) => (
                  <View style={{ width: cardWidth(mainWidth(), true) }}>
                    <ShowTile
                      show={{
                        feed_url: s().feed_url,
                        title: s().title,
                        publisher: s().publisher,
                        image_url: s().image_url,
                        saved: s().id,
                      }}
                      id={"own-" + s().id}
                    />
                  </View>
                )}
              </Each>
            </View>
            <Text style={[type.mono, { paddingTop: 14 }]}>{capitals(t("Most popular"))}</Text>
          </View>
        )
        : null}
    </View>
  );
}

/** A category's chart, as its own page from the sidebar. */
export function CategoryShows(p: { category: PodcastCategory }) {
  void ensureCountries();
  const chart = categoryShows(p.category);
  chart.ensure();
  const label = said(podcastCategories.find((c) => c.id === p.category)?.label) ?? p.category;
  const country = () => chart.query().country || homeCountry() || "US";
  return (
    <Directory
      eyebrow={capitals(t("Apple podcasts  ·  category"))}
      title={label}
      text={t("The most popular shows of this category.")}
      tools={
        <Pick
          id="podcast-country"
          label={t("Country")}
          value={country()}
          items={showCountries()}
          choose={(id) => chart.set({ country: id })}
        />
      }
      chips={<OwnShows category={p.category} />}
      items={chart.items}
      keyOf={(s) => s.feed_url}
      cell={(s) => (
        <ShowTile
          show={s}
          id={"directory-" + untracked(chart.items).findIndex((i) => i.feed_url === s.feed_url)}
        />
      )}
      loading={chart.loading}
      error={chart.error}
      retry={chart.retry}
      clear={() => chart.set({ country: "" })}
    />
  );
}

export function DiscoverShows() {
  void ensureCountries();
  podcastSearch.ensure();
  const query = podcastSearch.query;
  const country = () => query().country || homeCountry() || "US";
  const labels = [later("Popular"), ...podcastCategories.map((c) => c.label)];
  const chosen = () => podcastCategories.find((c) => c.id === query().category)?.label ?? labels[0];
  const searching = () => !!query().q.trim();
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Directory
        eyebrow={capitals(t("Apple podcasts  ·  public directory"))}
        title={t("Discover podcasts")}
        text={t("Search for a show, or see what is popular in a category.")}
        tools={
          <>
            <SearchField
              id="podcast-search"
              label={t("Search podcasts")}
              value={query().q}
              change={(q) => podcastSearch.set({ q }, true)}
              submit={podcastSearch.submit}
            />
            <Pick
              id="podcast-country"
              label={t("Country")}
              value={country()}
              items={showCountries()}
              choose={(id) => podcastSearch.set({ country: id })}
            />
          </>
        }
        chips={searching() ? null : (
          <FilterBar
            items={labels}
            active={chosen()}
            choose={(label) =>
              podcastSearch.set({
                category: podcastCategories.find((c) => c.label === label)?.id ?? "",
              })}
          />
        )}
        items={podcastSearch.items}
        keyOf={(s) => s.feed_url}
        cell={(s) => (
          <ShowTile
            show={s}
            id={"directory-" +
              untracked(podcastSearch.items).findIndex((i) => i.feed_url === s.feed_url)}
          />
        )}
        loading={podcastSearch.loading}
        error={podcastSearch.error}
        retry={podcastSearch.retry}
        clear={() => podcastSearch.set({ q: "", category: "", country: "" })}
      />
    </View>
  );
}

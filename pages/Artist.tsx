import { useFacts } from "../api/facts";
import { BesideFacts } from "../components/ItemFacts";
import { factLine } from "../components/factLine";
import { playFrom, seedRadio } from "../components/PlayFrom";
import { useArtTone } from "../components/ArtTone";
import { ItemMenu } from "./admin/ItemMenu";
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, later, number, plural, t, tx } from "../i18n";
import { fromServer } from "../i18n/server";
import { albumQueue, count, longDate, type Playable, runtime, trackQuality } from "../library";
import type { Album, Artist, Rating } from "../model";
import { artists, hydrate, hydrateAll } from "../api/catalog";
import { describe, failure, sessionVersion } from "../api/client";
import {
  type ArtistCatalog,
  artistCatalog,
  type ArtistCredit,
  artistCredits,
  similar,
  type SonicMatch,
} from "../api/music";
import {
  isLovedAlbum,
  isLovedArtist,
  openAlbum,
  openSection,
  openTitle,
  queueSourceForPage,
  saved,
  start,
  toggleLovedAlbum,
  toggleLovedArtist,
  trackId,
} from "../store";
import {
  compact,
  handheld,
  headline,
  ink,
  inset,
  low,
  mainWidth,
  radius,
  rounding,
  row,
  type,
  width,
} from "../theme";
import { Button, Circle, Second, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { Enlarge } from "../components/Enlarge";
import { type Cell, Facts, LinkChip, Section } from "../components/Details";
import {
  type AlbumEdition,
  editionCell,
  editionKey,
  editionQuality,
  editionTracks,
} from "../components/Editions";
import { PlayBar, type PlayCell } from "../components/PlayBar";
import { FilterBar } from "../components/Layout";
import { ArtistFigure, ArtistName, Moods, Sources, useScenes } from "../components/ArtistArt";
import { CollapsingPage, pageScroll } from "../components/Hero";
import { useBiography } from "../api/biography";
import { LongText } from "../components/LongText";
import { Path, PathBar, type PathPart } from "../components/Path";
import { MissingAlbums } from "../components/MissingAlbums";
import {
  AlbumCredits,
  creditsByRole,
  trackNotes,
  useMusicDetail,
} from "../components/MusicCredits";
import { notify } from "../components/Toast";
import { printedNumbers, TrackRow, Tracks } from "../components/Tracks";
import {
  Action,
  addNext,
  addSongs,
  addToQueue,
  PlaylistActions,
  tell,
  toggleList,
} from "../components/Cards";
import {
  artistQueue,
  artistSongs,
  releasesOf,
  serverShuffle,
  shuffle,
  tracksIn,
} from "./music/play";
import { Frame } from "./Music";
import { ReleaseRail } from "./music/Cards";
import { Band, MusicVideos, Rate } from "./ArtistExtras";
import { ArtistNews } from "./music/ArtistNews";
import { ArtistConcerts } from "./music/Concerts";
import { ReleaseGrid, SimilarArtists } from "./music/ArtistShelves";
import { Retry } from "../components/Retry";

const fiveStar = (r: Rating) => number(r.value, 1) + " / 5";

// The artist's popular songs and releases, matched to the library, with the
// owned ones ready to play or open.
function useCatalog(id: string) {
  const catalog = signal<ArtistCatalog | null>(null);
  const songs = signal(new Map<string, Playable>());
  async function load() {
    const version = sessionVersion();
    const page = await artistCatalog(id);
    const tracks = [
      ...page.top_tracks.flatMap((entry) => entry.track_id ?? []),
      ...page.played.map((entry) => entry.track_id),
    ];
    const ids = [...new Set(tracks)];
    const found = (await hydrateAll(ids)).flatMap((model) => model.tracksOn("results"));
    if (version !== sessionVersion()) return;
    songs.set(new Map(found.map((entry) => [entry.serverAudio!.id, entry])));
    catalog.set(page);
  }
  // The page is complete without it: a server without the route shows none.
  untracked(() => void load().catch(() => {}));
  const known = (ids: (string | null | undefined)[]) =>
    [...new Set(ids)].flatMap((id) => (id ? songs().get(id) : undefined) ?? []);
  const chart = computed(() => known((catalog()?.top_tracks ?? []).map((entry) => entry.track_id)));
  const played = computed(() => known((catalog()?.played ?? []).map((entry) => entry.track_id)));
  return { catalog, chart, played };
}

const songViews = (): string[] => [later("Popular"), later("Your most played")];
/** Popular songs in the chart's order, and what this listener plays most. */
function TopSongs(p: { artist: Artist; from: ReturnType<typeof useCatalog> }) {
  const { chart, played } = p.from;
  const picked = signal("");
  const views = computed(() => songViews().filter((_, i) => (i ? played() : chart()).length > 0));
  const view = () => views().includes(picked()) ? picked() : views()[0];
  const all = signal(false);
  const songs = () => view() === songViews()[1] ? played() : chart();
  const shown = () => songs().slice(0, all() ? 20 : 5);
  const some = computed(() => views().length > 0);
  // A popular song goes on with the next ones, then with the artist's others.
  const play = (song: Playable, index: number) => {
    const source = queueSourceForPage(p.artist.title);
    if (view() === songViews()[1]) return start(songs(), index, true, { source });
    void playFrom(() => artistQueue(p.artist.id), (items) => {
      const at = items.findIndex((item) => trackId(item) === trackId(song));
      start(items, Math.max(0, at), true, { source });
    });
  };
  return (
    <>
      {some()
        ? (
          <Section
            mono
            title={view() === songViews()[1] ? t("Your most played") : t("Popular songs")}
            note={view() === songViews()[1] ? t("by your plays") : t("in your library")}
          >
            <View style={{ gap: 6 }}>
              {views().length > 1
                ? (
                  <View style={{ marginHorizontal: -5 }}>
                    <FilterBar items={views()} active={view()} choose={(v) => picked.set(v)} />
                  </View>
                )
                : null}
              <View>
                <Each of={shown()} key={(entry) => entry.id}>
                  {(entry, i) => (
                    <TrackRow
                      number={i() + 1}
                      item={entry()}
                      showArt
                      columns
                      quality
                      // On the artist's own page the album says more than the name again.
                      description={entry().album?.title}
                      press={() => play(entry(), i())}
                    />
                  )}
                </Each>
              </View>
              {songs().length > 5
                ? (
                  <View style={{ alignItems: "flex-start" }}>
                    <Button
                      small
                      quiet
                      id="more-top-songs"
                      label={all()
                        ? t("Show fewer")
                        : t("Show all {value}", { value: Math.min(20, songs().length) })}
                      press={() => all.update((v) => !v)}
                    />
                  </View>
                )
                : null}
            </View>
          </Section>
        )
        : null}
    </>
  );
}

// Catalog credits and sampled sound are independent evidence. A missing
// analysis must not hide guests on an album or make names into links.
function Connections(p: { id: string; name?: string; album?: boolean }) {
  const credits = signal<ArtistCredit[]>([]);
  // An album's sound neighbours are albums; their cards come from the catalog.
  const albums = signal<{ artist: Artist; album: Album }[]>([]);
  const owned = signal<Artist[]>([]);
  const problem = signal("");
  const loading = signal(false);
  async function load() {
    const version = sessionVersion();
    const id = p.id;
    const current = () => version === sessionVersion() && id === p.id;
    loading.set(true);
    problem.set("");
    try {
      const [people, sound] = await Promise.all([
        p.album ? [] : artistCredits(id).catch((e) => {
          if (current()) problem.set(describe(e));
          return [] as ArtistCredit[];
        }),
        // SimilarArtists reads an artist's own neighbours.
        !p.album ? [] : similar(id).catch((e) => {
          if (current() && failure(e).status !== 404) problem.set(describe(e));
          return [] as SonicMatch[];
        }),
      ]);
      if (!current()) return;
      const ids = [...new Set(people.map((item) => item.id))];
      const artists = ids.length
        ? (await hydrate(ids)).titlesOn("results").filter((entry): entry is Artist =>
          entry.kind === "artist"
        )
        : [];
      if (!current()) return;
      owned.set(artists);
      // The same artist can be in two libraries. That is no collaboration.
      const self = p.name?.toLowerCase();
      credits.set(
        people.filter((item) =>
          artists.some((a) => a.id === item.id) && item.title.toLowerCase() !== self
        ),
      );
      if (p.album && sound.length) {
        const found = (await hydrate(sound.slice(0, 12).map((item) => item.id))).albumsOn(
          "results",
        );
        if (current()) albums.set(found);
      }
    } catch (e) {
      if (current()) problem.set(describe(e));
    } finally {
      if (current()) loading.set(false);
    }
  }
  untracked(() => void load());
  return (
    <>
      {!p.album && credits().length
        ? (
          <View style={{ gap: 10 }}>
            <Text style={[type.mono, { color: ink.accent }]}>
              {capitals(t("Credited together"))}
            </Text>
            <Each of={credits()} key={(credit) => credit.id}>
              {(credit) => (
                <Tap
                  label={credit().title + ", " + credit().role + ", " + credit().album}
                  press={() => {
                    const artist = owned().find((a) => a.id === credit().id);
                    if (artist) openTitle(artist);
                  }}
                  style={[row, { minHeight: 44, gap: 8 }]}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={[type.label, { color: ink.accent }]}>{credit().title}</Text>
                    <Text style={type.meta}>{credit().role + " · " + credit().album}</Text>
                  </View>
                  <Icon name="right" size={14} color={ink.muted} />
                </Tap>
              )}
            </Each>
          </View>
        )
        : null}
      {/* Sound neighbours show as artwork rails, as Hibiki shows them. */}
      {p.album && albums().length > 0
        ? (
          <View style={{ marginTop: -20 }}>
            <ReleaseRail
              name={t("Albums with a similar sound")}
              note={t("by sound")}
              items={albums()}
              available={mainWidth()}
            />
          </View>
        )
        : null}
      {loading() || problem()
        ? (
          <View style={[row, { paddingHorizontal: p.album ? inset() : 0, gap: 8 }]}>
            <Text style={[type.meta, { flex: 1 }]}>
              {loading() ? t("Finding related music…") : problem()}
            </Text>
            {!loading() ? <Retry small label={t("Retry")} press={() => void load()} /> : null}
          </View>
        )
        : null}
    </>
  );
}

export function ArtistPage(p: { artist: Artist; library?: Artist[] }) {
  // The page stays while new copies of the artist arrive.
  const artist = computed(() => p.artist);
  const matched = useCatalog(untracked(artist).id);
  const details = signal(false);
  const facts = useFacts(() => artist().server?.id);
  // Older servers only have the separate membership route.
  const legacyBand = computed(() => {
    const answer = facts();
    if (!artist().server || answer === null) return true;
    return answer?.state === "ready" && !answer.members?.items.length &&
      !answer.other_bands?.items.length;
  });
  const songCount = computed(() => artist().albums.reduce((n, album) => n + tracksIn(album), 0));
  const play = () => {
    const source = queueSourceForPage(artist().title);
    void playFrom(
      () => artistQueue(artist().id),
      (items) => start(items, 0, true, { source }),
    );
  };
  const mix = () => {
    const source = queueSourceForPage(artist().title);
    void playFrom(() => serverShuffle(artist().id), source);
  };
  const queue = () => (void playFrom(() => artistSongs(artist().id), addToQueue));
  const next = () => (void playFrom(() => artistSongs(artist().id), addNext));
  const albums = computed(() =>
    artist().albums.filter((a) => a.type === "Album").map((album) => ({ artist: artist(), album }))
  );
  const singles = computed(() =>
    artist().albums.filter((a) => a.type !== "Album").map((album) => ({ artist: artist(), album }))
  );
  const cells = computed(() => {
    const cells: Cell[] = [];
    if (artist().fans) cells.push({ label: t("Deezer fans"), value: count(artist().fans!) });
    if (artist().listeners) {
      cells.push({
        label: "Last.fm",
        value: count(artist().listeners!),
        note: plural([artist().plays ?? 0, count(artist().plays ?? 0)], "{n} plays", "{n} plays"),
      });
    }
    if (artist().server?.play_count) {
      const last = artist().server!.last_played_at;
      cells.push({
        label: t("Your plays"),
        value: count(artist().server!.play_count!),
        note: last ? longDate(last.slice(0, 10)) : undefined,
      });
    }
    cells.push({
      label: t("In library"),
      value: plural(releasesOf(artist()), "{n} release", "{n} releases"),
      note: plural(songCount(), "{n} song", "{n} songs"),
    });
    if (artist().area) {
      cells.push({
        label: tx("the place an artist comes from", "From"),
        value: artist().area!,
        note: artist().category,
      });
    }
    if (artist().rating) {
      cells.push({
        label: t("Rating"),
        value: fiveStar(artist().rating!),
        note: plural(
          [artist().rating!.votes ?? 0, count(artist().rating!.votes ?? 0)],
          "{n} votes",
          "{n} votes",
        ),
      });
    }
    return cells.map((c): [string, string] => [
      c.label,
      [c.value, c.note].filter(Boolean).join(" · "),
    ]);
  });
  const since = computed(() => {
    const person = artist().category === "Person";
    const began = person
      ? longDate(artist().begin ?? "")
      : /^\d{4}/.exec(artist().begin ?? "")?.[0];
    return began ? (person ? t("Born {began}", { began }) : t("Formed {began}", { began })) : "";
  });
  const backdrop = computed(() => artist().backdrop ?? artist().portrait);
  const y = pageScroll();
  const atTop = signal(true);
  const scene = useScenes(() => artist().id, backdrop, atTop);
  const moods = computed(() => artist().moods ?? []);
  const hasMoods = computed(() => moods().length > 0);
  const framed = computed(() => !!artist().portrait && !compact());
  const onPhoto = computed(() => compact() && !!artist().backdrop);
  const described = computed(() => !!(since() || artist().genres.length));
  const biography = useBiography(artist);
  const summary = biography.text;
  const named = computed(() => !!(artist().sources?.length || biography.source()));
  const playable = computed(() => songCount() > 0);
  const hasAlbums = computed(() => albums().length > 0);
  const hasSingles = computed(() => singles().length > 0);
  const linked = computed(() => !!artist().sites?.length);
  const parts = (): PathPart[] => [
    { id: "go-to-music", label: t("Music"), open: () => openSection("Music") },
    { id: "go-to-artist", label: artist().title },
  ];
  const tone = useArtTone(() => [artist().portrait, artist().backdrop]);
  const love = () => (
    <Circle
      filled
      id="love-artist"
      icon={isLovedArtist(artist().id) ? "heartFilled" : "heart"}
      color={isLovedArtist(artist().id) ? tone().accent : undefined}
      label={isLovedArtist(artist().id)
        ? t("Remove from loved artists")
        : t("Add to loved artists")}
      press={() => void toggleLovedArtist(artist().id).then((failed) => tell(failed))}
    />
  );
  const menu = () => (
    <ItemMenu
      id={artist().id}
      library={artist().server?.library_id}
      kind="artist"
      title={artist().title}
    >
      {playable()
        ? (
          <>
            <Action icon="playNext" label={t("Play next")} run={next} />
            <Action icon="queue" label={t("Add to queue")} run={queue} />
          </>
        )
        : null}
      <Action
        icon={saved().includes(artist().id) ? "bookmark" : "plus"}
        label={saved().includes(artist().id) ? t("Remove from my list") : t("Add to my list")}
        run={() => toggleList(artist().id)}
      />
    </ItemMenu>
  );
  return (
    <Frame active="Artists" art={backdrop()}>
      <CollapsingPage
        at={360}
        tone={[artist().portrait, artist().backdrop]}
        art={backdrop}
        scene={scene}
        onHeader={(shown) => atTop.set(shown)}
        y={y}
        position="50% 30%"
        bar={
          <>
            <PathBar parts={parts()} art={artist().portrait} shape="round" />
            {playable()
              ? (
                <Button
                  small
                  primary
                  icon="play"
                  label={handheld() ? t("Play") : t("Play artist")}
                  press={play}
                />
              )
              : null}
            {love()}
            {menu()}
          </>
        }
      >
        <View style={{ minHeight: low() ? 0 : 360, justifyContent: "flex-end" }}>
          <ArtistFigure art={artist().figure} y={y} />
          <View
            style={{
              paddingHorizontal: inset(),
              gap: 13,
              paddingBottom: low() ? 12 : 22,
              // On a narrow window the figure stands above the text.
              paddingTop: low()
                ? 14
                : !compact()
                ? 60
                : artist().figure
                ? 176
                : artist().backdrop
                ? 116
                : 60,
            }}
          >
            {/* The portrait sits beside the name, as Hibiki shows it. */}
            <View style={[row, { gap: 26, alignItems: "flex-end" }]}>
              {framed()
                ? (
                  <View
                    style={{
                      width: low() ? 104 : 168,
                      aspectRatio: 1,
                      flexShrink: 0,
                      ...rounding.card,
                      overflow: "hidden",
                    }}
                  >
                    <Enlarge src={artist().portrait!} name={artist().title} radius={radius.card} />
                  </View>
                )
                : null}
              <View style={{ flex: 1, minWidth: 0, gap: low() ? 6 : 13 }}>
                <View
                  style={[
                    row,
                    { gap: 6, flexWrap: "wrap" },
                    // Its own ground on a phone, where the photo behind it can be as bright.
                    onPhoto()
                      ? {
                        alignSelf: "flex-start",
                        paddingLeft: 12,
                        paddingRight: 14,
                        borderRadius: radius.round,
                        backgroundColor: ink.artPill,
                      }
                      : {},
                  ]}
                >
                  <Path parts={parts().slice(0, 1)} accent={onPhoto() ? ink.onArt : undefined} />
                  <Text
                    style={[type.mono, { fontSize: 10, color: onPhoto() ? ink.onArt : ink.muted }]}
                  >
                    {capitals(
                      [t("Artist"), artist().category, artist().area].filter(Boolean).join("  ·  "),
                    )}
                  </Text>
                </View>
                <ArtistName artist={artist()} />
                {described()
                  ? (
                    <Text style={type.label}>
                      {[since(), ...artist().genres.slice(0, 2)].filter(Boolean).join("  ·  ")}
                    </Text>
                  )
                  : null}
                {summary()
                  ? (
                    <View style={{ maxWidth: 540 }}>
                      <LongText
                        id="biography-more"
                        text={summary()}
                        lines={low() ? 1 : 3}
                        letters={compact() ? 48 : 78}
                      />
                    </View>
                  )
                  : null}
                {hasMoods() ? <Moods names={moods()} /> : null}
                {named()
                  ? <Sources pictures={artist().sources ?? []} text={biography.source()} />
                  : null}
              </View>
            </View>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {playable()
                ? (
                  <>
                    <Button
                      primary
                      icon="play"
                      id="play-artist"
                      wide
                      label={t("Play")}
                      detail={capitals(plural(songCount(), "{n} song", "{n} songs"))}
                      press={play}
                    />
                    <Second
                      id="shuffle-artist"
                      icon="shuffle"
                      label={t("Shuffle")}
                      press={mix}
                    />
                    <Second
                      icon="radio"
                      label={t("Radio")}
                      press={() =>
                        seedRadio(
                          artist().id,
                          queueSourceForPage(t("{title} radio", { title: artist().title })),
                        )}
                    />
                  </>
                )
                : null}
              {love()}
              <Rate id={artist().id} what="artist" />
              <Second
                id="artist-details"
                icon="info"
                label={details() ? t("Hide details") : t("Show details")}
                press={() => details.update((shown) => !shown)}
              />
              {menu()}
            </View>
          </View>
        </View>
        <View style={{ gap: 30, paddingTop: 26 }}>
          <BesideFacts
            answer={details() ? facts() : null}
            aside={details() && (
              <View testID="artist-facts" style={{ gap: 24 }}>
                <View style={{ gap: 16 }}>
                  <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Artist"))}</Text>
                  <Facts rows={cells()} />
                </View>
                <Connections id={artist().id} name={artist().title} />
                {linked()
                  ? (
                    <View style={{ gap: 12 }}>
                      <Text style={[type.mono, { color: ink.accent }]}>
                        {capitals(t("Listen elsewhere"))}
                      </Text>
                      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                        <Each of={artist().sites} key={(s) => s.name}>
                          {(s) => <LinkChip name={s().name} url={s().url} />}
                        </Each>
                      </View>
                    </View>
                  )
                  : null}
              </View>
            )}
          >
            <View style={{ gap: 30 }}>
              <TopSongs artist={artist()} from={matched} />
              {hasAlbums()
                ? <ReleaseGrid id="releases" title={t("Albums")} items={albums()} />
                : null}
              {hasSingles()
                ? <ReleaseGrid id="singles" title={t("Singles and EPs")} items={singles()} />
                : null}
            </View>
          </BesideFacts>
          <MissingAlbums groups={() => matched.catalog()?.discography ?? []} />
          <MusicVideos id={artist().id} />
          <ArtistConcerts id={artist().id} name={artist().title} />
          <ArtistNews id={artist().id} />
          {legacyBand() ? <Band id={artist().id} /> : null}
          <SimilarArtists artist={artist()} library={p.library ?? artists()} />
        </View>
      </CollapsingPage>
    </Frame>
  );
}

export function AlbumPage(p: { artist: Artist; album: Album }) {
  // The page stays while new copies of the album arrive.
  const artist = computed(() => p.artist);
  const album = computed(() => artist().albums.find((a) => a.id === p.album.id) ?? p.album);
  const own = computed(() => albumQueue(artist(), album()));
  const others = computed(() =>
    artist().albums.filter((a) => a.id !== album().id).map((a) => ({ artist: artist(), album: a }))
  );
  const music = useMusicDetail(untracked(album).id);
  const facts = useFacts(() => album().server?.id);
  // The page shows the whole album until someone chooses an edition. An album
  // that is exactly its preferred edition counts as that one.
  const editions = () => music?.()?.editions ?? [];
  const chosen = signal<{ key: string; tracks: Playable[] } | null>(null);
  const tracks = () => chosen()?.tracks ?? own();
  const plain = computed(() => {
    const first = editions().find((e) => e.preferred);
    const ids = new Set(own().map(trackId));
    return first && first.tracks.length === ids.size &&
        first.tracks.every((entry) => ids.has(entry.track_id))
      ? editionKey(first)
      : "";
  });
  const shownEdition = () => chosen()?.key ?? plain();
  const wanted = { turn: 0 };
  async function choose(edition?: AlbumEdition) {
    const turn = ++wanted.turn;
    if (!edition) return chosen.set(null);
    if (editionKey(edition) === untracked(shownEdition)) return;
    try {
      const items = await editionTracks(edition, own());
      if (turn === wanted.turn && items.length) {
        chosen.set({ key: editionKey(edition), tracks: items });
      }
    } catch {
      if (turn === wanted.turn) notify(t("Could not load this edition."), { tone: "poor" });
    }
  }
  const notes = computed(() => {
    const detail = music?.();
    return detail && trackNotes(detail, tracks().map(trackId), artist().title);
  });
  // Printed credits also give the track ranges for the edition on screen.
  const credited = computed(() => {
    const detail = music();
    return !!detail && creditsByRole(detail, tracks().map(trackId), artist().title).length > 0;
  });
  const showPrinted = signal(false);
  // Another edition has its own order, so its rows count from one.
  const printed = computed(() =>
    printedNumbers(
      chosen() ? [] : album().tracks.map((entry) => ({
        id: entry.id,
        number: entry.server?.number ?? undefined,
        disc: entry.server?.disc ?? undefined,
      })),
    )
  );
  const headings = computed(() => {
    const works = notes()?.headings ?? {};
    const { discs } = printed();
    const all = { ...works };
    for (const [id, disc] of Object.entries(discs)) {
      all[id] = [disc, works[id]].filter(Boolean).join("  ·  ");
    }
    return all;
  });
  const linked = computed(() => !!album().sites?.length);
  const more = computed(() => others().length > 0);
  const several = computed(() => tracks().length > 1);
  /** The quality of the edition that shows, or the best one of the whole album. */
  const quality = () => {
    const edition = editions().find((e) => editionKey(e) === chosen()?.key);
    return edition ? editionQuality(edition.quality) : album().quality;
  };
  const cells = () => {
    const list: PlayCell[] = [];
    if (album().released || album().year) {
      list.push({
        label: t("Released"),
        value: album().released ? longDate(album().released!) : String(album().year),
      });
    }
    list.push({ label: t("Songs"), value: String(tracks().length), note: runtime(tracks()) });
    if (quality()) {
      list.push({
        label: t("Quality"),
        value: quality()!,
        color: tone().accent,
        note: chosen() ? undefined : t("Best file"),
      });
    }
    if (album().server?.play_count) {
      const last = album().server!.last_played_at;
      list.push({
        label: t("Your plays"),
        value: count(album().server!.play_count!),
        note: last ? longDate(last.slice(0, 10)) : undefined,
      });
    }
    if (album().rating) {
      list.push({
        label: t("Rating"),
        value: fiveStar(album().rating!),
        note: t("MusicBrainz  ·  {votes} votes", { votes: album().rating!.votes ?? 0 }),
      });
    }
    const edition = editionCell({
      album: album().title,
      editions: editions(),
      shown: shownEdition(),
      whole: plain() ? 0 : own().length,
      choose: (e) => void choose(e),
    });
    // At the right end; first where the bar is wider than the window.
    if (edition && compact()) list.unshift(edition);
    else if (edition) list.push(edition);
    return list;
  };
  /** Beside the cover, smaller buttons keep the row in one line. */
  const tight = () => compact() || low() || mainWidth() < 760;
  const parts = (): PathPart[] => [
    { id: "go-to-music", label: t("Music"), open: () => openSection("Music") },
    { id: "go-to-artist", label: artist().title, open: () => openTitle(artist()) },
    {
      id: "go-to-album",
      label: album().title,
      what: later("album"),
      places: artist().albums.map((a) => ({
        id: a.id,
        label: [a.title, a.year].filter(Boolean).join("  ·  "),
        current: a.id === album().id,
      })),
      choose: (id) => {
        const chosen = artist().albums.find((a) => a.id === id);
        if (chosen && id !== album().id) openAlbum(artist(), chosen);
      },
    },
  ];
  const tone = useArtTone(() => [album().cover]);
  const tall = () => handheld() && !low();
  const love = () => (
    <Circle
      filled
      id="love-album"
      icon={isLovedAlbum(album().id) ? "heartFilled" : "heart"}
      color={isLovedAlbum(album().id) ? tone().accent : undefined}
      label={isLovedAlbum(album().id) ? t("Remove from loved albums") : t("Add to loved albums")}
      press={() => void toggleLovedAlbum(album().id).then((failed) => tell(failed))}
    />
  );
  const menu = () => (
    <ItemMenu
      id={album().id}
      library={album().server?.library_id}
      kind="album"
      title={album().title}
    >
      <Action icon="playNext" label={t("Play next")} run={() => addNext(tracks())} />
      <Action icon="queue" label={t("Add to queue")} run={() => addToQueue(tracks())} />
      <PlaylistActions add={(list) => void addSongs(list, tracks().map(trackId))} />
    </ItemMenu>
  );
  return (
    <Frame active="Albums" art={album().cover}>
      <CollapsingPage
        at={300}
        tone={[album().cover]}
        // The artist's photo stays behind the album, as Hibiki shows it.
        art={() => artist().backdrop}
        glow={() => album().cover}
        position="50% 25%"
        bar={
          <>
            <PathBar parts={parts()} art={album().cover} shape="square" />
            <Button
              small
              primary
              icon="play"
              label={t("Play")}
              press={() =>
                start(tracks(), 0, true, {
                  album: album().id,
                  source: queueSourceForPage(album().title),
                })}
            />
            {love()}
            {menu()}
          </>
        }
      >
        <View>
          <View
            style={[
              row,
              {
                gap: compact() ? 17 : 33,
                // On a phone the cover stands large above its name.
                ...(tall() && { flexDirection: "column", alignItems: "stretch" }),
                paddingHorizontal: inset(),
                paddingTop: low() ? 14 : compact() ? 22 : 34,
                paddingBottom: low() ? 12 : 26,
              },
            ]}
          >
            <View
              style={{
                width: tall() ? Math.min(280, width() * 0.64) : low() || compact() ? 118 : 224,
                aspectRatio: 1,
                alignSelf: tall() ? "center" : undefined,
              }}
            >
              <Enlarge
                src={album().cover}
                name={album().title}
                radius={radius.card}
                fallback={album().title}
              />
            </View>
            <View
              style={{
                gap: low() ? 5 : 12,
                flex: tall() ? undefined : 1,
                alignItems: tall() ? "center" : "flex-start",
              }}
            >
              <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                <Path parts={parts().slice(0, 2)} />
                <Text style={[type.mono, { fontSize: 10 }]}>
                  {capitals(fromServer(album().type))}
                </Text>
              </View>
              <Text
                role="header"
                style={[
                  headline(album().title, low() ? type.page : undefined),
                  tall() && { textAlign: "center" },
                ]}
              >
                {album().title}
              </Text>
              {album().server?.known_as
                ? (
                  <Text testID="album-known-as" style={[type.body, { color: ink.muted }]}>
                    {album().server!.known_as}
                  </Text>
                )
                : null}
              <Text style={type.meta}>
                {factLine([
                  album().year,
                  plural(tracks().length, "{n} song", "{n} songs"),
                  runtime(tracks()),
                  quality(),
                ])}
              </Text>
              <View
                style={[
                  row,
                  { gap: 10, flexWrap: "wrap" },
                  tall() && { alignSelf: "stretch", justifyContent: "center" },
                ]}
              >
                <Button
                  id="album-play"
                  wide
                  label={t("Play")}
                  detail={capitals(plural(tracks().length, "{n} song", "{n} songs"))}
                  primary
                  small={tight()}
                  icon="play"
                  press={() =>
                    start(tracks(), 0, true, {
                      album: album().id,
                      source: queueSourceForPage(album().title),
                    })}
                />
                {several()
                  ? (
                    <Second
                      label={t("Shuffle")}
                      small={tight()}
                      icon="shuffle"
                      press={() => shuffle(tracks(), queueSourceForPage(album().title))}
                    />
                  )
                  : null}
                <Second
                  small={compact()}
                  icon="radio"
                  label={t("Radio")}
                  press={() =>
                    seedRadio(
                      album().id,
                      queueSourceForPage(t("{title} radio", { title: album().title })),
                    )}
                />
                {love()}
                <Rate id={album().id} what="album" />
                {menu()}
              </View>
            </View>
          </View>
        </View>
        <PlayBar cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <BesideFacts answer={facts()}>
            <Section mono title={t("Songs")} count={tracks().length}>
              <View>
                {
                  /* The header and Quality cell already give one quality; rows name
                  theirs only where the files differ. */
                }
                <Tracks
                  items={tracks()}
                  quality={new Set(tracks().map(trackQuality)).size > 1}
                  album={album().id}
                  notes={notes()?.notes}
                  headings={headings()}
                  numbers={printed().numbers}
                />
              </View>
            </Section>
          </BesideFacts>
          {credited()
            ? facts()?.credits?.some((group) => group.items.length) && !showPrinted()
              ? (
                <View style={{ paddingHorizontal: inset(), alignItems: "flex-start" }}>
                  <Button
                    quiet
                    id="album-printed-credits"
                    icon="right"
                    label={t("Credits")}
                    press={() => showPrinted.set(true)}
                  />
                </View>
              )
              : <AlbumCredits music={music()!} tracks={tracks()} artist={artist().title} />
            : null}
          <Connections id={album().id} album />
          {linked()
            ? (
              <Section mono title={t("Listen elsewhere")}>
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Each of={album().sites} key={(s) => s.name}>
                    {(s) => <LinkChip name={s().name} url={s().url} />}
                  </Each>
                </View>
              </Section>
            )
            : null}
          {more()
            ? (
              <View style={{ marginTop: -20 }}>
                <ReleaseRail
                  name={t("More by {title}", { title: artist().title })}
                  note={String(others().length)}
                  items={others()}
                  available={mainWidth()}
                />
              </View>
            )
            : null}
        </View>
      </CollapsingPage>
    </Frame>
  );
}

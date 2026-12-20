import { Text, View, signal, untracked } from "nsh";
import { albumQueue, count, longDate, minutes, type Playable } from "../library";
import type { Album, Artist, ArtistRef, Rating } from "../model";
import { artists, hydrate, resolve } from "../api/catalog";
import { describe, failure, fixtures, sessionVersion } from "../api/client";
import { artistCredits, similar, type ArtistCredit, type SonicMatch } from "../api/music";
import { current, openTitle, start, trackId } from "../store";
import { cardWidth, center, compact, fill, gap, ink, inset, mainWidth, radius, row, type } from "../theme";
import { ArtView, Button, Save, Tap } from "../components/Controls";
import { Ledger, LinkChip, Section, initials, type Cell } from "../components/Details";
import { FilterBar, Rail } from "../components/Layout";
import { CollapsingPage, CompactTitle } from "../components/Hero";
import { TrackRow, Tracks } from "../components/Tracks";
import { addNext, addToQueue, lift, motion } from "../components/Cards";
import { Frame, ReleaseRail, artistSongs, playFrom, releasesOf, seedRadio, serverShuffle, shuffle, tracksIn, working } from "./Music";
import { AddToPlaylist } from "../player/Player";

const fiveStar = (r: Rating) => r.value.toFixed(1) + " / 5";
const tracksOf = (a: Artist) => a.albums.flatMap((album) => albumQueue(a, album));
const runtime = (items: Playable[]) => minutes(Math.round(items.reduce((s, t) => s + t.duration, 0) / 60));

// Popular songs from the metadata service, limited to the ones you own.
function popular(a: Artist) {
  const owned = tracksOf(a);
  const picks = (a.popular ?? []).flatMap((name) => {
    const hit = owned.find((t) => t.title.toLowerCase() === name.toLowerCase());
    return hit ? [hit] : [];
  });
  return (picks.length >= 3 ? picks : owned).slice(0, 5);
}

function Similar(p: { item: ArtistRef; library?:Artist[] }) {
  const owned = p.item.owned ? (p.library??artists()).find((a) => a.id === p.item.owned) : undefined;
  const face = (
    <View style={{ gap: 10, alignItems: "center" }}>
      <View style={[center, { width: "100%", aspectRatio: 1, borderRadius: 500, overflow: "hidden" }]}>
        {(owned?.portrait ?? p.item.photo) ? (
          <ArtView src={owned?.portrait ?? p.item.photo} />
        ) : (
          <View style={[fill, center, { backgroundColor: ink.raised }]}>
            <Text style={[type.section, { color: ink.muted }]}>{initials(p.item.name)}</Text>
          </View>
        )}
      </View>
      <View style={{ gap: 3, alignItems: "center" }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1, textAlign: "center" }]}>{p.item.name}</Text>
        <Text style={[type.meta, { fontSize: 12 }]}>{owned ? "In your library" : "Not in library"}</Text>
      </View>
    </View>
  );
  return owned ? (
    <Tap id={"similar-" + p.item.id} label={p.item.name} press={() => openTitle(owned)} hover={lift()} style={motion}>
      {face}
    </Tap>
  ) : (
    <View accessible accessibilityLabel={p.item.name + ", not in your library"} style={{ opacity: 0.62 }}>
      {face}
    </View>
  );
}

// Catalog credits and sampled sound are independent evidence. A missing
// analysis must not hide guests on an album or make names into links.
function Connections(p: { id: string; album?: boolean }) {
  const credits = signal<ArtistCredit[]>([]);
  const neighbors = signal<SonicMatch[]>([]);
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
        artistCredits(id).catch((e) => {
          if (current()) problem.set(describe(e));
          return [] as ArtistCredit[];
        }),
        similar(id).catch((e) => {
          if (current() && failure(e).status !== 404) problem.set(describe(e));
          return [] as SonicMatch[];
        }),
      ]);
      if (!current()) return;
      const ids = [...new Set([...people, ...(p.album ? [] : sound)].map((item) => item.id))];
      const artists = ids.length ? (await hydrate(ids)).titlesOn("results").filter((t): t is Artist => t.kind === "artist") : [];
      if (!current()) return;
      owned.set(artists);
      credits.set(people.filter((item) => artists.some((a) => a.id === item.id)));
      neighbors.set(sound.slice(0, 6));
    } catch (e) {
      if (current()) problem.set(describe(e));
    } finally {
      if (current()) loading.set(false);
    }
  }
  untracked(() => void load());
  return (
    <>
      {credits().length ? (
        <Section mono title={p.album ? "Album credits" : "Credited together"}>
          <View style={{ gap: 8 }}>
            <Each of={credits()} key={(credit) => credit.id}>
              {(credit) => (
                <View style={[row, { flexWrap: "wrap", gap: 8 }]}>
                  <Button small quiet icon="user" label={credit().title}
                    press={() => { const artist = owned().find((a) => a.id === credit().id); if (artist) openTitle(artist); }} />
                  <Text style={type.meta}>{credit().role + (p.album ? "" : " · " + credit().album)}</Text>
                </View>
              )}
            </Each>
          </View>
        </Section>
      ) : null}
      {neighbors().length ? (
        <Section mono title={p.album ? "Albums with a similar sound" : "Artists with a similar sound"} note="Based on sampled tracks">
          <View style={{ gap: 8 }}>
            <Each of={neighbors()} key={(item) => item.id}>
              {(item) => (
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  <View style={{ flex: 1, minWidth: 140, gap: 4 }}>
                    <Text style={type.title}>{item().title}</Text>
                    <Text style={type.meta}>{(item().approximate ? "Approximate search" : "Sound match") + " · similarity " + item().score.toFixed(2)}</Text>
                  </View>
                  {owned().some((a) => a.id === item().id) ? (
                    <Button small quiet label="Open artist" press={() => openTitle(owned().find((a) => a.id === item().id)!)} />
                  ) : null}
                  <Button small icon="play" label="Play" press={() => void playFrom("neighbor", () => artistSongs(item().id))} />
                  <Button small icon="radio" label="Radio" press={() => seedRadio(item().id)} />
                </View>
              )}
            </Each>
          </View>
        </Section>
      ) : null}
      {loading() || problem() ? (
        <View style={[row, { paddingHorizontal: inset(), gap: 8 }]}>
          <Text style={[type.meta, { flex: 1 }]}>{loading() ? "Finding related music…" : problem()}</Text>
          {!loading() ? <Button small label="Retry" press={() => void load()} /> : null}
        </View>
      ) : null}
    </>
  );
}

function Discography(p: { artist: Artist }) {
  const page = untracked(current);
  const groups = (p.artist.discography ?? []).filter((g) => g.items.length);
  const names = groups.map((g) => g.type);
  const chosen = signal(names.includes(page.filter) ? page.filter : names[0]);
  const group = () => groups.find((g) => g.type === chosen())!;
  const total = (p.artist.discography ?? []).reduce((s, g) => s + g.total, 0);
  const size = () => cardWidth(mainWidth(), true);
  return (
    <Section mono title="Discography" count={total} note="from the catalogue">
      <View style={{ marginHorizontal: -5 }}>
        <FilterBar
          items={names}
          active={chosen()}
          choose={(name) => {
            page.filter = name;
            chosen.set(name);
          }}
        />
      </View>
      <Text style={type.meta}>
        {group().total} {group().type.toLowerCase()} in the catalogue. These are not in your library.
      </Text>
      <View style={[row, { flexWrap: "wrap", gap: gap(), rowGap: 22, alignItems: "flex-start" }]}>
        <Each of={group().items} key={(r) => r.id}>
          {(r) => (
            <View
              accessible
              accessibilityLabel={r().title + ", " + r().date.slice(0, 4) + ", not in your library"}
              style={{ width: size(), gap: 9, opacity: 0.7 }}
            >
              <View style={{ width: "100%", aspectRatio: 1 }}>
                <ArtView src={r().cover} radius={radius.art} fallback={r().title} />
              </View>
              <View style={{ gap: 3 }}>
                <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{r().title}</Text>
                <Text style={[type.meta, { fontSize: 12 }]}>{longDate(r().date)}</Text>
              </View>
            </View>
          )}
        </Each>
      </View>
    </Section>
  );
}

export function ArtistPage(p: { artist: Artist; library?:Artist[] }) {
  const artist = resolve(p.artist);
  const owned = tracksOf(artist);
  // A server page holds one preview song per release: counts come from the
  // server, and Play, Shuffle, Play next and Add to queue ask it for the
  // artist's songs.
  const sample = untracked(fixtures);
  const songCount = sample ? owned.length : artist.albums.reduce((n, album) => n + tracksIn(album), 0);
  const play = () => (sample ? start(owned) : void playFrom("artist", () => artistSongs(artist.id), (items) => start(items)));
  const mix = () => (sample ? shuffle(owned) : void playFrom("artist-shuffle", () => serverShuffle(artist.id)));
  const queue = () => (sample ? addToQueue(owned) : void playFrom("artist-queue", () => artistSongs(artist.id), addToQueue));
  const next = () => (sample ? addNext(owned) : void playFrom("artist-next", () => artistSongs(artist.id), addNext));
  const albums = artist.albums.filter((a) => a.type === "Album").map((album) => ({ artist, album }));
  const singles = artist.albums.filter((a) => a.type !== "Album").map((album) => ({ artist, album }));
  const releases = (artist.discography ?? []).reduce((s, g) => s + g.total, 0);
  const cells: Cell[] = [];
  if (artist.fans) cells.push({ label: "Deezer fans", value: count(artist.fans) });
  if (artist.listeners)
    cells.push({ label: "Last.fm", value: count(artist.listeners), note: count(artist.plays ?? 0) + " plays" });
  if (artist.server?.play_count) {
    const last = artist.server.last_played_at;
    cells.push({ label: "Your plays", value: count(artist.server.play_count), note: last ? longDate(last.slice(0, 10)) : undefined });
  }
  cells.push({
    label: "In library",
    value: releasesOf(artist) + (releasesOf(artist) === 1 ? " release" : " releases"),
    note: sample ? owned.length + " tracks  ·  " + runtime(owned) : songCount + (songCount === 1 ? " track" : " tracks"),
  });
  if (releases) cells.push({ label: "Discography", value: releases + " releases", note: "MusicBrainz" });
  if (artist.area) cells.push({ label: "From", value: artist.area, note: artist.category });
  if (artist.rating)
    cells.push({ label: "Rating", value: fiveStar(artist.rating), note: count(artist.rating.votes ?? 0) + " votes" });
  const since = artist.begin
    ? (artist.category === "Person" ? "Born " + longDate(artist.begin) : "Formed " + artist.begin.slice(0, 4))
    : "";
  return (
    <Frame active="Artists" art={artist.backdrop ?? artist.portrait}>
      <CollapsingPage
        at={360}
        bar={
          <>
            <CompactTitle
              title={artist.title}
              subtitle={artist.genres.slice(0, 2).join("  ·  ") || undefined}
              art={artist.portrait}
              shape="round"
            />
            {songCount ? <Button small primary icon="play" label="Play artist" press={play} /> : null}
          </>
        }
      >
        <View style={{ minHeight: 360, justifyContent: "flex-end" }}>
          <View style={[fill, { left: compact() ? 0 : "14%" }]}>
            <ArtView src={artist.backdrop ?? artist.portrait} position="50% 30%" />
          </View>
          <View style={[fill, { backgroundImage: ink.shade }]} />
          <View style={[fill, { backgroundImage: ink.fade }]} />
          <View style={{ paddingHorizontal: inset(), gap: 13, paddingBottom: 22, paddingTop: 60 }}>
            <Text style={[type.mono, { color: ink.accent }]}>
              {["Artist", artist.category, artist.area].filter(Boolean).join("  ·  ").toUpperCase()}
            </Text>
            <Text role="header" style={compact() ? type.page : type.display}>
              {artist.title}
            </Text>
            {since || artist.genres.length ? (
              <Text style={type.label}>{[since, ...artist.genres.slice(0, 2)].filter(Boolean).join("  ·  ")}</Text>
            ) : null}
            {artist.summary ? <Text style={[type.body, { maxWidth: 540, numberOfLines: 3 }]}>{artist.summary}</Text> : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {songCount ? (
                <>
                  <Button
                    primary
                    icon="play"
                    id="play-artist"
                    label={working("artist") ? "Starting…" : "Play"}
                    detail={songCount + " TRACKS"}
                    press={play}
                  />
                  <Button id="shuffle-artist" icon="shuffle" label={working("artist-shuffle") ? "Shuffling…" : "Shuffle"} press={mix} />
                  {!sample ? <Button icon="radio" label="Artist radio" press={() => seedRadio(artist.id)} /> : null}
                  <Button icon="playNext" id="next-artist" label="Play next" press={next} />
                  <Button icon="queue" id="queue-artist" label="Add to queue" press={queue} />
                </>
              ) : null}
              <Save id={artist.id} />
            </View>
          </View>
        </View>
        <Ledger cells={cells} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          {sample && owned.length ? (
            <Section mono title="Popular" note="by plays">
              <View>
                <Each of={popular(artist)} key={(t) => t.id}>
                  {(t, i) => (
                    <TrackRow
                      number={i() + 1}
                      item={t()}
                      showArt
                      columns
                      press={() => start(popular(artist), i(), true)}
                    />
                  )}
                </Each>
              </View>
            </Section>
          ) : null}
          <View style={{ marginTop: -20 }}>
            {albums.length ? (
              <ReleaseRail name="Albums" note={String(albums.length)} items={albums} available={mainWidth()} />
            ) : null}
            {singles.length ? (
              <ReleaseRail name="Singles and EPs" note={String(singles.length)} items={singles} available={mainWidth()} />
            ) : null}
          </View>
          {!sample ? <Connections id={artist.id} /> : null}
          {artist.discography?.some((g) => g.items.length) ? <Discography artist={artist} /> : null}
          {artist.similar?.length ? (
            <View style={{ marginTop: -20 }}>
              <Rail
                mono
                id="similar"
                title="Similar artists"
                items={artist.similar}
                itemWidth={compact() ? 112 : 136}
                keyOf={(a) => a.id}
                cell={(a) => <Similar item={a} library={p.library}/>}
              />
            </View>
          ) : null}
          {artist.sites?.length ? (
            <Section mono title="Listen elsewhere">
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={artist.sites} key={(s) => s.name}>
                  {(s) => <LinkChip name={s().name} url={s().url} />}
                </Each>
              </View>
            </Section>
          ) : null}
        </View>
      </CollapsingPage>
    </Frame>
  );
}

export function AlbumPage(p: { artist: Artist; album: Album }) {
  const artist = resolve(p.artist);
  const album = artist.albums.find((a) => a.id === p.album.id) ?? p.album;
  const tracks = albumQueue(artist, album);
  const others = artist.albums.filter((a) => a.id !== album.id).map((a) => ({ artist, album: a }));
  const cells: Cell[] = [];
  if (album.released || album.year)
    cells.push({ label: "Released", value: album.released ? longDate(album.released) : String(album.year) });
  cells.push({ label: "Tracks", value: String(tracks.length), note: runtime(tracks) });
  if (album.quality) cells.push({ label: "Quality", value: album.quality, color: ink.accent, note: "Best file" });
  if (album.server?.play_count) {
    const last = album.server.last_played_at;
    cells.push({ label: "Your plays", value: count(album.server.play_count), note: last ? longDate(last.slice(0, 10)) : undefined });
  }
  if (album.rating)
    cells.push({ label: "Rating", value: fiveStar(album.rating), note: "MusicBrainz  ·  " + album.rating.votes + " votes" });
  return (
    <Frame active="Albums" art={album.cover}>
      <CollapsingPage
        at={300}
        bar={
          <>
            <CompactTitle
              title={album.title}
              subtitle={[artist.title, album.year].filter(Boolean).join("  ·  ")}
              art={album.cover}
              shape="square"
            />
            <Button small primary icon="play" label={"Play " + album.type.toLowerCase()} press={() => start(tracks, 0, true, { album: album.id })} />
          </>
        }
      >
        <View
          style={[
            row,
            { gap: compact() ? 17 : 33, paddingHorizontal: inset(), paddingTop: compact() ? 22 : 34, paddingBottom: 26 },
          ]}
        >
          <View style={{ width: compact() ? 118 : 224, aspectRatio: 1 }}>
            <ArtView src={album.cover} radius={radius.card} fallback={album.title} />
          </View>
          <View style={{ gap: 12, flex: 1, alignItems: "flex-start" }}>
            <Text style={[type.mono, { color: ink.accent }]}>
              {album.type.toUpperCase()}  ·  {artist.title.toUpperCase()}
            </Text>
            <Text role="header" style={compact() ? type.section : type.display}>
              {album.title}
            </Text>
            <Tap label={artist.title} press={() => openTitle(artist)} style={{ minHeight: 32, justifyContent: "center" }}>
              <Text style={[type.title, { color: ink.accent }]}>{artist.title}</Text>
            </Tap>
            <Text style={type.meta}>
              {[album.year, tracks.length + (tracks.length === 1 ? " track" : " tracks"), runtime(tracks), album.quality]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                id="album-play"
                label={"Play " + album.type.toLowerCase()}
                detail={tracks.length + (tracks.length === 1 ? " TRACK" : " TRACKS")}
                primary
                small={compact()}
                icon="play"
                press={() => start(tracks, 0, true, { album: album.id })}
              />
              {tracks.length > 1 ? (
                <Button label="Shuffle" small={compact()} icon="shuffle" press={() => shuffle(tracks)} />
              ) : null}
              {!fixtures() ? <Button small={compact()} icon="radio" label="Album radio" press={() => seedRadio(album.id)} /> : null}
              <Button id="next-album" label="Play next" small={compact()} icon="playNext" press={() => addNext(tracks)} />
              <Button id="queue-album" label="Add to queue" small={compact()} icon="queue" press={() => addToQueue(tracks)} />
              <AddToPlaylist ids={tracks.map(trackId)} />
            </View>
          </View>
        </View>
        <Ledger cells={cells} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section mono title="Tracks" count={tracks.length}>
            <View>
              <Tracks items={tracks} quality album={album.id} />
            </View>
          </Section>
          {!fixtures() ? <Connections id={album.id} album /> : null}
          {album.sites?.length ? (
            <Section mono title="Listen elsewhere">
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={album.sites} key={(s) => s.name}>
                  {(s) => <LinkChip name={s().name} url={s().url} />}
                </Each>
              </View>
            </Section>
          ) : null}
          {others.length ? (
            <View style={{ marginTop: -20 }}>
              <ReleaseRail name={"More by " + artist.title} note={String(others.length)} items={others} available={mainWidth()} />
            </View>
          ) : null}
        </View>
      </CollapsingPage>
    </Frame>
  );
}

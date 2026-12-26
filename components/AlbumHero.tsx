import { Text, View } from "nsh";
import { toneScope } from "./ArtTone";
import { capitals, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { describe } from "../api/client";
import type { Album, Artist } from "../model";
import { openAlbum, openTitle, start } from "../store";
import { compact, headline, inset, radius, row, type, width } from "../theme";
import { ArtView, Button, Tap } from "./Controls";
import { heroHeight } from "./Hero";
import { HeroPager } from "./HeroPager";
import { collectTracks } from "./MusicTracks";
import { notify } from "./Toast";

async function play(artist: Artist, album: Album) {
  try {
    const songs = await collectTracks({
      view: "library",
      group: "songs",
      sort: "sequence",
      id: album.id,
    });
    if (!songs.length) return notify(t("This album has no songs to play."), { tone: "poor" });
    start(songs, 0, true, {
      album: album.id,
      source: { name: album.title, open: () => openAlbum(artist, album) },
    });
  } catch (e) {
    notify(t("Could not load the songs. {describe}", { describe: describe(e) }), { tone: "poor" });
  }
}

/** An album in the banner on Home. */
export function AlbumHero(p: {
  artist: Artist;
  album: Album;
  index: number;
  count: number;
  select: (index: number) => void;
}) {
  const tone = toneScope();
  const side = () => compact() ? 145 : Math.min(260, width() * 0.2);
  return (
    <View
      style={{
        minHeight: heroHeight(true),
        justifyContent: "flex-end",
        paddingTop: 52,
        paddingBottom: compact() ? 12 : 29,
      }}
    >
      <View
        style={{
          flexDirection: compact() ? "column" : "row",
          alignItems: compact() ? "flex-start" : "flex-end",
          paddingHorizontal: inset(),
          gap: compact() ? 20 : 34,
        }}
      >
        <View style={{ width: side(), height: side() }}>
          <ArtView src={p.album.cover} radius={radius.card} fallbackIcon="music" glows />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 14, alignItems: "flex-start" }}>
          <Text style={[type.mono, { color: tone().accent }]}>
            {capitals([t("Music"), fromServer(p.album.type)].filter(Boolean).join("  ·  "))}
          </Text>
          <Text role="header" style={[headline(p.album.title), { numberOfLines: 3 }]}>
            {p.album.title}
          </Text>
          <Tap
            label={p.artist.title}
            press={() => openTitle(p.artist)}
            style={{ minHeight: 32, justifyContent: "center" }}
          >
            <Text style={[type.title, { color: tone().accent }]}>{p.artist.title}</Text>
          </Tap>
          {p.album.year ? <Text style={type.meta}>{p.album.year}</Text> : null}
          <View style={[row, { gap: 10, marginTop: 4, flexWrap: "wrap" }]}>
            <Button
              id="hero-play"
              label={t("Play")}
              icon="play"
              primary
              press={() => void play(p.artist, p.album)}
            />
            <Button
              id="hero-info"
              label={t("Open album")}
              icon="info"
              press={() => openAlbum(p.artist, p.album)}
            />
          </View>
        </View>
      </View>
      <HeroPager index={p.index} count={p.count} select={p.select} />
    </View>
  );
}

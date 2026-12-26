// A page while its record is on the way. It shows what the app already knows,
// such as the cover and the title, at the place where the finished page has it.
import { Text, View } from "nsh";
import { capitals, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { Block, BrowseLoadState } from "../components/BrowseLoadState";
import { ArtView } from "../components/Controls";
import { Cinema, CollapsingPage, Hero } from "../components/Hero";
import type { Album, Artist, ScreenTitle } from "../model";
import type { Route } from "../store";
import { compact, ink, inset, radius, row, type } from "../theme";
import { Frame } from "./Music";

type Load = { problem: () => string; retry: () => void };

export function Opening(p: { route: Route; state: Load }) {
  const r = p.route;
  if (r.page === "album") return <OpeningAlbum artist={r.artist} album={r.album} />;
  if (r.page === "detail") {
    const title = r.title;
    if (title.kind === "artist") return <OpeningArtist artist={title} />;
    if (title.kind === "movie" || title.kind === "tv" || title.kind === "anime") {
      return <OpeningTitle item={title} />;
    }
  }
  return <BrowseLoadState state={p.state} kind="hero" />;
}

function OpeningTitle(p: { item: ScreenTitle }) {
  return (
    <Cinema item={p.item}>
      <View testID="opening">
        <Hero item={p.item} />
      </View>
    </Cinema>
  );
}

function Rows() {
  return (
    <View
      accessible
      accessibilityLabel={t("Loading")}
      accessibilityState={{ busy: true }}
      style={{ paddingHorizontal: inset(), paddingTop: 34, gap: 22 }}
    >
      <Each of={[0, 1, 2, 3, 4, 5]}>
        {(i) => (
          <View style={[row, { gap: 16 }]}>
            <Block width={22} height={14} radius={5} />
            <Block width={`${[38, 52, 44, 60, 35, 48][i()]}%`} height={14} radius={5} raised />
            <View style={{ flex: 1 }} />
            <Block width={34} height={12} radius={5} />
          </View>
        )}
      </Each>
    </View>
  );
}

function OpeningAlbum(p: { artist: Artist; album: Album }) {
  return (
    <Frame active="Albums" art={p.album.cover}>
      <CollapsingPage
        at={300}
        art={() => p.artist.backdrop}
        glow={() => p.album.cover}
        position="50% 25%"
        bar={null}
      >
        <View
          testID="opening"
          style={[row, {
            gap: compact() ? 17 : 33,
            paddingHorizontal: inset(),
            paddingTop: compact() ? 22 : 34,
            paddingBottom: 26,
          }]}
        >
          <View style={{ width: compact() ? 118 : 224, aspectRatio: 1 }}>
            <ArtView src={p.album.cover} radius={radius.card} fallback={p.album.title} stands />
          </View>
          <View style={{ gap: 12, flex: 1, alignItems: "flex-start" }}>
            <Text style={[type.mono, { color: ink.accent }]}>
              {capitals(fromServer(p.album.type) + "  ·  " + p.artist.title)}
            </Text>
            <Text role="header" style={compact() ? type.section : type.display}>
              {p.album.title}
            </Text>
            <View style={{ minHeight: 32, justifyContent: "center" }}>
              <Text style={[type.title, { color: ink.accent }]}>{p.artist.title}</Text>
            </View>
            <Text style={type.meta}>{p.album.year || ""}</Text>
            <View style={{ height: 46 }} />
          </View>
        </View>
        <Rows />
      </CollapsingPage>
    </Frame>
  );
}

function OpeningArtist(p: { artist: Artist }) {
  const back = () => p.artist.backdrop ?? p.artist.portrait;
  return (
    <Frame active="Artists" art={back()}>
      <CollapsingPage at={360} art={back} position="50% 30%" bar={null}>
        <View testID="opening" style={{ minHeight: 360, justifyContent: "flex-end" }}>
          <View
            style={[row, {
              gap: 26,
              alignItems: "flex-end",
              paddingHorizontal: inset(),
              paddingTop: 60,
              // The row of buttons follows below the portrait.
              paddingBottom: 22 + 46 + 13,
            }]}
          >
            {p.artist.portrait && !compact()
              ? (
                <View style={{ width: 168, aspectRatio: 1 }}>
                  <ArtView src={p.artist.portrait} radius={radius.card} stands />
                </View>
              )
              : null}
            <View style={{ flex: 1, minWidth: 0, gap: 13 }}>
              <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Artist"))}</Text>
              <Text role="header" style={compact() ? type.page : type.display}>
                {p.artist.title}
              </Text>
            </View>
          </View>
        </View>
        <Rows />
      </CollapsingPage>
    </Frame>
  );
}

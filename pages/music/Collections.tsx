// Series of albums: a large tile for each, with some of its covers fanned out.
import { computed, List, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import {
  collectionSongs,
  type MusicCollection,
  musicCollections,
} from "../../api/musicCollections";
import { liftBox, motion } from "../../components/Cards";
import { ArtView, Tap } from "../../components/Controls";
import { Page } from "../../components/Layout";
import { playFrom } from "../../components/PlayFrom";
import { LiquidArt } from "../../components/PlaylistArt";
import { Retry } from "../../components/Retry";
import { current, openSection } from "../../store";
import {
  compact,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  reduceMotion,
  rounding,
  row,
  type,
} from "../../theme";
import { Pick } from "../admin/parts";
import { SearchField } from "../Discover";
import { PlayMark } from "./PlayMark";
import { trackCover } from "./shelf";

const area = "collection/";
/** The collection that a music page shows, by its area. */
export const collectionIn = (page: string) =>
  page.startsWith(area) ? decodeURIComponent(page.slice(area.length)) : undefined;
export const openCollection = (id: string) => openSection("Music", area + encodeURIComponent(id));
export const collectionSource = (of: { id: string; title: string }) => ({
  name: of.title,
  open: () => openCollection(of.id),
});

/** "1995–2024", one year, or nothing. */
export const yearSpan = (of: { first_year: number | null; last_year: number | null }) =>
  !of.first_year
    ? ""
    : !of.last_year || of.last_year === of.first_year
    ? String(of.first_year)
    : of.first_year + "–" + of.last_year;
/** "88 of 95 albums", or only the albums here when nobody knows how many there are. */
export const ownedAlbums = (of: { owned: number; total: number | null }) =>
  of.total && of.total > of.owned
    ? plural(of.total, "{owned} of {n} album", "{owned} of {n} albums", { owned: of.owned })
    : plural(of.owned, "{n} album", "{n} albums");

const perRow = () =>
  compact() ? 1 : Math.max(1, Math.floor((mainWidth() - inset() * 2 + gap()) / (330 + gap())));
const tileWidth = () => Math.floor((mainWidth() - inset() * 2 - gap() * (perRow() - 1)) / perRow());
const tileHeight = () => Math.round(Math.min(270, tileWidth() * 0.62));

type Order = "size" | "name" | "new";
const sorts: Record<Order, (a: MusicCollection, b: MusicCollection) => number> = {
  size: (a, b) => b.owned - a.owned,
  name: (a, b) => a.title.localeCompare(b.title),
  new: (a, b) => (b.last_year ?? 0) - (a.last_year ?? 0),
};
/** What each visit looked for, for the way back. */
const visits = new WeakMap<object, { q: string; sort: Order }>();

/** Covers held like a hand of cards. They spread a little while the pointer is over them. */
function Fan(p: { covers: readonly string[]; size: number; open: boolean }) {
  const middle = () => (p.covers.length - 1) / 2;
  const reach = () => p.size * (p.open ? 0.46 : 0.38);
  return (
    <View
      style={{
        width: p.size + p.size * 0.46 * Math.max(0, p.covers.length - 1),
        height: p.size,
        alignItems: "center",
      }}
    >
      <Each of={p.covers} key={(id) => id}>
        {(id, index) => {
          const off = () => index() - middle();
          return (
            <View
              style={{
                position: "absolute",
                width: p.size,
                height: p.size,
                ...rounding.art,
                boxShadow: ink.coverShadow,
                transform: `translateX(${off() * reach()}px) translateY(${
                  Math.abs(off()) * p.size * 0.05
                }px) rotate(${off() * (p.open ? 7 : 5)}deg)`,
                transitionProperty: "transform",
                transitionDuration: reduceMotion() ? 0 : 220,
              }}
            >
              <ArtView src={trackCover(id())} radius={radius.art} fallbackIcon="music" />
            </View>
          );
        }}
      </Each>
    </View>
  );
}

function CollectionTile(p: { of: MusicCollection }) {
  const over = signal(false);
  const covers = computed(() => p.of.covers.map(trackCover));
  const height = tileHeight;
  // Only a series with missing volumes has a bar.
  const share = () => p.of.total && p.of.total > p.of.owned ? p.of.owned / p.of.total : 0;
  const facts = () => [yearSpan(p.of), ownedAlbums(p.of)].filter(Boolean);
  return (
    // The button lies on the tile, not in it, so each is a control of its own.
    <View
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{ width: tileWidth() }}
    >
      <Tap
        id={"collection-" + p.of.id}
        label={[p.of.title, p.of.artist, ...facts()].filter(Boolean).join(", ")}
        press={() => openCollection(p.of.id)}
        hover={liftBox()}
        style={[motion, {
          height: height(),
          boxShadow: ink.coverShadow,
          overflow: "hidden",
          ...rounding.card,
          backgroundImage: ink.artFallback,
        }]}
      >
        <View style={fill}>
          <LiquidArt
            id={"collection-" + p.of.id}
            covers={covers()}
            collage={covers()}
            still={!over()}
            titled
          />
        </View>
        <View style={[fill, { alignItems: "center", paddingTop: height() * 0.1 }]}>
          <Fan covers={p.of.covers} size={Math.round(height() * 0.5)} open={over()} />
        </View>
        <View
          style={[fill, {
            backgroundImage: `linear-gradient(to bottom, ${ink.stage}00 38%, ${ink.stage}dd 100%)`,
          }]}
        />
        <View style={[fill, { padding: 16, gap: 4, justifyContent: "flex-end" }]}>
          <Text
            style={{
              fontSize: compact() ? 20 : 24,
              fontWeight: 800,
              letterSpacing: -0.6,
              color: ink.onArt,
              numberOfLines: 1,
            }}
          >
            {p.of.title}
          </Text>
          <Text style={[type.meta, { color: ink.onArt, fontSize: 12, numberOfLines: 1 }]}>
            {facts().join("  ·  ")}
          </Text>
          {share()
            ? (
              <View
                style={{
                  height: 3,
                  marginTop: 5,
                  borderRadius: radius.round,
                  overflow: "hidden",
                  backgroundColor: ink.onArt + "33",
                }}
              >
                <View
                  style={{ width: `${share() * 100}%`, height: 3, backgroundColor: ink.onArt }}
                />
              </View>
            )
            : null}
        </View>
      </Tap>
      <Tap
        id={"play-collection-" + p.of.id}
        label={t("Play {title}", { title: p.of.title })}
        press={() =>
          void playFrom(() => collectionSongs(p.of.id, "series"), collectionSource(p.of))}
        hover={{ transform: "scale(1.1)" }}
        style={[motion, {
          position: "absolute",
          top: 8,
          right: 8,
          padding: 5,
          borderRadius: radius.round,
        }]}
      >
        <PlayMark />
      </Tap>
    </View>
  );
}

export function MusicCollections() {
  const list = live(musicCollections);
  const all = () => list.data() ?? [];
  const page = untracked(current);
  const kept = visits.get(page) ?? { q: "", sort: "size" };
  visits.set(page, kept);
  const q = signal(kept.q);
  const sort = signal(kept.sort);
  const shown = computed(() => {
    const words = q().toLowerCase().split(" ").filter(Boolean);
    return all().filter((entry) => {
      const text = [entry.title, entry.artist].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    }).sort(sorts[sort()]);
  });
  const found = computed(() => shown().length > 0);
  const known = computed(() => !!list.data());
  const some = computed(() => all().length > 0);
  return (
    <Page id="music-collections" restoreAfterLayout>
      <View style={{ gap: 24 }}>
        <View style={{ gap: 6 }}>
          <Text role="header" style={type.page}>{t("Collections")}</Text>
          <Text style={type.body}>{t("Series of albums that belong together.")}</Text>
          {some()
            ? (
              <Text style={type.mono}>
                {capitals(plural(all().length, "{n} collection", "{n} collections"))}
              </Text>
            )
            : null}
        </View>
        {some()
          ? (
            <View style={{ gap: 20 }}>
              <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                <SearchField
                  id="collections-search"
                  value={q()}
                  label={t("Search in {title}", { title: t("Collections") })}
                  change={(text) => q.set(kept.q = text)}
                  submit={() => {}}
                />
                <Pick
                  id="collections-sort"
                  label={t("Sort")}
                  value={sort()}
                  items={[
                    { id: "size", label: t("Most albums") },
                    { id: "name", label: t("Name (A–Z)") },
                    { id: "new", label: t("Newest first") },
                  ]}
                  choose={(id) => sort.set(kept.sort = id as Order)}
                />
              </View>
              {found()
                ? null
                : <Text style={type.body}>{t("No collections match this search.")}</Text>}
              <List
                viewport="parent"
                each={shown()}
                keyExtractor={(entry) => entry.id}
                numColumns={perRow()}
                estimatedItemSize={tileHeight()}
                contentStyle={{ columnGap: gap(), rowGap: gap() }}
              >
                {(entry) => <CollectionTile of={entry()} />}
              </List>
            </View>
          )
          : known()
          ? (
            <Text style={[type.body, { maxWidth: 640 }]}>
              {t(
                "No collections yet. A collection shows here when your library has several albums of one series.",
              )}
            </Text>
          )
          : list.error()
          ? (
            <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
              <Text style={type.body}>
                {list.error()!.status === 404
                  ? t("This server does not have collections yet. Update it to see them.")
                  : describe(list.error())}
              </Text>
              <Retry small label={t("Try again")} press={() => void list.refresh()} />
            </View>
          )
          : <Text style={type.body}>{t("Loading…")}</Text>}
      </View>
    </Page>
  );
}

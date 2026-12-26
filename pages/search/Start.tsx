// The search page before the first letter: what was opened from it, tiles to
// browse the library by, and rows of things that were not touched for a while.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { artPalette } from "../../api/palettes";
import { describe } from "../../api/client";
import {
  loadSearchStart,
  searchStart,
  type SearchTile,
  type TileSection,
} from "../../api/searchStart";
import { TitleCard } from "../../components/Cards";
import { ArtView, Circle, Tap } from "../../components/Controls";
import { FilterBar, Heading, Rail } from "../../components/Layout";
import { Icon, type SymbolName } from "../../components/Icon";
import { hash } from "../../components/PlaylistArt";
import { notify } from "../../components/Toast";
import { useBackdrop } from "../../components/Backdrop";
import { current, openLibrary, openSection } from "../../store";
import {
  cardWidth,
  center,
  channels,
  columns,
  compact,
  fill,
  gap,
  ink,
  inset,
  mixPalettes,
  radius,
  roomWidth,
  rounding,
  row,
  tileWidth,
  type,
} from "../../theme";
import { listArea } from "../radio/Lists";
import { forget, forgetAll, openRecent, type Recent, recents } from "./recent";

const sections = (): { id: TileSection; title: string; icon: SymbolName }[] => [
  { id: "movie", title: t("Movies"), icon: "movie" },
  { id: "tv", title: "TV", icon: "tv" },
  { id: "anime", title: t("Anime"), icon: "anime" },
  { id: "music", title: t("Music"), icon: "music" },
  { id: "book", title: t("Books"), icon: "book" },
  { id: "podcast", title: t("Podcasts"), icon: "podcast" },
  { id: "radio", title: t("Radio"), icon: "radio" },
];
const sectionOf = (tile: SearchTile) => sections().find((s) => s.id === tile.section)!;

function openTile(tile: SearchTile) {
  const { section, kind, value, label } = tile;
  if (kind === "country") return openSection("Radio", listArea("country", value));
  if (kind === "category") return openSection("Podcasts", "category:" + value);
  if (kind === "mood") return openSection("Music", "auto/mood/" + value);
  if (section === "music") return openSection("Music", "genre/" + encodeURIComponent(value));
  const group = section === "movie" ? "movies" : section === "book" ? "books" : section;
  openLibrary(
    kind === "decade" ? { group, decade: value, decade_label: label } : { group, genre: value },
  );
}

export function SearchStart(p: { search: (term: string) => void }) {
  untracked(loadSearchStart);
  useBackdrop(() => searchStart()?.backdrop);
  const page = untracked(current);
  const room = () => roomWidth() - inset() * 2;
  const across = computed(() => compact() ? 2 : columns(room(), 218));
  const offered = computed(() =>
    sections().filter((s) => searchStart()?.tiles.some((tile) => tile.section === s.id))
  );
  const chosen = signal(page.filter || "all");
  const tiles = computed(() => {
    const all = searchStart()?.tiles ?? [];
    if (chosen() !== "all") return all.filter((tile) => tile.section === chosen());
    // Every kind in turn, so that a large library of one kind leaves room.
    const groups = offered().map((s) => all.filter((tile) => tile.section === s.id));
    const turns = Array.from(
      { length: Math.max(0, ...groups.map((g) => g.length)) },
      (_, i) => groups.flatMap((g) => g[i] ?? []),
    ).flat();
    return turns.slice(0, across() * (compact() ? 4 : 3));
  });
  const hits = computed(() => recents().filter((r) => r.hit));
  const words = computed(() => recents().filter((r) => !r.hit));
  const any = computed(() => recents().length > 0);
  const browse = computed(() => tiles().length > 0);
  const rows = computed(() => (searchStart()?.rows ?? []).filter((r) => r.items.length));
  return (
    <View style={{ gap: 30, paddingBottom: 46 }}>
      {any()
        ? (
          <View testID="recent-searches" style={{ gap: 14, paddingHorizontal: inset() }}>
            <View style={[row, { gap: 10, minHeight: 40 }]}>
              <Heading mono title={t("Recent")} />
              <View style={{ flex: 1 }} />
              <Tap
                id="clear-recent-searches"
                label={t("Clear recent searches")}
                press={forgetAll}
                style={[row, center, {
                  minHeight: 40,
                  paddingHorizontal: 10,
                  ...rounding.button,
                }]}
                hover={{ backgroundColor: ink.surface }}
              >
                <Text style={[type.label, { fontSize: 13, color: ink.muted }]}>{t("Clear")}</Text>
              </Tap>
            </View>
            <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "stretch" }]}>
              <Each of={hits()} key={(r) => r.hit!.id}>
                {(r) => <RecentCard recent={r()} />}
              </Each>
              <Each of={words()} key={(r) => r.term}>
                {(r, i) => (
                  <Tap
                    depth="raised"
                    id={"recent-search-" + i()}
                    label={t("Search {term}", { term: r().term })}
                    press={() => p.search(r().term)}
                    style={[row, center, {
                      gap: 8,
                      minHeight: 44,
                      paddingHorizontal: 16,
                      alignSelf: "center",
                      borderRadius: radius.round,
                      backgroundColor: ink.surface,
                    }]}
                    hover={{ backgroundColor: ink.raised }}
                  >
                    <Icon name="search" size={14} color={ink.muted} />
                    <Text style={[type.label, { fontSize: 13 }]}>{r().term}</Text>
                  </Tap>
                )}
              </Each>
            </View>
          </View>
        )
        : null}
      {browse()
        ? (
          <View testID="browse" style={{ gap: 14, paddingHorizontal: inset() }}>
            <View style={[row, { gap: 14, rowGap: 4, flexWrap: "wrap", minHeight: 40 }]}>
              <Heading mono title={t("Browse")} />
              <View style={{ flexShrink: 1, marginLeft: compact() ? -5 : 0 }}>
                <FilterBar
                  items={[t("All"), ...offered().map((s) => s.title)]}
                  keys={["all", ...offered().map((s) => s.id)]}
                  active={chosen()}
                  choose={(id) => chosen.set(id)}
                />
              </View>
            </View>
            <View style={[row, { flexWrap: "wrap", gap: gap() }]}>
              <Each of={tiles()} key={(entry) => entry.section + entry.kind + entry.value}>
                {(tile) => (
                  <View style={{ width: tileWidth(room(), across()) }}>
                    <Tile tile={tile()} named={chosen() === "all"} />
                  </View>
                )}
              </Each>
            </View>
          </View>
        )
        : null}
      <Each of={rows()} key={(r) => r.id}>
        {(r) => (
          <Rail
            id={"search-" + r().id}
            title={r().title}
            items={r().items}
            itemWidth={cardWidth(roomWidth())}
            keyOf={(entry) => entry.id}
            cell={(entry) => <TitleCard item={entry} prefix="start" />}
          />
        )}
      </Each>
    </View>
  );
}

function RecentCard(p: { recent: Recent }) {
  const hit = () => p.recent.hit!;
  const over = signal(false);
  return (
    <View
      onMouseEnter={() => over.set(true)}
      onMouseLeave={() => over.set(false)}
      style={{ width: compact() ? "100%" : 262 }}
    >
      <Tap
        depth="raised"
        id={"recent-" + hit().id}
        label={hit().title + ", " + hit().note}
        press={() =>
          void openRecent(hit()).then((found) => {
            if (!found) {
              notify(t("“{title}” is no longer in the library.", { title: hit().title }), {
                tone: "poor",
              });
            }
          }, (e) => notify(describe(e), { tone: "poor" }))}
        style={[row, {
          gap: 12,
          padding: 8,
          paddingRight: 46,
          ...rounding.card,
          backgroundColor: ink.surface,
        }]}
        hover={{ backgroundColor: ink.raised }}
      >
        <View style={{ width: 58, height: 58 }}>
          <ArtView
            src={hit().image}
            radius={hit().round ? 29 : radius.art}
            fallbackIcon={hit().kind === "album"
              ? "music"
              : hit().round
              ? "user"
              : hit().kind === "audiobook"
              ? "headphones"
              : "movie"}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{hit().title}</Text>
          <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{hit().note}</Text>
        </View>
      </Tap>
      <View style={{ position: "absolute", right: 4, top: 15, opacity: over() ? 1 : 0.55 }}>
        <Circle
          id={"forget-" + hit().id}
          icon="close"
          size={14}
          label={t("Remove {title} from recent", { title: hit().title })}
          press={() => forget(p.recent)}
        />
      </View>
    </View>
  );
}

/** The ground of a tile: the first clear color of its picture, or one that stays with its
 * name where the picture has none. It is dark enough for white text. */
export function tileGround(colors: readonly string[], name: string) {
  const clear = colors.find((color) => {
    const parts = channels(color), top = Math.max(...parts);
    return top > 60 && (top - Math.min(...parts)) / top > 0.35;
  });
  const parts = channels(clear ?? mixPalettes[hash(name) % mixPalettes.length].main);
  const linear = (part: number) => Math.pow(part / 255, 2.2);
  const light = 0.2126 * linear(parts[0]) + 0.7152 * linear(parts[1]) + 0.0722 * linear(parts[2]);
  // White text has a contrast of 4.5 to 1 up to this lightness.
  const scale = light > 0.18 ? Math.pow(0.18 / light, 1 / 2.2) : 1;
  return "#" +
    parts.map((part) => Math.floor(part * scale).toString(16).padStart(2, "0")).join("");
}

function Tile(p: { tile: SearchTile; named: boolean }) {
  const over = signal(false);
  const found = signal<string[]>([]);
  effect(() => {
    const { color, image } = p.tile;
    if (!color) void artPalette(image).then((colors) => found.set(colors));
  });
  const color = () => tileGround(p.tile.color ? [p.tile.color] : found(), p.tile.value);
  const round = () => p.tile.section === "music" && p.tile.kind === "genre";
  const note = () =>
    p.named ? sectionOf(p.tile).title : p.tile.count ? p.tile.count.toLocaleString() : "";
  return (
    <Tap
      id={"tile-" + p.tile.section + "-" + p.tile.value}
      label={p.tile.label + ", " + sectionOf(p.tile).title}
      press={() => openTile(p.tile)}
      style={{ height: 112, ...rounding.card, overflow: "hidden" }}
    >
      <View
        onMouseEnter={() => over.set(true)}
        onMouseLeave={() => over.set(false)}
        style={[fill, { backgroundColor: ink.stage }]}
      >
        <View
          style={[fill, {
            backgroundImage: `linear-gradient(120deg, ${color()}e6 0%, ${color()}73 100%)`,
          }]}
        />
        <View
          style={{
            position: "absolute",
            right: round() ? -14 : -4,
            bottom: round() ? -20 : -22,
            width: round() ? 104 : 78,
            height: round() ? 104 : 114,
            transform: [
              { rotate: round() ? "0deg" : over() ? "8deg" : "14deg" },
              { scale: over() ? 1.08 : 1 },
            ],
            transitionProperty: "transform",
            transitionDuration: 180,
          }}
        >
          {p.tile.image
            ? <ArtView src={p.tile.image} radius={round() ? 52 : 8} />
            : (
              <View style={[fill, center]}>
                <Icon name={sectionOf(p.tile).icon} size={54} color="#ffffff66" />
              </View>
            )}
        </View>
        <View
          style={[fill, {
            backgroundImage: `linear-gradient(90deg, ${ink.stage}73 0%, ${ink.stage}00 70%)`,
          }]}
        />
        <View style={{ padding: 14, gap: 3, maxWidth: "72%" }}>
          <Text
            style={[type.title, {
              fontSize: 17,
              lineHeight: 21,
              fontWeight: 720,
              color: "#ffffff",
              numberOfLines: 2,
            }]}
          >
            {p.tile.label}
          </Text>
          {note()
            ? <Text style={[type.meta, { fontSize: 12, color: "#ffffffcc" }]}>{note()}</Text>
            : null}
        </View>
      </View>
    </Tap>
  );
}

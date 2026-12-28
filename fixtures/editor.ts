// A show, a movie and an artist for the metadata editor, on a stand-in server that keeps
// the changes. Tests use it through `editorNetwork`.
import type { ItemFields, ItemFile, TreeRow } from "../api/editor";
import { origin } from "./server";

export const shows = "11111111-0000-7000-8000-000000000001";
const id = (n: number) => "22222222-0000-7000-8000-" + String(n).padStart(12, "0");
export const show = id(1), firstSeason = id(100), film = id(2), singer = id(3);
export const episodeId = (season: number, episode: number) => id(season * 100 + episode);

type Row = TreeRow & { parent?: string };
const row = (
  own: string,
  kind: string,
  name: string,
  number: TreeRow["number"] = {},
  more: Partial<Row> = {},
): Row => ({
  id: own,
  kind,
  name,
  number,
  state: "matched",
  edited: false,
  missing_picture: false,
  has_children: false,
  ...more,
});
const names = [
  [
    "The Journey's End",
    "It Didn't Have to Be Magic...",
    "Killing Magic",
    "The Land Where Souls Rest",
  ],
  ["Shall We Go, Then?", "Somewhere She'd Like", "The Hero's Party"],
];
const rows = (): Row[] => [
  row(show, "series", "Frieren: Beyond Journey's End", {}, { year: 2023, has_children: true }),
  row(film, "movie", "Blade Runner 2049", {}, { year: 2017 }),
  row(singer, "artist", "Mira Vale"),
  ...names.flatMap((episodes, s) => {
    const season = id((s + 1) * 100);
    return [
      row(season, "season", "", { season: s + 1 }, { parent: show, has_children: true }),
      ...episodes.map((name, e) =>
        row(id((s + 1) * 100 + e + 1), "episode", name, { season: s + 1, episode: e + 1 }, {
          parent: season,
          ...(s === 0 && e === 1 ? { edited: true } : {}),
          ...(s === 1 && e === 1 ? { state: "none", missing_picture: true } : {}),
        })
      ),
    ];
  }),
];

const field = (name: string, value: unknown, source = "provider", reset: unknown = value) => ({
  name,
  value,
  edited: source === "edit",
  source,
  provider: source === "provider" ? "TMDB" : null,
  reset_value: reset,
});
const fields = (r: Row): ItemFields => ({
  id: r.id,
  library_id: shows,
  kind: r.kind,
  revision: "1",
  fields: [
    field("title", r.name || "Season " + r.number.season),
    field("sort_title", r.name, "file"),
    field("original_title", "葬送のフリーレン"),
    field("original_language", "ja"),
    field("release_date", "2023-09-29"),
    field(
      "overview",
      r.edited ? "My own words about this episode." : "The elven mage Frieren and her companions " +
        "return after ten years. She outlives them all and sets out to learn what they meant.",
      r.edited ? "edit" : "provider",
      "The party returns to the capital after ten years.",
    ),
    ...(r.kind === "series" || r.kind === "movie"
      ? [field("genres", ["Animation", "Adventure", "Fantasy"]), field("content_rating", "12")]
      : []),
  ],
});
const file = (r: Row): ItemFile => ({
  file_id: "file-" + r.id,
  item_id: r.id,
  title: r.name,
  name: r.name + " 1080p.mkv",
  folder: "/media/shows/Frieren/Season 1",
  path: "/media/shows/Frieren/Season 1/" + r.name + " 1080p.mkv",
  library_id: shows,
  library: "Shows",
  size_bytes: 1_420_000_000,
  duration_ms: 1_500_000,
  container: "matroska",
  bit_rate: 7_600_000,
  modified_at: "2026-11-02T10:00:00Z",
  state: "ok",
  chapters: 5,
  video: {
    codec: "hevc",
    width: 1920,
    height: 1080,
    hdr: null,
    bit_depth: 10,
    frame_rate: 23.976,
    bit_rate: 6_200_000,
  },
  audio: [
    {
      codec: "flac",
      atmos: false,
      channels: 2,
      language: "ja",
      default: true,
      commentary: false,
      bit_rate: 900_000,
    },
    { codec: "ac3", atmos: false, channels: 6, language: "en", default: false, commentary: false },
  ],
  subtitles: [
    {
      codec: "ass",
      language: "en",
      default: true,
      forced: false,
      hearing_impaired: false,
      source: "embedded",
    },
  ],
});

/** Answers the editor's requests. `picture` gives a tile its image. */
export function editorServer(picture = (slot: string, _n: number) => "/v1/sample/" + slot) {
  const all = rows();
  const kept = new Map<string, ItemFields>();
  const art = new Map<string, number>();
  const turns = new Map<string, string[]>();
  const plain = ({ parent: _, ...r }: Row) => r;
  const step = ({ id, kind, name, number }: Row) => ({ id, kind, name, number });
  const held = (r: Row) => kept.get(r.id) ?? kept.set(r.id, fields(r)).get(r.id)!;
  return (method: string, address: string, text?: string | null) => {
    const url = new URL(address, origin);
    const q = url.searchParams;
    const path = url.pathname.replace("/v1/admin/", "").split("/");
    if (path[0] === "libraries" && path[2] === "metadata") {
      if (path[3] === "tree") {
        const parent = q.get("parent") ?? undefined;
        return { body: { rows: all.filter((r) => r.parent === parent).map(plain) } };
      }
      const found = all.filter((r) =>
        r.name.toLowerCase().includes((q.get("q") ?? "").toLowerCase()) &&
        (!q.get("edited") || r.edited) &&
        (!q.get("missing_picture") || r.missing_picture) &&
        (!q.get("state") || r.state === q.get("state"))
      );
      const under = (r: Row): Row[] => {
        const parent = all.find((x) => x.id === r.parent);
        return parent ? [...under(parent), parent] : [];
      };
      return {
        body: {
          rows: found.map((r) => ({ ...plain(r), under: under(r).map(step) })),
          total: found.length,
        },
      };
    }
    const item = path[0] === "metadata" ? all.find((r) => r.id === path[1]) : undefined;
    if (!item) return undefined;
    if (path[2] === "path") {
      const way = [item];
      while (way[0].parent) way.unshift(all.find((r) => r.id === way[0].parent)!);
      return { body: { library_id: shows, path: way.map(step), row: plain(item) } };
    }
    if (path[2] === "fields") {
      const now = held(item);
      if (method === "PATCH") {
        const change = JSON.parse(text!).fields as Record<string, unknown>;
        for (const f of now.fields) {
          if (!(f.name in change)) continue;
          const value = change[f.name];
          Object.assign(f, {
            value: value ?? f.reset_value,
            edited: value !== null,
            source: value === null ? "provider" : "edit",
          });
        }
        item.edited = now.fields.some((f) => f.edited);
        item.name = String(now.fields.find((f) => f.name === "title")!.value);
      }
      return { body: JSON.parse(JSON.stringify(now)) as ItemFields };
    }
    if (path[2] === "files") {
      const under = all.filter((r) => r.parent === item.id);
      const seasons = item.kind === "series"
        ? under.map((s) => ({
          id: s.id,
          title: "Season " + s.number.season,
          number: s.number.season,
          episodes: all.filter((r) => r.parent === s.id).length,
          episodes_with_file: all.filter((r) => r.parent === s.id).length,
          files: all.filter((r) => r.parent === s.id).length,
          size_bytes: 5_700_000_000,
        }))
        : [];
      const episodes = item.kind === "season"
        ? under.map((e) => ({
          id: e.id,
          title: e.name,
          number: e.number.episode,
          files: [file(e)],
        }))
        : [];
      const files = under.length ? [] : [file(item)];
      return {
        body: {
          total: seasons.length || episodes.length || files.length,
          seasons,
          episodes,
          files,
        },
      };
    }
    if (path[2] === "artwork") {
      const slots = item.kind === "episode" ? ["still"] : ["poster", "backdrop", "logo"].concat(
        item.kind === "artist" ? ["cutout", "clearart", "banner", "wide"] : [],
      );
      if (method !== "GET") {
        const several = JSON.parse(text || "{}").pictures as string[] | undefined;
        if (several) turns.set(item.id, several);
        else if (path[3] === "backdrop") turns.delete(item.id);
        if (method === "DELETE") {
          art.delete(item.id + path[3]);
          return { status: 204 };
        }
        art.set(
          item.id + path[3],
          Number((several?.[0] ?? JSON.parse(text || "{}").picture)?.split("-")[1]) || 0,
        );
        return { status: 204 };
      }
      const limit = Number(q.get("limit") ?? 8), language = q.get("language");
      const total: Record<string, number> = {
        poster: 34,
        backdrop: 51,
        logo: 9,
        still: 4,
        cutout: 2,
        clearart: 1,
        banner: 3,
        wide: 0,
      };
      const chosen = (slot: string) => art.get(item.id + slot) ?? 0;
      return {
        body: {
          slots: slots.map((slot) => ({
            slot,
            chosen: slot === "backdrop" ? turns.get(item.id) : undefined,
            state: art.has(item.id + slot) ? "chosen" : "automatic",
            url: picture(slot, chosen(slot)),
            total: language ? 3 : total[slot],
            languages: slot === "still"
              ? []
              : [{ language: null, count: 6 }, { language: "ja", count: 3 }, {
                language: "en",
                count: 25,
              }],
          })),
          pictures: slots.flatMap((slot) =>
            Array.from({ length: Math.min(limit, language ? 3 : total[slot]) }, (_, n) => ({
              id: slot + "-" + n,
              slot,
              source: item.kind === "artist" ? "audiodb" : n % 4 === 3 ? "fanart" : "tmdb",
              language: slot === "backdrop" ? null : ["en", "ja", "en"][n % 3],
              preview: picture(slot, n),
              votes: n % 4 === 3 ? null : 40 - n * 2,
              score: n % 4 === 3 ? null : 9.4 - n / 5,
              width: slot === "poster" ? 2000 : 3840,
              height: slot === "poster" ? 3000 : 2160,
              in_use: n === chosen(slot),
              selected: art.has(item.id + slot) && n === chosen(slot),
            }))
          ),
        },
      };
    }
    return undefined;
  };
}

/** `open()`'s `network` option for the editor alone. */
export function editorNetwork() {
  const answer = editorServer();
  return Object.fromEntries(
    ["GET", "PUT", "PATCH", "DELETE"].map((m) => [
      m + " " + origin + "/*",
      (r: { method: string; url: string; body?: string | null }) =>
        answer(r.method, r.url, r.body) ?? { status: 404, body: {} },
    ]),
  );
}

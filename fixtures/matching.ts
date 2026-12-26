// A music library with thousands of artists, albums and songs that wait for a
// choice. It answers like the server: 50 rows at once, and an item leaves the
// list when it has a choice.
import type { Schema } from "../api/client";

type Row = Schema["ReviewRow"];
type Candidate = Schema["Candidate"];

const uuid = (kind: number, n: number) =>
  "0000000" + kind + "-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const first = ["Silver", "Night", "Paper", "Golden", "Hollow", "Neon", "Quiet", "Broken"];
const second = ["Rivers", "Harbor", "Parade", "Arcade", "Mountains", "Signals", "Tigers"];
const third = ["", " Club", " Ensemble", " & Friends", " Orchestra"];
const name = (n: number) =>
  first[n % first.length] + " " + second[n % second.length] + third[n % third.length];

function candidate(n: number, part: number, extra: Partial<Candidate>): Candidate {
  return {
    choice: uuid(4 + part, n),
    provider_id: uuid(4 + part, n),
    kind: "artist",
    title: name(n),
    sure: false,
    why: ["The title is the same."],
    why_say: [],
    details_pending: false,
    ...extra,
  };
}

function waiting(n: number, kind: "artist" | "album" | "track"): Row {
  const title = name(n);
  const music = kind === "artist" ? {} : { kind, artist: name(n + 3), year: 1990 + n % 30 };
  const lists: Candidate[][] = [
    [candidate(n, 0, {
      ...music,
      sure: true,
      why: ["The title is the same.", "The artist is the same."],
    })],
    [candidate(n, 0, { ...music, title: title + " Band", why: ["The title differs."] })],
    ["Group from Denmark", "Person from Canada", "Group from Japan, 1980s"].map((note, part) =>
      candidate(n, part, {
        ...music,
        note,
        why: ["The title is the same.", "3 candidates have this title."],
      })
    ),
    [
      candidate(n, 0, {
        ...music,
        ...kind === "album"
          ? { songs_here: 12, songs_there: 14, year_here: 1998, year_there: 2001 }
          : {},
        title: "The " + title,
        why: ["The title differs."],
      }),
      candidate(n, 1, {
        ...music,
        ...kind === "album" ? { songs_here: 12, songs_there: 10, songs_there_to: 14 } : {},
        title: title + " Trio",
        why: ["The title differs."],
      }),
    ],
    [],
  ];
  return {
    id: uuid(3, n),
    title,
    kind,
    kept: false,
    year: kind === "artist" ? null : 1990 + n % 30,
    context: kind === "artist" ? null : name(n + 3),
    files: 1 + n % 14,
    folder: "/music/" + title,
    file_id: uuid(7, n),
    candidates: lists[n % lists.length],
    group: ["clear", "one", "same_name", "several", "none"][n % lists.length],
    candidates_pending: false,
    absolute_order: false,
    duplicates: [],
    enabled: true,
    evidence: title,
    reason_say: [],
    has_lookup: true,
    parsed: {} as Row["parsed"],
    reason: "needs_selection",
    reason_text: "Several records fit. Choose one.",
    sidecars: [],
    state: "needs_selection",
    status: "pending",
    version: "1",
  };
}

/** The queue of a library, and the answers of the routes that read and change it. */
export function reviewQueue(artists = 3252, albums = 870, songs = 898) {
  const rows = [
    ...Array.from({ length: artists }, (_, n) => waiting(n, "artist")),
    ...Array.from({ length: albums }, (_, n) => waiting(artists + n, "album")),
    ...Array.from({ length: songs }, (_, n) => waiting(artists + albums + n, "track")),
  ];
  const chosen = new Map<string, string>();
  const batches = new Map<string, string[]>();
  const take = (id: string, choice: string, batch?: string | null) => {
    const name = batch ?? uuid(9, chosen.size);
    chosen.set(id, choice);
    batches.set(name, [...(batches.get(name) ?? []), id]);
    return name;
  };
  const beside: Row[] = [
    ...Array.from({ length: 60 }, (_, n) => ({
      ...waiting(9000 + n, "album"),
      candidates: [],
      group: "not_found",
      reason: "no_match",
      reason_text: "The metadata service found nothing for this.",
    })),
    ...Array.from({ length: 3 }, (_, n) => ({
      ...waiting(9100 + n, "track"),
      candidates: [],
      group: "settles",
      settles: "album",
    })),
  ];
  /** Albums that the server accepted by itself. */
  const automatic = uuid(8, 1);
  const taken = Array.from({ length: 70 }, (_, n): Row => ({
    ...waiting(9200 + n, "album"),
    accepted_at: new Date(Date.UTC(2026, 11, 24, 12) - n * 60_000).toISOString(),
    candidates: [
      candidate(9200 + n, 0, { kind: "album", year: 1998, songs_here: 12, songs_there: 12 }),
    ],
  }));
  batches.set(automatic, taken.map((r) => r.id));
  const left = () => rows.filter((r) => !chosen.has(r.id));
  return {
    chosen,
    row: (id: string) => rows.find((r) => r.id === id),
    page(url: URL): Schema["ReviewPage"] {
      if (url.searchParams.get("accepted") === "automatic") {
        const list = taken.filter((r) => batches.get(automatic)?.includes(r.id));
        const from = Number(url.searchParams.get("offset") ?? 0);
        return {
          rows: list.slice(from, from + Number(url.searchParams.get("limit") ?? 25)),
          batch: automatic,
          counts: {
            pending: 0,
            matched: 0,
            rejected: 0,
            retryable: 0,
            blocked: 0,
            groups: {},
            kinds: {},
            settles: {},
            guests: {},
            not_found: {},
            total: list.length,
          },
        };
      }
      const kind = url.searchParams.get("kind");
      const group = url.searchParams.get("group");
      const all = group === "settles" || group === "not_found" ? beside : left();
      const ofKind = all.filter((r) => !kind || r.kind === kind);
      const ofGroup = all.filter((r) => !group || r.group === group);
      const list = ofKind.filter((r) => ofGroup.includes(r));
      const sizes = (rows: Row[], of: (r: Row) => string) => {
        const found: Record<string, number> = {};
        for (const r of rows) found[of(r)] = (found[of(r)] ?? 0) + 1;
        return found;
      };
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Math.min(50, Number(url.searchParams.get("limit") ?? 25));
      const ambiguous = url.searchParams.get("scope") === "ambiguous";
      const shown = ambiguous ? list.slice(offset, offset + limit) : [];
      if (url.searchParams.get("later") === "true" && shown.length === limit) {
        return { rows: shown, counts: null, counts_pending: true };
      }
      return {
        rows: url.searchParams.get("part") === "counts" ? [] : shown,
        counts: {
          pending: all.length,
          matched: 0,
          rejected: 0,
          retryable: 0,
          blocked: 0,
          groups: sizes(ofKind, (r) => r.group!),
          kinds: sizes(ofGroup, (r) => r.kind),
          settles: sizes(beside.filter((r) => r.group === "settles"), (r) => r.kind),
          guests: {},
          not_found: sizes(beside.filter((r) => r.group === "not_found"), (r) => r.kind),
          total: ambiguous ? list.length : 0,
        },
      };
    },
    select(id: string, choice: string, batch?: string): Schema["Selected"] {
      return { undo: take(id, choice, batch) };
    },
    undo(body: Schema["ReviewUndo"]): Schema["Undone"] {
      const all = batches.get(body.undo) ?? [];
      const restored = all.filter((id) => !body.items || body.items.includes(id));
      batches.set(body.undo, all.filter((id) => !restored.includes(id)));
      for (const id of restored) chosen.delete(id);
      return { restored, kept: [], remaining: 0 };
    },
    choose({ choices, batch }: Schema["Choices"]): Schema["ChoiceResults"] {
      let undo = "";
      for (const c of choices) undo = take(c.id, c.choice, batch);
      return { undo, results: choices.map((c) => ({ id: c.id, result: "selected" })) };
    },
    approve(body: Schema["Approve"]): Schema["Approval"] {
      const list = left().filter((r) =>
        (!body.ids || body.ids.includes(r.id)) && (!body.kind || r.kind === body.kind)
      );
      const start = body.after ? list.findIndex((r) => r.id === body.after) + 1 : 0;
      const page = list.slice(start, start + (body.limit ?? 100));
      const clear = page.filter((r) => r.candidates.length === 1 && r.candidates[0].sure);
      if (!body.dry_run) { for (const r of clear) take(r.id, r.candidates[0].choice, body.batch); }
      const remaining = list.length - start - page.length;
      return {
        accepted: clear.map((r) => ({
          id: r.id,
          title: r.title,
          artist: r.context,
          year: r.year,
          candidate: r.candidates[0].title,
          candidate_artist: r.candidates[0].artist,
          candidate_year: r.candidates[0].year,
        })),
        skipped: page.filter((r) => !clear.includes(r)).map((r) => ({
          id: r.id,
          title: r.title,
          reason: "Several candidates fit.",
        })) as unknown as Schema["Skipped"][],
        dry_run: !!body.dry_run,
        next: remaining > 0 ? page.at(-1)?.id : null,
        remaining,
      };
    },
  };
}

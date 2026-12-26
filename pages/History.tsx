// Everything the account played, by day, newest first.
import { batch, computed, effect, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../i18n";
import { hydrate } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import { onRevision } from "../api/events";
import {
  clearPlays,
  type Play,
  type PlayKind,
  playMonths,
  plays,
  type PlaySource,
  removePlay,
} from "../api/plays";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { FilterMenu } from "../components/FilterMenu";
import { FilterBar } from "../components/Layout";
import { openAlbum, openAudiobook, openSeason, openSection, openTitle } from "../store";
import { compact, ink, inset, radius, row, type } from "../theme";
import { Choices, confirmation, Field, More, outcome } from "./admin/parts";
import { month, monthYear, weekdayDate } from "../i18n/dates";
import { hoursOf } from "../library";

const kinds = (): { id: PlayKind; name: string }[] => [
  { id: "all", name: t("Everything") },
  { id: "video", name: t("Movies and TV") },
  { id: "music", name: t("Music") },
];
const pad = (n: number) => String(n).padStart(2, "0");

/** "Today", "Yesterday", "Friday, December 19", with the year once it is over. */
function dayName(time: string) {
  const d = new Date(time);
  const now = new Date();
  const same = (back: number) =>
    d.toDateString() ===
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).toDateString();
  if (same(0)) return t("Today");
  if (same(1)) return t("Yesterday");
  return weekdayDate(d, d.getFullYear() !== now.getFullYear());
}
const timeOf = (time: string) => {
  const d = new Date(time);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
const episodeOf = (p: Play) =>
  p.season == null || p.number == null ? "" : "S" + p.season + " E" + p.number;
const context = (p: Play) =>
  (p.series_title
    ? [p.series_title, episodeOf(p)]
    : p.kind === "track"
    ? [p.creator ?? p.artist_title, p.album_title]
    : [p.creator, { movie: t("Movie"), audiobook: t("Audiobook") }[p.kind]])
    .filter(Boolean).join("  ·  ");
const sources: Record<PlaySource, string> = {
  heya: "Heya",
  listenbrainz: "ListenBrainz",
  lastfm: "Last.fm",
  plex: "Plex",
};
/** Where a play comes from: the device for Heya, the service for an import. */
const origin = (p: Play) =>
  p.source === "heya" ? p.device ?? "" : t("From {sources}", { sources: sources[p.source] });

/** How much was heard or seen. */
const amount = (p: Play) =>
  p.completed
    ? t("Finished")
    : p.played_ms < 60_000
    ? t("Under a minute")
    : p.duration_ms
    ? t("{part} of {whole}", { part: hoursOf(p.played_ms), whole: hoursOf(p.duration_ms) })
    : hoursOf(p.played_ms);

async function open(p: Play) {
  const id = p.album_id ?? p.series_id ?? p.item_id;
  if (!id) throw new Error(t("This song is not in your library."));
  const item = (await hydrate([id])).homeItem(id);
  if (item?.kind === "album") openAlbum(item.artist, item.album);
  else if (item?.kind === "audiobook") openAudiobook(item.book);
  else if (item?.kind !== "title") throw new Error(t("This item is no longer in your libraries."));
  else if ((item.title.kind === "tv" || item.title.kind === "anime") && p.season_id) {
    openSeason({
      ...item.title,
      seasons: [{ id: p.season_id, number: p.season ?? 0, episodes: [] }],
    }, 0);
  } else openTitle(item.title);
}

function Line(p: { play: Play; open: () => void; remove: () => void }) {
  const wide = () => p.play.kind === "episode";
  const square = () => p.play.kind === "track" || p.play.kind === "audiobook";
  const art = () => {
    const a = p.play.artwork;
    return (wide() ? a.still ?? a.backdrop : square() ? a.cover : a.poster) ?? undefined;
  };
  const spoken = [
    p.play.item_id ? t("Open {title}", { title: p.play.title }) : p.play.title,
    context(p.play),
    timeOf(p.play.started_at),
    amount(p.play),
    origin(p.play),
    p.play.item_id ? "" : t("Not in your library"),
  ].filter(Boolean).join(", ");
  const line = [row, {
    flex: 1,
    minWidth: 0,
    gap: 14,
    padding: 8,
    borderRadius: radius.button,
  }] as const;
  const inside = () => (
    <>
      <Text style={[type.time, { width: 44, color: ink.muted }]}>
        {timeOf(p.play.started_at)}
      </Text>
      <View style={{ width: compact() ? 50 : 80, height: 50, alignItems: "center" }}>
        <View
          style={{
            width: square() || (wide() && compact()) ? 50 : wide() ? 80 : 34,
            height: 50,
          }}
        >
          <ArtView
            src={art()}
            radius={5}
            fallbackIcon={square() ? "music" : wide() ? "tv" : "movie"}
          />
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.label, { numberOfLines: 1 }]}>{p.play.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {[context(p.play), p.play.item_id ? "" : t("Not in your library")]
            .filter(Boolean).join("  ·  ")}
        </Text>
        {compact()
          ? (
            <Text style={[type.meta, { fontSize: 12, color: ink.muted, numberOfLines: 1 }]}>
              {[origin(p.play), amount(p.play)].filter(Boolean).join("  ·  ")}
            </Text>
          )
          : null}
      </View>
      {compact() ? null : (
        <View style={{ width: 170, alignItems: "flex-end", gap: 3 }}>
          <Text style={[type.time, { color: p.play.completed ? ink.good : ink.secondary }]}>
            {amount(p.play)}
          </Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.muted, numberOfLines: 1 }]}>
            {origin(p.play)}
          </Text>
        </View>
      )}
    </>
  );
  return (
    <View style={[row, { gap: 6 }]}>
      {p.play.item_id
        ? (
          <Tap id={"play-" + p.play.id} label={spoken} press={p.open} style={line}>
            {inside()}
          </Tap>
        )
        : (
          <View
            testID={"play-" + p.play.id}
            accessible
            accessibilityLabel={spoken}
            style={line}
          >
            {inside()}
          </View>
        )}
      <Circle
        id={"play-remove-" + p.play.id}
        label={t("Remove {title} from your history", { title: p.play.title })}
        icon="close"
        size={15}
        color={ink.muted}
        press={p.remove}
      />
    </View>
  );
}

// The choice holds while the app runs.
const kind = signal<PlayKind>("all");
const source = signal<PlaySource | "">("");

export function HistoryPanel() {
  const text = signal("");
  const list = signal<Play[] | undefined>(undefined);
  const next = signal<string | undefined>(undefined);
  const busy = signal(false);
  const problem = signal("");
  /** The month or year that the list starts at: "2024-03" or "2024". Empty for the newest. */
  const place = signal("");
  const found = signal<Awaited<ReturnType<typeof playMonths>> | undefined>(undefined);
  const filter = () => ({ kind: kind(), q: text(), source: source() || undefined });
  const until = () => {
    if (!place()) return undefined;
    const [year, month] = place().split("-").map(Number);
    return (month ? new Date(year!, month, 1) : new Date(year! + 1, 0, 1)).toISOString();
  };
  /** Years with their months, as far as something was played. */
  const jumps = computed(() => {
    const years = new Map<string, { month: string; plays: number }[]>();
    for (const row of found()?.months ?? []) {
      const year = row.month.slice(0, 4);
      years.set(year, [...years.get(year) ?? [], row]);
    }
    const plays = (n: number) => plural(n, "{n} play", "{n} plays");
    return [
      { id: "", label: t("The newest"), checked: !place() },
      ...[...years].map(([year, rows]) => ({
        id: "year-" + year,
        label: year,
        checked: place().startsWith(year),
        items: [
          {
            id: year,
            label: t("All of {year}", { year }),
            note: plays(rows.reduce((n, r) => n + r.plays, 0)),
            checked: place() === year,
          },
          ...rows.map((r) => ({
            id: r.month,
            label: month(Number(r.month.slice(5)) - 1),
            note: plays(r.plays),
            checked: place() === r.month,
          })),
        ],
      })),
    ];
  });
  const placeName = () => {
    const [year, part] = place().split("-");
    return !year ? t("Jump to") : part ? monthYear(Number(part) - 1, Number(year)) : year;
  };
  const said = outcome();
  const confirm = confirmation();
  let turn = 0;
  let further = false;

  async function read(more: boolean) {
    const mine = ++turn;
    further = more;
    busy.set(true);
    problem.set("");
    try {
      const page = await plays(
        untracked(filter),
        more ? { before: untracked(next) } : { until: untracked(until) },
      );
      if (mine !== turn) return;
      list.set([...(more ? untracked(list) ?? [] : []), ...page.entries]);
      next.set(page.next ?? undefined);
    } catch (e) {
      if (mine === turn) problem.set(describe(e));
    } finally {
      if (mine === turn) busy.set(false);
    }
  }
  effect(() => {
    sessionVersion();
    filter();
    place();
    const wait = text() ? 300 : 0;
    const timer = setTimeout(() => void read(false), wait);
    return () => clearTimeout(timer);
  });
  let counting = 0;
  async function countMonths() {
    const mine = ++counting;
    // The list stands on its own when the months cannot be counted.
    const answer = await playMonths(untracked(filter)).catch(() => undefined);
    if (answer && mine === counting) found.set(answer);
  }
  effect(() => {
    sessionVersion();
    filter();
    const timer = setTimeout(() => void countMonths(), text() ? 300 : 0);
    return () => clearTimeout(timer);
  });

  // New plays show at once, unless older ones are being read further down.
  effect(() =>
    onRevision(({ history }) => {
      if (history && !further && !untracked(busy) && !untracked(place)) void read(false);
    })
  );

  const days = computed(() => {
    const found: { name: string; plays: Play[] }[] = [];
    for (const play of list() ?? []) {
      const name = dayName(play.started_at);
      if (found.at(-1)?.name === name) found.at(-1)!.plays.push(play);
      else found.push({ name, plays: [play] });
    }
    return found;
  });
  async function remove(play: Play) {
    try {
      await removePlay(play.id);
      list.set((untracked(list) ?? []).filter((x) => x.id !== play.id));
    } catch (e) {
      said.say(t("Could not remove it. {describe}", { describe: describe(e) }), "poor");
    }
  }

  return (
    <View testID="history" style={{ paddingHorizontal: inset(), gap: 22, maxWidth: 1040 }}>
      <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
        <FilterBar
          items={kinds().map((k) => k.name)}
          keys={kinds().map((k) => k.id)}
          active={kind()}
          choose={(id) => kind.set(id as PlayKind)}
        />
        {found() && jumps().length > 2
          ? (
            <FilterMenu
              id="history-jump"
              label={placeName()}
              about={place()
                ? t("From {placeName}", { placeName: placeName() })
                : t("Jump to a month")}
              on={!!place()}
              items={jumps()}
              choose={place.set}
            />
          )
          : null}
        {(found()?.sources.length ?? 0) > 1 || source()
          ? (
            <Choices
              id="history-source"
              name={t("Where the plays come from")}
              value={source() || "all"}
              items={[
                { id: "all", label: t("All sources") },
                ...(Object.keys(sources) as PlaySource[])
                  .filter((s) => s === source() || found()?.sources.some((x) => x.source === s))
                  .map((s) => ({ id: s, label: sources[s] })),
              ]}
              choose={(id) =>
                batch(() => {
                  place.set("");
                  source.set(id === "all" ? "" : id as PlaySource);
                })}
            />
          )
          : null}
      </View>
      <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "flex-end" }]}>
        <Field
          id="history-search"
          label={t("Find")}
          placeholder={t("Title, series, artist or album")}
          value={text()}
          change={text.set}
        />
        <Button
          quiet
          id="history-clear"
          label={t("Clear history")}
          disabled={!list()?.length}
          press={() =>
            confirm.ask({
              title: t("Clear your history"),
              text: t(
                "This removes every play on record for your account, and the statistics made from them. Watched marks and resume positions stay, and so do listens already sent to ListenBrainz or Last.fm. This cannot be undone.",
              ),
              action: t("Clear history"),
              run: async () => {
                await clearPlays();
                await read(false);
                said.say(t("Your history is empty."));
              },
            })}
        />
      </View>
      {said.view("history-outcome")}
      {problem()
        ? (
          <Empty
            title={t("Could not read your history")}
            text={problem()}
            action={t("Try again")}
            press={() => void read(false)}
          />
        )
        : list() && !list()!.length
        ? (text() || source() || kind() !== "all"
          ? (
            <Text style={type.body}>
              {text()
                ? t("Nothing you played matches “{text}”.", { text: text() })
                : t("Nothing on record here.")}
            </Text>
          )
          : (
            <Empty
              title={t("Nothing here yet")}
              text={t("What you watch and listen to is listed here.")}
              action={t("Go to Home")}
              press={() => openSection("Home", "")}
            />
          ))
        : null}
      <Each of={problem() ? [] : days()} key={(d) => d.name}>
        {(day) => (
          <View style={{ gap: 4 }}>
            <Text
              role="header"
              style={[type.mono, {
                color: ink.secondary,
                paddingBottom: 8,
                borderBottomWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              {capitals(day().name)}
            </Text>
            <Each of={day().plays} key={(play) => play.id}>
              {(play) => (
                <Line
                  play={play()}
                  open={() =>
                    void open(play()).catch((e) =>
                      said.say(
                        t("Could not open {title}. {describe}", {
                          title: play().title,
                          describe: describe(e),
                        }),
                        "poor",
                      )
                    )}
                  remove={() => void remove(play())}
                />
              )}
            </Each>
          </View>
        )}
      </Each>
      {list()?.length && !problem()
        ? (
          <More
            id="history-more"
            more={!!next()}
            busy={busy()}
            press={() => void read(true)}
          />
        )
        : null}
      {confirm.view()}
    </View>
  );
}

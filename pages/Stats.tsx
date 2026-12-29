// What the listener played: totals, when, and the artists, titles and sounds
// behind them. Settings shows everything; Music shows only music.
import { batch, computed, effect, type JSX, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, t } from "../i18n";
import { fullDate, monthYear, shortWeekday, weekdayShort } from "../i18n/dates";
import { hydrate, type PageModel } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import { type PlayStats, playStats, type StatsGroup, type StatsPeriod } from "../api/stats";
import { ArtView, Empty, Tap } from "../components/Controls";
import { FilterMenu } from "../components/FilterMenu";
import { Section } from "../components/Details";
import { SettingsTiles } from "./admin/parts";
import type { SymbolName } from "../components/Icon";
import { FilterBar, Page } from "../components/Layout";
import type { Art } from "../model";
import { openAlbum, openAudiobook, openSection, openTitle, start } from "../store";
import { compact, curve, ink, inset, mainWidth, radius, rounding, row, slab, type } from "../theme";
import { Split } from "./admin/charts";
import { count } from "./admin/format";
import { hoursOf } from "../library";
import { Retry } from "../components/Retry";

type Top = PlayStats["top"][number];
type Label = PlayStats["labels"][number];

const periods = () => [
  { name: t("7 days"), days: 7, before: t("the 7 days before") },
  { name: t("30 days"), days: 30, before: t("the 30 days before") },
  { name: t("12 months"), days: 365, before: t("the 12 months before") },
  { name: t("All time"), days: undefined, before: "" },
];
/** Colors stay with their kind. Checked for color blindness on the card. */
const groups = (): { id: StatsGroup; name: string; color: string }[] => [
  { id: "music", name: t("Music"), color: "#9085e9" },
  { id: "movies", name: t("Movies"), color: "#c98500" },
  { id: "tv", name: "TV", color: "#199e70" },
  { id: "audiobooks", name: t("Audiobooks"), color: "#d55181" },
];
const tops = (): { kind: Top["kind"]; title: string; icon: SymbolName }[] => [
  { kind: "artist", title: t("Top artists"), icon: "user" },
  { kind: "album", title: t("Top albums"), icon: "music" },
  { kind: "track", title: t("Top songs"), icon: "music" },
  { kind: "movie", title: t("Top movies"), icon: "movie" },
  { kind: "series", title: t("Top series"), icon: "tv" },
  { kind: "audiobook", title: t("Top audiobooks"), icon: "headphones" },
];
const moods: Record<string, string> = {
  mood_happy: later("Happy"),
  mood_sad: later("Melancholy"),
  mood_aggressive: later("Aggressive"),
  mood_relaxed: later("Relaxed"),
  mood_party: later("Party", "a mood of music"),
  mood_electronic: later("Electronic"),
  mood_acoustic: later("Acoustic"),
  danceability: later("Danceable"),
  voice: later("Vocals"),
};
const weekdays = () => [1, 2, 3, 4, 5, 6, 0].map((day) => shortWeekday(day));
const sinceDate = (at: Date) => fullDate(at.getFullYear(), at.getMonth(), at.getDate());
const clock = (hour: number) => String(hour % 24).padStart(2, "0") + ":00";
const sum = (values: number[]) => values.reduce((n, x) => n + x, 0);

// The choice holds while the app runs.
const period = signal(2);
/** One year in place of the period. */
const year = signal<number | undefined>(undefined);
const asked = (): StatsPeriod => year() ? { year: year()! } : { days: periods()[period()].days };
const before = () => year() ? String(year()! - 1) : periods()[period()].before;
/** Until a period is chosen, one with nothing in it gives way to all time. */
let picked = false;
const chosen = signal<StatsGroup | "">("");

/** "+12% on the 30 days before" */
function change(now: number, before: number, than: string) {
  if (!than || !before) return undefined;
  const percent = Math.round((now / before - 1) * 100);
  return percent
    ? t("{value}{percent}% on {than}", {
      value: percent > 0 ? "+" : "−",
      percent: Math.abs(percent),
      than,
    })
    : t("Like {than}", { than });
}

/** Every day or month of the period, with nothing played as zero. */
export function spans(stats: Pick<PlayStats, "span" | "spans">, { days, year }: StatsPeriod) {
  const played = new Map<string, number>();
  for (const s of stats.spans) played.set(s.date, (played.get(s.date) ?? 0) + s.played_ms);
  const day = (at: Date) =>
    [at.getFullYear(), at.getMonth() + 1, at.getDate()].map((n) => String(n).padStart(2, "0"))
      .join("-");
  const now = new Date();
  const daily = stats.span === "day";
  const last = year ? new Date(Math.min(now.getTime(), new Date(year, 11, 31).getTime())) : now;
  const first = year
    ? new Date(year, 0, 1)
    : daily
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days ?? 1) + 1)
    : days
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1)
    : new Date((stats.spans[0]?.date ?? day(now)) + "T12:00:00");
  const list: { date: Date; ms: number }[] = [];
  for (let i = 0; i < 1200; i++) {
    const date = daily
      ? new Date(first.getFullYear(), first.getMonth(), first.getDate() + i)
      : new Date(first.getFullYear(), first.getMonth() + i, 1);
    if (date > last) break;
    list.push({ date, ms: played.get(day(date)) ?? 0 });
  }
  return list;
}

const space = 12;
/** The width of a card in as many equal columns as fit. */
const third = () => {
  const room = mainWidth() - inset() * 2;
  const fit = compact() ? 1 : Math.max(1, Math.min(3, Math.floor((room + space) / (290 + space))));
  return Math.floor((room - (fit - 1) * space) / fit);
};

function Panel(
  p: { title: string; note?: string; children: JSX.Element; id?: string; wide?: boolean },
) {
  return (
    <View
      testID={p.id}
      style={{
        width: p.wide ? "100%" : third(),
        minWidth: 0,
        gap: 14,
        padding: 16,
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.surface,
        ...slab(),
      }}
    >
      <View style={[row, { gap: 10 }]}>
        <Text
          role="header"
          style={[type.mono, { fontSize: 10.5, color: ink.secondary }]}
        >
          {capitals(p.title)}
        </Text>
        {p.note
          ? (
            <Text
              style={[type.time, {
                flex: 1,
                minWidth: 0,
                textAlign: "right",
                fontSize: 11.5,
                color: ink.muted,
                numberOfLines: 1,
              }]}
            >
              {p.note}
            </Text>
          )
          : null}
      </View>
      {p.children}
    </View>
  );
}

/** Playing time per day or month. Pointing at a bar reads it. */
function Timeline(
  p: { list: { date: Date; ms: number }[]; daily: boolean; ended: boolean },
) {
  const over = signal<number | null>(null);
  const top = () => Math.max(1, ...p.list.map((x) => x.ms));
  /** A gap would leave nothing of the bars. */
  const tight = () => p.list.length * 3 > mainWidth() - inset() * 2 - 34;
  const name = (date: Date) =>
    p.daily ? weekdayShort(date) : monthYear(date.getMonth(), date.getFullYear());
  const best = () => p.list.reduce((a, b) => (b.ms > a.ms ? b : a), p.list[0]);
  const read = () => {
    const at = over() === null ? undefined : p.list[over()!];
    if (at) return name(at.date) + "  ·  " + (at.ms ? hoursOf(at.ms) : "nothing");
    return best()?.ms
      ? t("Most: {date}  ·  {ms}", { date: name(best().date), ms: hoursOf(best().ms) })
      : "";
  };
  /** Where each year begins, as far apart as their names need. */
  const years = () => {
    if (p.daily || p.list.length <= 36) return [];
    const wide = mainWidth() - inset() * 2 - 34;
    const step = Math.ceil(44 / (wide / p.list.length * 12));
    return p.list.flatMap((x, i) => {
      const year = x.date.getFullYear();
      const at = wide * i / p.list.length;
      return x.date.getMonth() === 0 && year % step === 0 && at < wide - 30
        ? [{ name: String(year), at }]
        : [];
    });
  };
  return (
    <Panel
      id="stats-timeline"
      wide
      title={p.daily ? t("Time per day") : t("Time per month")}
      note={read()}
    >
      <View
        accessible
        accessibilityLabel={p.daily
          ? t("Time per day. {read}", { read: read() })
          : t("Time per month. {read}", { read: read() })}
        onMouseLeave={() => over.set(null)}
        style={[row, {
          height: 130,
          gap: tight() ? 0 : p.list.length > 40 ? 1 : 3,
          alignItems: "stretch",
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Each of={p.list} key={(x) => String(x.date.getTime())}>
          {(x, i) => (
            <View
              onMouseEnter={() => over.set(i())}
              style={{ flex: 1, justifyContent: "flex-end", alignItems: "center" }}
            >
              <View
                style={{
                  width: "100%",
                  maxWidth: 34,
                  height: x().ms ? Math.max(3, Math.round(126 * x().ms / top())) : 1,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                  backgroundColor: x().ms ? ink.primary : ink.track,
                  opacity: over() === null || over() === i() ? 1 : 0.5,
                }}
              />
            </View>
          )}
        </Each>
      </View>
      {years().length
        ? (
          <View style={{ height: 14 }}>
            {years().map((x) => (
              <Text
                style={[type.time, {
                  position: "absolute",
                  left: x.at,
                  fontSize: 11,
                  color: ink.muted,
                }]}
              >
                {x.name}
              </Text>
            ))}
          </View>
        )
        : (
          <View style={[row, { justifyContent: "space-between" }]}>
            <Text style={[type.time, { fontSize: 11, color: ink.muted }]}>
              {p.list[0] ? name(p.list[0].date) : ""}
            </Text>
            <Text style={[type.time, { fontSize: 11, color: ink.muted }]}>
              {p.ended ? name(p.list.at(-1)!.date) : p.daily ? t("Today") : t("This month")}
            </Text>
          </View>
        )}
    </Panel>
  );
}

/** Hours of the week: the brighter the cell, the more was played. */
function Week(p: { hours: PlayStats["hours"] }) {
  const over = signal<string | null>(null);
  const cells = () => new Map(p.hours.map((h) => [h.weekday + ":" + h.hour, h.played_ms]));
  const top = () => Math.max(1, ...p.hours.map((h) => h.played_ms));
  const words = (key: string) => {
    const [day, hour] = key.split(":").map(Number);
    return weekdays()[day - 1] + " " + clock(hour) + "–" + clock(hour + 1);
  };
  const best = () => p.hours.reduce((a, b) => (b.played_ms > a.played_ms ? b : a), p.hours[0]);
  const read = () => {
    const key = over() ?? (best() ? best().weekday + ":" + best().hour : "");
    if (!key) return "";
    const ms = cells().get(key);
    return words(key) + "  ·  " + (ms ? hoursOf(ms) : "nothing");
  };
  const hours = Array.from({ length: 24 }, (_, i) => i);
  return (
    <Panel id="stats-week" title={t("When you play")} note={read()}>
      <View
        accessible
        accessibilityLabel={t("When you play. {read}", { read: read() })}
        onMouseLeave={() => over.set(null)}
        style={{ gap: 3 }}
      >
        <Each of={weekdays()}>
          {(day, d) => (
            <View style={[row, { gap: 3 }]}>
              <Text style={[type.time, { width: 30, fontSize: 10.5, color: ink.muted }]}>
                {day()}
              </Text>
              <Each of={hours}>
                {(hour) => {
                  const key = () => d() + 1 + ":" + hour();
                  const part = () => (cells().get(key()) ?? 0) / top();
                  return (
                    <View
                      onMouseEnter={() => over.set(key())}
                      style={{
                        flex: 1,
                        height: 16,
                        borderRadius: 3,
                        backgroundColor: ink.track,
                        borderWidth: over() === key() ? 1 : 0,
                        borderColor: ink.text,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          flex: 1,
                          backgroundColor: ink.primary,
                          opacity: part() ? 0.2 + 0.8 * part() : 0,
                        }}
                      />
                    </View>
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
        <View style={[row, { paddingLeft: 33, justifyContent: "space-between" }]}>
          <Each of={["00", "06", "12", "18", "24"]}>
            {(hour) => (
              <Text style={[type.time, { fontSize: 10.5, color: ink.muted }]}>{hour()}</Text>
            )}
          </Each>
        </View>
      </View>
    </Panel>
  );
}

/** Named amounts as bars, the longest first unless `ordered`. */
function Bars(p: {
  title: string;
  id: string;
  rows: { name: string; value: number }[];
  say: (value: number) => string;
  /** The end of the scale; without it, the longest bar. */
  top?: number;
}) {
  const top = () => p.top ?? Math.max(1, ...p.rows.map((r) => r.value));
  return (
    <Panel id={p.id} title={p.title}>
      <View style={{ gap: 9 }}>
        <Each of={p.rows} key={(r) => r.name}>
          {(r) => (
            <View
              accessible
              accessibilityLabel={r().name + ": " + p.say(r().value)}
              style={[row, { gap: 12 }]}
            >
              <Text
                style={[type.meta, {
                  width: 104,
                  fontSize: 12.5,
                  color: ink.secondary,
                  numberOfLines: 1,
                }]}
              >
                {r().name}
              </Text>
              <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: ink.track }}>
                <View
                  style={{
                    height: 8,
                    minWidth: 4,
                    width: `${Math.min(100, 100 * r().value / top())}%` as const,
                    borderRadius: 4,
                    backgroundColor: ink.primary,
                  }}
                />
              </View>
              <Text style={[type.time, { minWidth: 62, fontSize: 11.5, textAlign: "right" }]}>
                {p.say(r().value)}
              </Text>
            </View>
          )}
        </Each>
      </View>
    </Panel>
  );
}

interface Entry {
  row: Top;
  title: string;
  subtitle: string;
  art?: Art;
  /** Missing for what is not in the library. */
  open?: () => void;
}

function entries(rows: Top[], model?: PageModel): Entry[] {
  return rows.flatMap((row): Entry[] => {
    if (!row.id) {
      return [{
        row,
        title: row.title ?? "",
        subtitle: [row.artist_title, t("Not in your library")].filter(Boolean).join("  ·  "),
      }];
    }
    if (!model) return [];
    if (row.kind === "track") {
      const song = model.tracksOn("results").find((entry) => entry.serverAudio?.id === row.id);
      return song
        ? [{
          row,
          title: song.title,
          subtitle: song.subtitle,
          art: song.image,
          open: () => start([song], 0, true),
        }]
        : [];
    }
    const item = model.homeItem(row.id);
    if (item?.kind === "album") {
      const { artist, album } = item;
      return [{
        row,
        title: album.title,
        subtitle: artist.title,
        art: album.cover,
        open: () => openAlbum(artist, album),
      }];
    }
    if (item?.kind === "audiobook") {
      const { book } = item;
      return [{
        row,
        title: book.title,
        subtitle: book.author,
        art: book.cover,
        open: () => openAudiobook(book),
      }];
    }
    if (item?.kind !== "title") return [];
    const { title } = item;
    return [{
      row,
      title: title.title,
      subtitle: "year" in title && title.year ? String(title.year) : "",
      art: title.kind === "artist" ? title.portrait : "poster" in title ? title.poster : undefined,
      open: () => openTitle(title),
    }];
  });
}

function Ranking(p: { kind: Top["kind"]; title: string; icon: SymbolName; list: Entry[] }) {
  const poster = p.kind === "movie" || p.kind === "series";
  return (
    <Panel id={"stats-top-" + p.kind} title={p.title}>
      <View style={{ gap: 2, marginHorizontal: -8 }}>
        <Each of={p.list} key={(e) => e.row.id ?? [e.title, e.subtitle].join("/")}>
          {(e, i) => {
            const figures = () =>
              e().row.plays
                ? plural(e().row.plays, "{n} play", "{n} plays")
                : hoursOf(e().row.played_ms);
            const line = [row, {
              gap: 12,
              padding: 8,
              minHeight: 56,
              ...rounding.button,
            }] as const;
            const inside = () => (
              <>
                <Text
                  style={[type.time, {
                    width: 20,
                    textAlign: "right",
                    color: i() ? ink.muted : ink.accent,
                  }]}
                >
                  {i() + 1}
                </Text>
                <View
                  style={{
                    width: poster ? 34 : 42,
                    height: poster ? 50 : 42,
                    overflow: "hidden",
                    borderRadius: p.kind === "artist" ? radius.round : 6,
                    borderCurve: curve(),
                  }}
                >
                  <ArtView src={e().art} fallbackIcon={p.icon} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={[type.label, { numberOfLines: 1 }]}>{e().title}</Text>
                  {e().subtitle
                    ? (
                      <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                        {e().subtitle}
                      </Text>
                    )
                    : null}
                </View>
                <View style={{ alignItems: "flex-end", gap: 2 }}>
                  <Text style={type.time}>{figures()}</Text>
                  {e().row.plays
                    ? (
                      <Text style={[type.meta, { fontSize: 11.5 }]}>
                        {hoursOf(e().row.played_ms)}
                      </Text>
                    )
                    : null}
                </View>
              </>
            );
            return e().open
              ? (
                <Tap
                  id={"stats-" + p.kind + "-" + e().row.id}
                  label={(p.kind === "track"
                    ? t("Play {title}", { title: e().title })
                    : e().title) + ", " + figures()}
                  press={() => e().open?.()}
                  hover={{ backgroundColor: ink.hover }}
                  style={line}
                >
                  {inside()}
                </Tap>
              )
              : <View style={line}>{inside()}</View>;
          }}
        </Each>
      </View>
    </Panel>
  );
}

const cells = { flexDirection: "row", flexWrap: "wrap", gap: space } as const;

/** How the played songs sound: styles, moods and tempo. */
function Sound(p: { labels: () => Label[] | undefined }) {
  return (
    <View>
      <Each of={p.labels() ? [p.labels()!] : []} key={(all) => all}>
        {(all) => <SoundBars all={all()} />}
      </Each>
    </View>
  );
}

function SoundBars(p: { all: Label[] }) {
  const labels = (kind: Label["kind"]) => p.all.filter((l) => l.kind === kind);
  const tempos = labels("tempo").map((l) => ({ at: Number(l.name), value: l.value }))
    .sort((a, b) => a.at - b.at)
    .map(({ at, value }) => ({
      name: at === 60
        ? t("Under 80 BPM")
        : at === 180
        ? t("Over 180 BPM")
        : at + "–" + (at + 20) + " BPM",
      value,
    }));
  const styles = labels("style");
  const genres = labels("genre");
  const mood = labels("mood");
  return (
    <View>
      {styles.length || mood.length || tempos.length
        ? (
          <Section title={t("Your sound")} note={capitals(t("From the music analysis"))}>
            <View style={[cells, { alignItems: "flex-start" }]}>
              {styles.length
                ? <Bars id="stats-styles" title={t("Styles")} rows={styles} say={hoursOf} />
                : null}
              {mood.length
                ? (
                  <Bars
                    id="stats-moods"
                    title={t("Moods")}
                    rows={mood.map((m) => ({
                      name: said(moods[m.name]) ?? m.name,
                      value: m.value,
                    }))}
                    say={(v) => Math.round(v * 100) + "%"}
                    top={1}
                  />
                )
                : null}
              {tempos.length
                ? <Bars id="stats-tempo" title={t("Tempo")} rows={tempos} say={hoursOf} />
                : null}
            </View>
          </Section>
        )
        : null}
      {genres.length
        ? (
          <Section title={t("Movie and TV genres")}>
            <View style={cells}>
              <Bars id="stats-genres" title={t("Genres")} rows={genres} say={hoursOf} />
            </View>
          </Section>
        )
        : null}
    </View>
  );
}

function Report(
  p: { stats: PlayStats; model?: PageModel; group?: StatsGroup; sound: () => Label[] | undefined },
) {
  const shownPeriod = untracked(asked);
  const than = untracked(before);
  const outside = sum(p.stats.totals.map((entry) => entry.plays_outside));
  const { stats } = p;
  const time = sum(stats.totals.map((entry) => entry.played_ms));
  const plays = sum(stats.totals.map((entry) => entry.plays));
  const earlier = sum(stats.totals.map((entry) => entry.previous_ms));
  const earlierPlays = sum(stats.totals.map((entry) => entry.previous_plays));
  const parts = groups().flatMap((g) => {
    const total = stats.totals.find((entry) => entry.group === g.id);
    return total?.played_ms ? [{ name: g.name, value: total.played_ms, color: g.color }] : [];
  });
  const list = spans(stats, shownPeriod);
  const ranked = tops().map((entry) => ({
    ...entry,
    list: entries(stats.top.filter((x) => x.kind === entry.kind), p.model),
  })).filter((entry) => entry.list.length);
  const devices = stats.labels.filter((l) => l.kind === "device");
  return (
    <View style={{ gap: 28 }}>
      <SettingsTiles
        cells={[
          { label: t("Time"), value: hoursOf(time), note: change(time, earlier, than) },
          {
            label: t("Plays"),
            value: count(plays),
            note: [
              change(plays, earlierPlays, than),
              outside ? plural(outside, "{n} not in your library", "{n} not in your library") : "",
            ].filter(Boolean).join("  ·  ") || undefined,
          },
          {
            label: t("Different titles"),
            value: count(sum(stats.totals.map((entry) => entry.titles))),
          },
          {
            label: t("Days in a row"),
            value: count(stats.streak),
            note: stats.longest_streak > stats.streak
              ? t("Longest: {longestStreak}", { longestStreak: stats.longest_streak })
              : stats.streak > 1
              ? t("Your longest yet")
              : undefined,
          },
        ]}
      />
      <View style={{ gap: 12, paddingHorizontal: inset() }}>
        <Timeline
          list={list}
          daily={stats.span === "day"}
          ended={!!shownPeriod.year && shownPeriod.year < new Date().getFullYear()}
        />
        <View style={cells}>
          <Week hours={stats.hours} />
          {parts.length > 1
            ? (
              <Panel id="stats-kinds" title={t("What you play")}>
                <Split label={t("Time by kind")} slices={parts} total={time} say={hoursOf} />
              </Panel>
            )
            : null}
          {devices.length > 1
            ? (
              <Bars
                id="stats-devices"
                title={t("Where you play")}
                rows={devices}
                say={hoursOf}
              />
            )
            : null}
        </View>
      </View>
      {ranked.length
        ? (
          <Section title={t("Most played")}>
            <View style={[cells, { alignItems: "flex-start" }]}>
              <Each of={ranked} key={(entry) => entry.kind}>
                {(entry) => (
                  <Ranking
                    kind={entry().kind}
                    title={entry().title}
                    icon={entry().icon}
                    list={entry().list}
                  />
                )}
              </Each>
            </View>
          </Section>
        )
        : null}
      <Sound labels={p.sound} />
      {stats.since
        ? (
          <Text style={[type.meta, { paddingHorizontal: inset() }]}>
            {t(
              "On record since {date}. Songs count after half or four minutes, other titles when you finish them.",
              {
                date: sinceDate(new Date(stats.since)),
              },
            )}
          </Text>
        )
        : null}
    </View>
  );
}

/** The figures with their choices, for a page that has its own heading. */
export function StatsPanel(p: { only?: StatsGroup }) {
  const result = signal<
    { key: string; stats?: PlayStats; model?: PageModel; problem?: string } | undefined
  >(undefined);
  const again = signal(0);
  const group = () => p.only ?? (chosen() || undefined);
  /** How it sounds comes after the numbers. */
  const sound = signal<Label[] | undefined>(undefined);
  const years = signal<PlayStats["years"]>([]);
  const key = computed(() => [sessionVersion(), period(), year() ?? "", group() ?? ""].join("/"));
  effect(() => {
    const mine = key();
    again();
    let live = true;
    const show = (value: Omit<NonNullable<ReturnType<typeof result>>, "key">) => {
      if (live) result.set({ key: mine, ...value });
    };
    // The request writes signals, which an effect must not do while it runs.
    queueMicrotask(async () => {
      if (!live) return;
      try {
        const wanted = untracked(asked);
        const labels = playStats(wanted, untracked(group), "labels")
          .then((found) => found.labels, () => []);
        const stats = await playStats(wanted, untracked(group), "numbers");
        if (!live) return;
        years.set(stats.years);
        if (!picked && stats.since && !stats.totals.some((entry) => entry.plays)) {
          picked = true;
          period.set(periods().length - 1);
          return;
        }
        const ids = stats.top.flatMap((entry) => entry.id ?? []);
        // The figures stand on their own when the titles cannot be read.
        const model = ids.length ? await hydrate(ids).catch(() => undefined) : undefined;
        if (!live) return;
        sound.set(undefined);
        show({ stats, model });
        const found = await labels;
        if (live) sound.set(found);
      } catch (e) {
        show({ problem: describe(e) });
      }
    });
    return () => {
      live = false;
    };
  });
  // The last figures stay until the new ones arrive.
  const shown = computed(() => result());
  const problem = computed(() => shown()?.problem);
  const never = computed(() => !!shown()?.stats && !shown()!.stats!.since);
  const quiet = computed(() =>
    !!shown()?.stats && !shown()!.stats!.totals.some((entry) => entry.played_ms)
  );
  return (
    <View style={{ gap: 18 }}>
      <View
        style={[row, { flexWrap: "wrap", gap: 8, paddingHorizontal: inset() - 5 }]}
      >
        <FilterBar
          items={periods().map((x) => x.name)}
          keys={periods().map((_, i) => "period-" + i)}
          active={year() ? "" : "period-" + period()}
          choose={(id) => {
            picked = true;
            batch(() => {
              year.set(undefined);
              period.set(Number(id.slice("period-".length)));
            });
          }}
        />
        {years().length > 1
          ? (
            <FilterMenu
              id="stats-year"
              label={year() ? String(year()) : t("Pick a year")}
              about={year() ? t("Year: {year}", { year: year()! }) : t("Pick a year")}
              on={!!year()}
              items={years().map((y) => ({
                id: String(y.year),
                label: String(y.year),
                note: plural(y.plays, "{n} play", "{n} plays"),
                checked: year() === y.year,
              }))}
              choose={(id) => {
                picked = true;
                year.set(Number(id));
              }}
            />
          )
          : null}
        {p.only ? null : (
          <FilterBar
            items={[t("Everything"), ...groups().map((g) => g.name)]}
            keys={["kind-", ...groups().map((g) => "kind-" + g.id)]}
            active={"kind-" + chosen()}
            choose={(id) => chosen.set(id.slice("kind-".length) as StatsGroup | "")}
          />
        )}
      </View>
      {problem()
        ? (
          <View style={{ gap: 12, paddingHorizontal: inset(), alignItems: "flex-start" }}>
            <Text style={type.body}>{problem()}</Text>
            <Retry small label={t("Try again")} press={() => again.update((n) => n + 1)} />
          </View>
        )
        : !shown()
        ? <Text style={[type.body, { paddingHorizontal: inset() }]}>{t("Adding up…")}</Text>
        : never()
        ? (
          <Empty
            title={t("Nothing on record yet")}
            text={t("Heya now remembers what you play. Play something and this page fills in.")}
            action={t("Go to Home")}
            press={() => openSection("Home")}
          />
        )
        : quiet()
        ? (
          <Text testID="stats-quiet" style={[type.body, { paddingHorizontal: inset() }]}>
            {t("Nothing played in this period.")}
          </Text>
        )
        : (
          <Each of={[shown()!]} key={(x) => x.key}>
            {(x) => <Report stats={x().stats!} model={x().model} group={p.only} sound={sound} />}
          </Each>
        )}
    </View>
  );
}

/** The page in Music. */
export function MusicStats() {
  return (
    <Page flush>
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: compact() ? 16 : 30,
          paddingBottom: 16,
          gap: 8,
        }}
      >
        <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("Your library"))}</Text>
        <Text role="header" style={[type.display, compact() && { fontSize: 34 }]}>
          {t("My sound")}
        </Text>
        <Text style={[type.meta, { fontSize: 14, lineHeight: 20 }]}>
          {t("What you listened to, and how it sounds.")}
        </Text>
      </View>
      <StatsPanel only="music" />
    </Page>
  );
}

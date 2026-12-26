// Coming up: when the next episodes of the library's running series air, as
// a list by day or a month, and the recent ones the server does not have.
import { batch, cleanup, computed, effect, type JSX, signal, Text, untracked, View } from "nsh";
import { describe } from "../api/client";
import {
  airDay,
  type Airing,
  airTime,
  type CalendarEntry,
  dayKey,
  daysUntil,
  loadMissing,
  loadMonth,
  loadUpcoming,
  localDay,
  type MissingPlace,
  type MissingSeries,
  seriesLibraries,
  soon,
  upcoming,
} from "../api/upcoming";
import { SeeAll } from "../components/BrowseControls";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { Section } from "../components/Details";
import { Icon } from "../components/Icon";
import { Page, Rail } from "../components/Layout";
import { missingLines, missingTotal } from "../components/MissingEpisodes";
import { capitals, inside, later, plural, said, t } from "../i18n";
import { monthYear, shortWeekday, weekday, weekdayDay } from "../i18n/dates";
import { landscape } from "../library";
import { openSection, openTitle } from "../store";
import { compact, fill, ink, inset, mainWidth, radius, row, type } from "../theme";
import { Choices, Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

function dayName(key: string) {
  const d = localDay(key);
  const left = daysUntil(key);
  if (left === 0) return t("Today");
  if (left === 1) return t("Tomorrow");
  return weekdayDay(d, d.getFullYear() !== new Date().getFullYear() && left >= 60);
}
const distance = (key: string) => {
  const left = daysUntil(key);
  if (left === 0) return t("Today");
  if (left === 1) return t("Tomorrow");
  if (left === -1) return t("Yesterday");
  if (left < 0) return plural(-left, "{n} days ago", "{n} days ago");
  return left < 14
    ? plural(left, "In {n} days", "In {n} days")
    : left < 60
    ? plural(Math.round(left / 7), "In {n} weeks", "In {n} weeks")
    : plural(Math.round(left / 30), "In {n} months", "In {n} months");
};
const number = (a: Airing) =>
  a.number == null ? "" : (a.season == null ? "" : "S" + a.season + " ") + "E" + a.number;
const premiere = (a: Airing) =>
  a.number === 1 ? (a.season === 1 ? t("New series") : t("New season")) : "";
const line = (a: Airing) => [number(a), a.name].filter(Boolean).join("  ·  ");
const open = (a: Airing) => {
  if (a.title_record) openTitle(a.title_record);
};
const art = (a: Airing) => a.title_record ? landscape(a.title_record) : undefined;

function Mark(p: { text: string }) {
  return (
    <View
      style={{
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 4,
        backgroundColor: ink.selected,
      }}
    >
      <Text style={[type.mono, { fontSize: 9.5, color: ink.accent }]}>{capitals(p.text)}</Text>
    </View>
  );
}

function AiringRow(p: { airing: Airing; id: string; past?: boolean }) {
  const a = p.airing;
  const when = [airTime(a), a.channel].filter(Boolean).join("  ·  ");
  return (
    <Tap
      id={p.id}
      label={[a.title, line(a), dayName(airDay(a)), when].filter(Boolean).join(", ")}
      press={() => open(a)}
      disabled={!a.title_record}
      hover={{ backgroundColor: ink.hover }}
      style={[row, {
        gap: 16,
        paddingVertical: 8,
        paddingHorizontal: 8,
        marginHorizontal: -8,
        borderRadius: radius.card,
      }]}
    >
      <View style={{ width: compact() ? 104 : 136, aspectRatio: 16 / 9 }}>
        <ArtView src={art(a)} radius={radius.art} fallbackIcon="tv" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={[row, { gap: 10 }]}>
          <Text style={[type.title, { numberOfLines: 1, flexShrink: 1 }]}>{a.title}</Text>
          {!p.past && premiere(a) ? <Mark text={premiere(a)} /> : null}
        </View>
        <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
          {line(a) || t("Episode to be announced")}
        </Text>
        {when ? <Text style={[type.meta, { numberOfLines: 1, fontSize: 12 }]}>{when}</Text> : null}
      </View>
      {compact() || (!p.past && daysUntil(airDay(a)) < 2)
        ? null
        : <Text style={type.mono}>{capitals(distance(airDay(a)))}</Text>}
    </Tap>
  );
}

interface Group {
  key: string;
  title: string;
  items: Airing[];
}
/** The next four weeks by day, then by month. */
export function grouped(items: Airing[]): Group[] {
  const groups = new Map<string, Group>();
  for (const a of items) {
    const day = airDay(a);
    const near = daysUntil(day) < 28;
    const d = localDay(day);
    const key = near ? day : day.slice(0, 7);
    const group = groups.get(key) ?? {
      key,
      title: near ? dayName(day) : monthYear(d.getMonth(), d.getFullYear()),
      items: [],
    };
    group.items.push(a);
    groups.set(key, group);
  }
  // A month without days holds what comes after the days shown of that month.
  const place = (g: Group) => g.key.length === 7 ? g.key + "-99" : g.key;
  const list = [...groups.values()].sort((a, b) => place(a).localeCompare(place(b)));
  return list.map((g, i) =>
    g.key.length === 7 && list[i - 1]?.key.startsWith(g.key)
      ? { ...g, title: t("Later in {title}", { title: g.title }) }
      : g
  );
}

function Agenda(p: { items: Airing[] }) {
  return (
    <View style={{ gap: 26 }}>
      <Each of={grouped(p.items)} key={(g) => g.key}>
        {(g) => (
          <Section title={g().title} count={g().items.length}>
            <View style={{ gap: 2, marginTop: -4 }}>
              <Each of={g().items} key={(a) => a.series_id}>
                {(a) => <AiringRow airing={a()} id={"airing-" + a().series_id} />}
              </Each>
            </View>
          </Section>
        )}
      </Each>
    </View>
  );
}

const milestones = {
  series_premiere: later("New series"),
  season_premiere: later("New season"),
  season_finale: later("Season finale"),
  series_finale: later("Series finale"),
} as const;
const marked = (entry: CalendarEntry) =>
  entry.episodes.map((e) => e.milestone).find((m) => !!m) ?? undefined;
/** "S2 E4", or "S2 E1–8" for episodes that came out together. */
function span(entry: CalendarEntry) {
  const seasons = new Map<number, number[]>();
  for (const e of entry.episodes) {
    seasons.set(e.season, [...(seasons.get(e.season) ?? []), e.number]);
  }
  return [...seasons].map(([season, numbers]) => {
    const first = Math.min(...numbers);
    const last = Math.max(...numbers);
    return "S" + season + " E" + first + (last > first ? "–" + last : "");
  }).join(", ");
}
const held = (entry: CalendarEntry) => entry.episodes.filter((e) => e.on_server).length;
const state = (entry: CalendarEntry, today: string) =>
  held(entry) === entry.episodes.length ? t("on this server") : held(entry)
    ? plural(
      entry.episodes.length,
      "{entry} of {n} on this server",
      "{entry} of {n} on this server",
      { entry: held(entry) },
    )
    : entry.day < today
    ? t("not on this server")
    : "";

function DayEntry(p: { entry: CalendarEntry; today: string }) {
  const entry = p.entry;
  const here = held(entry) === entry.episodes.length;
  const gone = !here && entry.day < p.today;
  const mark = marked(entry);
  return (
    <Tap
      id={"month-" + entry.day + "-" + entry.series_id}
      label={[
        entry.title,
        span(entry),
        mark ? said(milestones[mark]) : "",
        dayName(entry.day),
        state(entry, p.today),
      ].filter(Boolean).join(", ")}
      press={() => {
        if (entry.title_record) openTitle(entry.title_record);
      }}
      disabled={!entry.title_record}
      hover={{ backgroundColor: ink.raised }}
      style={{
        paddingHorizontal: 6,
        paddingVertical: 4,
        borderRadius: 5,
        backgroundColor: ink.darkGlass,
        gap: 1,
        opacity: gone ? 0.72 : 1,
      }}
    >
      <View style={[row, { gap: 4 }]}>
        <Text
          style={[type.label, {
            flex: 1,
            fontSize: 11.5,
            numberOfLines: 1,
            color: entry.started ? ink.accent : ink.text,
          }]}
        >
          {entry.title}
        </Text>
        {here ? <Icon name="check" size={10} color={ink.accent} /> : null}
      </View>
      <Text style={[type.time, { fontSize: 10, numberOfLines: 1, color: ink.secondary }]}>
        {mark ? span(entry) + "  ·  " + said(milestones[mark]) : span(entry)}
      </Text>
    </Tap>
  );
}

/** One month as weeks that start on Monday, past months included. */
function Month(p: { mine: boolean }) {
  const now = new Date();
  const today = dayKey(now);
  const offset = signal(0);
  const first = computed(() => new Date(now.getFullYear(), now.getMonth() + offset(), 1));
  const byMonth = signal<Record<string, CalendarEntry[]>>({});
  const failed = signal("");
  const key = () => dayKey(first()).slice(0, 7);
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  function load(month: string) {
    if (untracked(byMonth)[month]) return;
    failed.set("");
    void loadMonth(month).then(
      (entries) => {
        if (alive) byMonth.update((all) => ({ ...all, [month]: entries }));
      },
      (e) => {
        if (alive && untracked(key) === month) failed.set(describe(e));
      },
    );
  }
  effect(() => load(key()));
  const byDay = computed(() => {
    const map = new Map<string, CalendarEntry[]>();
    for (const entry of byMonth()[key()] ?? []) {
      if (!p.mine || entry.started) map.set(entry.day, [...(map.get(entry.day) ?? []), entry]);
    }
    // The shows you watch come first in a full day.
    for (const list of map.values()) {
      list.sort((a, b) => Number(b.started) - Number(a.started) || a.title.localeCompare(b.title));
    }
    return map;
  });
  const weeks = computed(() => {
    const start = first();
    const lead = (start.getDay() + 6) % 7;
    const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    return Array.from(
      { length: Math.ceil((lead + days) / 7) },
      (_, w) =>
        Array.from({ length: 7 }, (_, d) => {
          const n = w * 7 + d - lead + 1;
          return n < 1 || n > days
            ? undefined
            : dayKey(new Date(start.getFullYear(), start.getMonth(), n));
        }),
    );
  });
  const expanded = signal("");
  return (
    <View style={{ paddingHorizontal: inset(), gap: 14 }}>
      <View style={[row, { gap: 6 }]}>
        <Text style={type.section}>
          {monthYear(first().getMonth(), first().getFullYear())}
        </Text>
        <Text accessibilityLiveRegion="polite" style={[type.meta, { flex: 1, marginLeft: 8 }]}>
          {failed() || (byMonth()[key()] ? "" : t("Loading…"))}
        </Text>
        {failed()
          ? <Retry small id="month-retry" label={t("Retry")} press={() => load(untracked(key))} />
          : null}
        {offset() !== 0
          ? <Button small id="month-today" label={t("Today")} press={() => offset.set(0)} />
          : null}
        <Circle
          id="month-back"
          label={t("Previous month")}
          icon="left"
          size={16}
          press={() => offset.set(untracked(offset) - 1)}
        />
        <Circle
          id="month-on"
          label={t("Next month")}
          icon="right"
          size={16}
          press={() => offset.set(untracked(offset) + 1)}
        />
      </View>
      <View style={[row, { gap: 6 }]}>
        <Each of={[1, 2, 3, 4, 5, 6, 0]}>
          {(d) => (
            <Text style={[type.mono, { flex: 1, fontSize: 10 }]}>
              {capitals(shortWeekday(d()))}
            </Text>
          )}
        </Each>
      </View>
      <View style={{ gap: 6 }}>
        <Each of={weeks()} key={(w) => w.find(Boolean) ?? ""}>
          {(week) => (
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Each of={week().map((day, i) => ({ day, i }))} key={(c) => c.day ?? c.i}>
                {(cell) => {
                  const items = () => (cell().day ? byDay().get(cell().day!) ?? [] : []);
                  const shown = () => expanded() === cell().day ? items() : items().slice(0, 3);
                  return (
                    <View
                      style={{
                        flex: 1,
                        minWidth: 0,
                        minHeight: 124,
                        gap: 5,
                        padding: 7,
                        overflow: "hidden",
                        borderRadius: radius.button,
                        backgroundColor: cell().day ? ink.surface : ink.clear,
                        borderWidth: 1,
                        borderColor: cell().day === today ? ink.accent : ink.clear,
                      }}
                    >
                      {items()[0]?.title_record
                        ? (
                          <View style={[fill, { opacity: 0.28 }]}>
                            <ArtView src={landscape(items()[0].title_record!)} />
                          </View>
                        )
                        : null}
                      <Text
                        style={[type.time, {
                          fontSize: 12,
                          color: cell().day === today ? ink.accent : ink.secondary,
                        }]}
                      >
                        {cell().day ? Number(cell().day!.slice(8)) : ""}
                      </Text>
                      <Each of={shown()} key={(entry) => entry.series_id}>
                        {(entry) => <DayEntry entry={entry()} today={today} />}
                      </Each>
                      {items().length > shown().length
                        ? (
                          <Tap
                            id={"month-more-" + cell().day}
                            label={plural(
                              items().length,
                              "Show all {n} shows on {day}",
                              "Show all {n} shows on {day}",
                              { day: dayName(cell().day!) },
                            )}
                            press={() => expanded.set(untracked(cell).day!)}
                            style={{ paddingHorizontal: 6, paddingVertical: 2 }}
                          >
                            <Text style={[type.meta, { fontSize: 11 }]}>
                              {plural(items().length - shown().length, "+{n} more", "+{n} more")}
                            </Text>
                          </Tap>
                        )
                        : null}
                    </View>
                  );
                }}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function MissingRow(p: { item: MissingSeries }) {
  const { report, title_record: title } = untracked(() => p.item);
  const total = missingTotal(report);
  const all = missingLines(report);
  const summary =
    all.slice(0, 3).map((line) => line.title + " (" + inside(line.note) + ")").join(", ") +
    (all.length > 3 ? " " + t("and more") : "");
  return (
    <Tap
      id={"missing-series-" + report.series_id}
      label={report.title + ", " +
        (total ? (plural(total, "{n} episodes not found", "{n} episodes not found") + ", ") : "") +
        summary}
      press={() => {
        if (title) openTitle(title);
      }}
      disabled={!title}
      hover={{ backgroundColor: ink.hover }}
      style={[row, {
        gap: 16,
        paddingVertical: 8,
        paddingHorizontal: 8,
        marginHorizontal: -8,
        borderRadius: radius.card,
      }]}
    >
      <View style={{ width: compact() ? 104 : 136, aspectRatio: 16 / 9 }}>
        <ArtView src={title ? landscape(title) : undefined} radius={radius.art} fallbackIcon="tv" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{report.title}</Text>
        <Text style={[type.meta, { numberOfLines: 2, color: ink.secondary }]}>{summary}</Text>
      </View>
      {total
        ? <Text style={type.mono}>{capitals(plural(total, "{n} episode", "{n} episodes"))}</Text>
        : null}
    </Tap>
  );
}

/** Every series with aired episodes that the server does not have, read as the page scrolls. */
function MissingList() {
  const items = signal<MissingSeries[]>([]);
  const places = signal<MissingPlace[] | undefined>(undefined);
  const loading = signal(false);
  const failed = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  /** Reads on until something new shows: a page can hold only complete series. */
  async function more() {
    if (untracked(loading)) return;
    batch(() => {
      loading.set(true);
      failed.set("");
    });
    try {
      let left = untracked(places) ??
        (await seriesLibraries()).map((l): MissingPlace => ({ library: l.id, offset: 0 }));
      let found = 0;
      while (alive && left.length && found < 12) {
        const page = await loadMissing(left[0]);
        if (!alive) return;
        left = page.next ? [page.next, ...left.slice(1)] : left.slice(1);
        found += page.items.length;
        batch(() => {
          places.set(left);
          const known = new Set(untracked(items).map((i) => i.report.series_id));
          items.set([
            ...untracked(items),
            ...page.items.filter((i) => !known.has(i.report.series_id)),
          ]);
        });
      }
      if (alive && !untracked(places)) places.set([]);
    } catch (e) {
      if (alive) failed.set(describe(e));
    } finally {
      if (alive) loading.set(false);
    }
  }
  void more();
  const done = () => places()?.length === 0;
  return (
    <View style={{ paddingHorizontal: inset(), gap: 14 }}>
      <Text style={[type.meta, { maxWidth: 640 }]}>
        {t(
          "Aired episodes that are not on this server. Series whose files are numbered in another way are left out.",
        )}
      </Text>
      <View style={{ gap: 2 }}>
        <Each of={items()} key={(item) => item.report.series_id}>
          {(item) => <MissingRow item={item()} />}
        </Each>
      </View>
      {failed()
        ? (
          <Notice
            id="missing-error"
            tone="poor"
            text={t("Could not load the list. {failed}", { failed: failed() })}
          />
        )
        : null}
      <Text accessibilityLiveRegion="polite" style={type.meta}>
        {loading()
          ? t("Looking through the series…")
          : done() && !items().length
          ? t("Every aired episode is here.")
          : ""}
      </Text>
      {!loading() && !done()
        ? (
          <Button
            id="missing-load-more"
            label={failed() ? t("Retry") : t("Show more")}
            press={() => void more()}
          />
        )
        : null}
    </View>
  );
}

const view = signal<"list" | "month" | "missing">("list");
const whose = signal<"all" | "mine">("all");

export function Upcoming() {
  void loadUpcoming();
  const pick = (list: Airing[]) => whose() === "mine" ? list.filter((a) => a.started) : list;
  const coming = computed(() => pick(upcoming.coming()));
  const missing = computed(() => pick(upcoming.missing()));
  const month = () => view() === "month" && mainWidth() >= 760;
  const gaps = () => view() === "missing";
  const none = () =>
    !month() && !gaps() && upcoming.loaded() && !coming().length && !missing().length;
  const body = (): JSX.Element | null =>
    gaps()
      ? <MissingList />
      : month()
      ? <Month mine={whose() === "mine"} />
      : coming().length
      ? <Agenda items={coming()} />
      : null;
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 18 }}>
        <View style={{ gap: 8 }}>
          <Text style={[type.mono, { color: ink.accent }]}>{capitals(t("TV · air dates"))}</Text>
          <Text role="header" style={compact() ? type.page : type.display}>{t("Coming up")}</Text>
        </View>
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          <Choices
            id="upcoming-view"
            items={[
              { id: "list", label: t("List") },
              ...(mainWidth() >= 760 ? [{ id: "month", label: t("Month") }] : []),
              { id: "missing", label: t("Missing") },
            ]}
            value={view() === "month" && !month() ? "list" : view()}
            choose={(id) => view.set(id as "list" | "month" | "missing")}
          />
          {gaps() ? null : (
            <Choices
              id="upcoming-whose"
              items={[{ id: "all", label: t("All shows") }, {
                id: "mine",
                label: t("Shows I watch"),
              }]}
              value={whose()}
              choose={(id) => whose.set(id as "all" | "mine")}
            />
          )}
        </View>
      </View>
      {upcoming.error()
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 18 }}>
            <Notice
              id="upcoming-error"
              tone="poor"
              text={t("Could not load the air dates. {error}", {
                error: describe(upcoming.error()),
              })}
              action={
                <Retry
                  small
                  id="upcoming-retry"
                  icon="restart"
                  label={t("Retry")}
                  press={() => void loadUpcoming(true)}
                />
              }
            />
          </View>
        )
        : null}
      {upcoming.loading() && !upcoming.loaded()
        ? (
          <Text
            accessibilityState={{ busy: true }}
            style={[type.mono, { color: ink.accent, paddingHorizontal: inset() }]}
          >
            {capitals(t("Loading air dates…"))}
          </Text>
        )
        : null}
      {none()
        ? (
          <Empty
            title={t("Nothing scheduled")}
            text={whose() === "mine"
              ? t("None of the shows you started has a date for its next episode.")
              : t("None of the shows on this server has a date for its next episode.")}
            action={whose() === "mine" ? t("Show all shows") : t("Browse TV")}
            press={() => (whose() === "mine" ? whose.set("all") : openSection("TV"))}
          />
        )
        : null}
      <View style={{ gap: 34 }}>
        {body()}
        {!gaps() && missing().length
          ? (
            <Section
              title={t("Aired, not on this server")}
              count={missing().length}
              note={t("Last 14 days")}
            >
              <View style={{ gap: 2, marginTop: -4 }}>
                <Each of={missing()} key={(a) => a.series_id}>
                  {(a) => <AiringRow past airing={a()} id={"missing-" + a().series_id} />}
                </Each>
              </View>
            </Section>
          )
          : null}
        {coming().length || missing().length
          ? (
            <Text style={[type.meta, { fontSize: 12, paddingHorizontal: inset() }]}>
              {t(
                "Air dates from TVmaze (CC BY-SA), in your time zone where the exact time is known.",
              )}
            </Text>
          )
          : null}
      </View>
    </Page>
  );
}

/** The TV dashboard's shelf of the next two weeks. Shows nothing without dates. */
export function ComingRail() {
  void loadUpcoming();
  const tile = () => (compact() ? 216 : 262);
  const more = () => openSection("TV", "Coming up");
  return (
    <>
      {soon().length
        ? (
          <Rail
            id="coming-up"
            title={t("Coming up")}
            note={String(upcoming.coming().length)}
            items={soon()}
            itemWidth={tile()}
            more={more}
            extra={<SeeAll id="see-all-coming-up" label={t("coming episodes")} press={more} />}
            keyOf={(a) => a.series_id}
            cell={(a) => (
              <Tap
                id={"coming-" + a.series_id}
                label={[a.title, line(a), dayName(airDay(a))].filter(Boolean).join(", ")}
                press={() => open(a)}
                disabled={!a.title_record}
                hover={{ opacity: 0.86 }}
                style={{ gap: 10, borderRadius: radius.art }}
              >
                <View style={{ width: "100%", aspectRatio: 16 / 9 }}>
                  <ArtView src={art(a)} radius={radius.art} fallbackIcon="tv" />
                  <View style={{ position: "absolute", left: 10, top: 10 }}>
                    <View
                      style={{
                        paddingHorizontal: 7,
                        paddingVertical: 4,
                        borderRadius: 4,
                        backgroundColor: ink.badge,
                      }}
                    >
                      <Text style={[type.mono, { fontSize: 9.5, color: ink.onArt }]}>
                        {capitals(
                          daysUntil(airDay(a)) < 7 && daysUntil(airDay(a)) > 1
                            ? weekday(localDay(airDay(a)).getDay())
                            : distance(airDay(a)),
                        ) +
                          (airTime(a) ? "  " + airTime(a) : "")}
                      </Text>
                    </View>
                  </View>
                </View>
                <View style={{ gap: 4 }}>
                  <Text style={[type.title, { numberOfLines: 1 }]}>{a.title}</Text>
                  <Text style={[type.meta, { numberOfLines: 1 }]}>
                    {line(a) || a.channel || t("Episode to be announced")}
                  </Text>
                </View>
              </Tap>
            )}
          />
        )
        : null}
    </>
  );
}

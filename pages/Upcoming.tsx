// Coming up: when the next episodes of the library's running series air, as
// a list by day or a month, and the recent ones the server does not have.
import { computed, type JSX, signal, Text, untracked, View } from "nsh";
import { describe } from "../api/client";
import {
  airDay,
  type Airing,
  airTime,
  dayKey,
  daysUntil,
  loadUpcoming,
  localDay,
  soon,
  upcoming,
} from "../api/upcoming";
import { SeeAll } from "../components/BrowseControls";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { Section } from "../components/Details";
import { Page, Rail } from "../components/Layout";
import { landscape } from "../library";
import { openSection, openTitle } from "../store";
import { compact, fill, ink, inset, mainWidth, radius, row, type } from "../theme";
import { Choices, Notice } from "./admin/parts";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function dayName(key: string) {
  const d = localDay(key);
  const left = daysUntil(key);
  const date = weekdays[d.getDay()] + " " + d.getDate() + " " + months[d.getMonth()];
  if (left === 0) return "Today";
  if (left === 1) return "Tomorrow";
  return d.getFullYear() === new Date().getFullYear() || left < 60
    ? date
    : date + " " + d.getFullYear();
}
const distance = (key: string) => {
  const left = daysUntil(key);
  if (left === 0) return "Today";
  if (left === 1) return "Tomorrow";
  if (left === -1) return "Yesterday";
  if (left < 0) return -left + " days ago";
  return left < 14
    ? "In " + left + " days"
    : left < 60
    ? "In " + Math.round(left / 7) + " weeks"
    : "In " + Math.round(left / 30) + " months";
};
const number = (a: Airing) =>
  a.number == null ? "" : (a.season == null ? "" : "S" + a.season + " ") + "E" + a.number;
const premiere = (a: Airing) =>
  a.number === 1 ? (a.season === 1 ? "New series" : "New season") : "";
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
      <Text style={[type.mono, { fontSize: 9.5, color: ink.accent }]}>{p.text.toUpperCase()}</Text>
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
          {line(a) || "Episode to be announced"}
        </Text>
        {when ? <Text style={[type.meta, { numberOfLines: 1, fontSize: 12 }]}>{when}</Text> : null}
      </View>
      {compact() || (!p.past && daysUntil(airDay(a)) < 2)
        ? null
        : <Text style={type.mono}>{distance(airDay(a)).toUpperCase()}</Text>}
    </Tap>
  );
}

interface Group {
  key: string;
  title: string;
  items: Airing[];
}
/** The next four weeks by day, then by month. */
function grouped(items: Airing[]): Group[] {
  const groups = new Map<string, Group>();
  for (const a of items) {
    const day = airDay(a);
    const near = daysUntil(day) < 28;
    const d = localDay(day);
    const key = near ? day : day.slice(0, 7);
    const group = groups.get(key) ?? {
      key,
      title: near ? dayName(day) : months[d.getMonth()] + " " + d.getFullYear(),
      items: [],
    };
    group.items.push(a);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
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

/** One month as weeks that start on Monday. This month starts at the current week. */
function Month(p: { items: Airing[] }) {
  const now = new Date();
  const today = dayKey(now);
  const offset = signal(0);
  const first = computed(() => new Date(now.getFullYear(), now.getMonth() + offset(), 1));
  const byDay = computed(() => {
    const map = new Map<string, Airing[]>();
    for (const a of p.items) map.set(airDay(a), [...(map.get(airDay(a)) ?? []), a]);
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
    ).filter((week) => offset() > 0 || week.some((day) => day && day >= today));
  });
  const last = computed(() =>
    p.items.reduce((most, a) => {
      const d = localDay(airDay(a));
      return Math.max(
        most,
        (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth(),
      );
    }, 0)
  );
  const height = 118;
  return (
    <View style={{ paddingHorizontal: inset(), gap: 14 }}>
      <View style={[row, { gap: 6 }]}>
        <Text style={[type.section, { flex: 1 }]}>
          {months[first().getMonth()] + " " + first().getFullYear()}
        </Text>
        <Circle
          id="month-back"
          label="Previous month"
          icon="left"
          size={16}
          disabled={offset() === 0}
          press={() => offset.set(untracked(offset) - 1)}
        />
        <Circle
          id="month-on"
          label="Next month"
          icon="right"
          size={16}
          disabled={offset() >= last()}
          press={() => offset.set(untracked(offset) + 1)}
        />
      </View>
      <View style={[row, { gap: 6 }]}>
        <Each of={[...weekdays.slice(1), weekdays[0]]}>
          {(d) => (
            <Text style={[type.mono, { flex: 1, fontSize: 10 }]}>
              {d().slice(0, 3).toUpperCase()}
            </Text>
          )}
        </Each>
      </View>
      <View style={{ gap: 6 }}>
        <Each of={weeks()} key={(w) => w.find(Boolean) ?? ""}>
          {(week) => (
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Each of={week().map((day, i) => ({ day, i }))} key={(c) => c.i}>
                {(cell) => {
                  const items = () => (cell().day ? byDay().get(cell().day!) ?? [] : []);
                  return (
                    <View
                      style={{
                        flex: 1,
                        minWidth: 0,
                        height,
                        gap: 5,
                        padding: 7,
                        overflow: "hidden",
                        borderRadius: radius.button,
                        backgroundColor: cell().day ? ink.surface : ink.clear,
                        borderWidth: 1,
                        borderColor: cell().day === today ? ink.accent : ink.clear,
                      }}
                    >
                      {items()[0]
                        ? (
                          <View style={[fill, { opacity: 0.32 }]}>
                            <ArtView src={art(items()[0])} />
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
                      <Each of={items().slice(0, 3)} key={(a) => a.series_id}>
                        {(a) => (
                          <Tap
                            id={"month-" + a().series_id}
                            label={a().title + ", " + line(a()) + ", " + dayName(airDay(a()))}
                            press={() => open(a())}
                            disabled={!a().title_record}
                            hover={{ backgroundColor: ink.raised }}
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 4,
                              borderRadius: 5,
                              backgroundColor: ink.darkGlass,
                            }}
                          >
                            <Text
                              style={[type.label, {
                                fontSize: 11.5,
                                numberOfLines: 1,
                                color: a().started ? ink.accent : ink.text,
                              }]}
                            >
                              {a().title}
                            </Text>
                          </Tap>
                        )}
                      </Each>
                      {items().length > 3
                        ? (
                          <Text style={[type.meta, { fontSize: 11 }]}>
                            {"+" + (items().length - 3) + " more"}
                          </Text>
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

const view = signal<"list" | "month">("list");
const whose = signal<"all" | "mine">("all");

export function Upcoming() {
  void loadUpcoming();
  const pick = (list: Airing[]) => whose() === "mine" ? list.filter((a) => a.started) : list;
  const coming = computed(() => pick(upcoming.coming()));
  const missing = computed(() => pick(upcoming.missing()));
  const month = () => view() === "month" && mainWidth() >= 760;
  const none = () => upcoming.loaded() && !coming().length && !missing().length;
  const body = (): JSX.Element | null =>
    coming().length ? month() ? <Month items={coming()} /> : <Agenda items={coming()} /> : null;
  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, paddingBottom: 22, gap: 18 }}>
        <View style={{ gap: 8 }}>
          <Text style={[type.mono, { color: ink.accent }]}>TV · AIR DATES</Text>
          <Text role="header" style={compact() ? type.page : type.display}>Coming up</Text>
        </View>
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          <Choices
            id="upcoming-whose"
            items={[{ id: "all", label: "All shows" }, { id: "mine", label: "Shows I watch" }]}
            value={whose()}
            choose={(id) => whose.set(id as "all" | "mine")}
          />
          {mainWidth() >= 760
            ? (
              <Choices
                id="upcoming-view"
                items={[{ id: "list", label: "List" }, { id: "month", label: "Month" }]}
                value={view()}
                choose={(id) => view.set(id as "list" | "month")}
              />
            )
            : null}
        </View>
      </View>
      {upcoming.error()
        ? (
          <View style={{ paddingHorizontal: inset(), paddingBottom: 18 }}>
            <Notice
              id="upcoming-error"
              tone="poor"
              text={"Could not load the air dates. " + describe(upcoming.error())}
              action={
                <Button
                  small
                  id="upcoming-retry"
                  icon="restart"
                  label="Retry"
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
            LOADING AIR DATES…
          </Text>
        )
        : null}
      {none()
        ? (
          <Empty
            title="Nothing scheduled"
            text={whose() === "mine"
              ? "None of the shows you started has a date for its next episode."
              : "None of the shows on this server has a date for its next episode."}
            action={whose() === "mine" ? "Show all shows" : "Browse TV"}
            press={() => (whose() === "mine" ? whose.set("all") : openSection("TV"))}
          />
        )
        : null}
      <View style={{ gap: 34 }}>
        {body()}
        {missing().length
          ? (
            <Section
              title="Aired, not on this server"
              count={missing().length}
              note="Last 14 days"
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
              Air dates from TVmaze (CC BY-SA), in your time zone where the exact time is known.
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
            title="Coming up"
            note={String(upcoming.coming().length)}
            items={soon()}
            itemWidth={tile()}
            more={more}
            extra={<SeeAll id="see-all-coming-up" label="coming episodes" press={more} />}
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
                        {(daysUntil(airDay(a)) < 7 && daysUntil(airDay(a)) > 1
                          ? weekdays[localDay(airDay(a)).getDay()]
                          : distance(airDay(a))).toUpperCase() +
                          (airTime(a) ? "  " + airTime(a) : "")}
                      </Text>
                    </View>
                  </View>
                </View>
                <View style={{ gap: 4 }}>
                  <Text style={[type.title, { numberOfLines: 1 }]}>{a.title}</Text>
                  <Text style={[type.meta, { numberOfLines: 1 }]}>
                    {line(a) || a.channel || "Episode to be announced"}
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

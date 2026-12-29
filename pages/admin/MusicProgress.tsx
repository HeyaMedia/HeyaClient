// The same colors identify a kind of work in the coverage bars and the history.
import { computed, signal, Text, View } from "nsh";
import { plural, t } from "../../i18n";
import { ink, row, tint, type TintName, type } from "../../theme";
import { Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import type { Schema } from "../../api/client";
import * as admin from "../../api/admin";
import { live, onNews } from "../../api/live";
import { Columns, Split } from "./charts";
import { Card, Pending, Tile } from "./parts";
import { count, span, stamp, when } from "./format";
import { Group, Row } from "../settings/controls";
import { openSection } from "../../store";

type Step = Schema["MusicStep"];
type Analysis = Awaited<ReturnType<typeof admin.musicAnalysis>>;
type Kind = { name: string; color: string; steps: Step[] };
const sum = (values: number[]) => values.reduce((n, x) => n + x, 0);
const waiting = (s: Step) => (s.missing ?? 0) + s.waiting;
const total = (s: Step) => s.done + s.old + waiting(s) + s.failed;
export const counting = (s: Step) => (s.unknown ?? 0) > 0;
const percent = (done: number, all: number) => all ? Math.floor(100 * done / all) + "%" : "—";
export function stepName(s: Step) {
  switch (s.name) {
    case "loudness":
      return t("Even volume");
    case "levels":
      return t("Key, tempo and waveform");
    case "styles":
      return t("Mixes and similar songs");
    case "clap":
      return t("Search by description");
    case "edges":
      return t("Beginning and end");
    case "beats":
      return t("Beats");
    case "fingerprint":
      return t("Fingerprint");
    case "acoustid":
      return "AcoustID";
    default:
      return s.title;
  }
}

function kinds(steps: Step[]) {
  const list: Kind[] = [];
  function add(color: TintName, keys: string[], title?: string) {
    const found = steps.filter((s) => keys.includes(s.name));
    if (found.length) {
      list.push({ name: title ?? stepName(found[0]), color: tint(color), steps: found });
    }
  }
  add("loudness", ["loudness"]);
  add("waveform", ["levels"]);
  add("answers", ["edges", "beats"], t("DJ mixing"));
  add("matching", ["styles"]);
  add("processor", ["clap"]);
  add("upkeep", ["fingerprint", "acoustid"], t("Recognize songs by sound"));
  for (const step of steps) {
    if (!list.some((k) => k.steps.includes(step))) add("analysis", [step.name]);
  }
  return list;
}
export function stepInfo(s: Step) {
  return [
    stepName(s),
    counting(s) ? t("Still counting") : [
      t("{n} done", { n: count(s.done - s.nothing) }),
      s.nothing ? t("{n} with nothing to find", { n: count(s.nothing) }) : "",
      s.old ? t("{n} with an older version", { n: count(s.old) }) : "",
      t("{n} waiting", { n: count(waiting(s)) }),
      t("{n} failed", { n: count(s.failed) }),
      s.unfit ? t("{n} unsuitable", { n: count(s.unfit) }) : "",
      s.per_hour ? plural(s.per_hour, "{n} song per hour", "{n} songs per hour") : "",
      s.per_hour && s.remaining_seconds
        ? t("About {time} left", { time: span(s.remaining_seconds) })
        : "",
    ].filter(Boolean).join(" · "),
    t("Version {version}", { version: s.version }),
    s.version_in_use !== s.version ? t("In use: {version}", { version: s.version_in_use }) : "",
  ].filter(Boolean).join(" · ");
}

/** A direct route to the songs behind a number. Only read an open page. */
function Songs(p: { step: Step }) {
  const page = signal(0);
  const state = signal<Schema["MusicStepState"]>(
    p.step.failed
      ? "failed"
      : p.step.nothing
      ? "nothing"
      : p.step.old
      ? "old"
      : p.step.done
      ? "done"
      : p.step.waiting
      ? "waiting"
      : p.step.missing
      ? "missing"
      : "unfit",
  );
  const choices = () =>
    [
      { key: "failed", name: t("Failed"), size: p.step.failed },
      { key: "nothing", name: t("Nothing found"), size: p.step.nothing },
      { key: "old", name: t("Older version"), size: p.step.old },
      { key: "done", name: t("Done"), size: p.step.done - p.step.nothing },
      { key: "waiting", name: t("Waiting"), size: p.step.waiting },
      { key: "missing", name: t("Not started"), size: p.step.missing ?? 0 },
      { key: "unfit", name: t("Unsuitable"), size: p.step.unfit },
    ] as const;
  const limit = 10;
  return (
    <View style={{ gap: 10 }}>
      <Text style={type.body}>{stepInfo(p.step)}</Text>
      <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
        <Each of={choices().filter((x) => x.size)} key={(x) => x.key}>
          {(x) => (
            <Button
              small
              id={"step-" + p.step.name + "-" + x().key}
              quiet={x().key !== state()}
              label={x().name + " · " + count(x().size)}
              press={() => {
                page.set(0);
                state.set(x().key);
              }}
            />
          )}
        </Each>
      </View>
      <Each
        of={choices().some((x) => x.size && x.key === state())
          ? [{ state: state(), page: page() }]
          : []}
        key={(q) => q.state + q.page}
      >
        {(q) => {
          const data = live(
            () => admin.stepSongs(p.step.name, q().state, q().page * limit, limit),
            onNews,
            () => "step:" + p.step.name + ":" + q().state + ":" + q().page,
          );
          return (
            <View style={{ gap: 8 }}>
              <Pending live={data} id={"step-list-" + p.step.name} what={t("songs")} />
              <Each of={data.data()?.songs ?? []} key={(song) => song.file_id}>
                {(song) => (
                  <View style={{ gap: 3 }}>
                    <Text style={type.label}>{song().title ?? song().path}</Text>
                    <Text style={type.meta}>
                      {[
                        song().artist,
                        song().reason,
                        song().retry_at
                          ? t("Next try: {time}", { time: when(song().retry_at) })
                          : "",
                        song().version,
                      ].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                )}
              </Each>
              {data.data() && !data.data()!.songs.length
                ? <Text style={type.meta}>{t("No songs in this group.")}</Text>
                : null}
              <View style={[row, { gap: 10 }]}>
                {page()
                  ? <Button small label={t("Previous")} press={() => page.update((n) => n - 1)} />
                  : null}
                {data.data()?.more
                  ? <Button small label={t("Next")} press={() => page.update((n) => n + 1)} />
                  : null}
              </View>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

function Coverage(p: { kind: Kind; open: () => void }) {
  const steps = () => p.kind.steps;
  const partial = () => steps().some(counting);
  const all = () => sum(steps().map(total));
  const done = () => sum(steps().map((s) => s.done));
  const summary = () => steps().map(stepInfo).join("\n");
  const slices = () => [
    { name: t("Done"), color: p.kind.color, value: sum(steps().map((s) => s.done - s.nothing)) },
    {
      name: t("Nothing found"),
      color: p.kind.color + "99",
      value: sum(steps().map((s) => s.nothing)),
    },
    { name: t("Older version"), color: p.kind.color + "55", value: sum(steps().map((s) => s.old)) },
    { name: t("Waiting"), color: tint("upkeep") + "55", value: sum(steps().map(waiting)) },
    { name: t("Failed"), color: ink.poor, value: sum(steps().map((s) => s.failed)) },
  ];
  return (
    <Tap
      tip
      id={"progress-" + steps()[0].name}
      label={p.kind.name + "\n" + summary()}
      press={p.open}
      style={{ paddingVertical: 6, gap: 6, minHeight: 48 }}
    >
      <View style={[row, { gap: 9, flexWrap: "wrap" }]}>
        <View style={{ width: 10, height: 10, borderRadius: 4, backgroundColor: p.kind.color }} />
        <Text style={[type.label, { flex: 1, minWidth: 115 }]}>{p.kind.name}</Text>
        <Text style={type.time}>{partial() ? t("Still counting") : percent(done(), all())}</Text>
      </View>
      {partial()
        ? null
        : <Split compact label={p.kind.name} slices={slices()} total={all()} say={count} />}
    </Tap>
  );
}

export function MusicProgress(
  p: { data: Analysis; pause: (paused: boolean) => void; busy: boolean },
) {
  const groups = computed(() => kinds(p.data.steps ?? []));
  const selected = signal("");
  const chosen = () => groups().find((k) => k.steps.some((s) => s.name === selected()));
  const hours = () => p.data.hours ?? [];
  const columns = computed(() =>
    hours().map((hour) => ({
      at: stamp(hour.at) ?? 0,
      note: plural(hour.songs, "{n} song", "{n} songs"),
      values: groups().map((k) => sum(k.steps.map((s) => hour.steps[s.name] ?? 0))),
    }))
  );
  const width = signal(0);
  // Two 360-wide cards and their gap. Measure the actual row, including when a sidebar changes.
  const beside = () => width() >= 736;
  const day = () => p.data.songs_last_day;
  const steps = () => p.data.steps ?? [];
  const partial = () => steps().some(counting);
  const all = () => sum(steps().map(total));
  const finished = () => sum(steps().map((s) => s.done));
  const failed = () => p.data.failed_songs;
  const remaining = () => sum(steps().map((s) => waiting(s) + s.old));
  const batch = () => p.data.batch;
  const waitTime = computed(() => {
    const work = steps().filter((s) => waiting(s) + s.old > 0);
    if (
      partial() || batch()?.paused || !work.length ||
      work.some((s) => !s.per_hour || !s.remaining_seconds || s.waiting)
    ) return;
    // Use the server estimate for one measurement. For several, use their combined measured pace.
    const seconds = work.length === 1
      ? work[0].remaining_seconds!
      : 3600 * remaining() / sum(work.map((s) => s.per_hour!));
    return seconds < 3600
      ? t("Less than an hour left")
      : plural(Math.ceil(seconds / 3600), "About {n} hour left", "About {n} hours left");
  });
  const left = () => plural([remaining(), count(remaining())], "{n} check left", "{n} checks left");
  const songCount = (n: number) => plural([n, count(n)], "{n} song", "{n} songs");
  return (
    <>
      {steps().length
        ? (
          <View style={{ gap: 18 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
              <Tile
                id="music-done"
                title={t("Done")}
                value={partial() ? t("Still counting") : percent(finished(), all())}
                note={partial() ? undefined : t("of all listening work")}
                tip={partial()
                  ? undefined
                  : t("{done} of {total} checks", { done: count(finished()), total: count(all()) })}
              />
              <Tile
                title={t("Waiting")}
                value={partial() ? "—" : waitTime() ?? count(remaining())}
                note={partial() ? undefined : waitTime() ? left() : t("Checks left")}
                tip={partial() ? undefined : left()}
              />
              <Tile
                title={t("Last 24 hours")}
                value={count(day())}
                note={t("Songs analyzed")}
                tip={songCount(day())}
              />
              <Tile
                title={t("Failed")}
                value={partial() ? "—" : count(failed())}
                tone={!partial() && failed() ? "poor" : undefined}
                note={t("Songs to retry")}
                tip={partial() ? undefined : songCount(failed())}
              />
            </View>
            {hours().length && !day()
              ? <Text style={type.body}>{t("No songs were analyzed in the last 24 hours.")}</Text>
              : null}
            <View
              onLayout={(e) => width.set(e.bounds.size.width)}
              style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}
            >
              {day()
                ? (
                  <Card title={t("Done per hour")} basis={360}>
                    <Columns
                      id="music-hours"
                      title={t("Listening work per hour")}
                      columns={columns()}
                      series={groups()}
                      step={3600000}
                      hideLegend={beside()}
                      height={beside() ? Math.max(206, groups().length * 48 - 6) : 206}
                    />
                    {!columns().slice(-3).some((c) => sum(c.values))
                      ? (
                        <Text style={type.meta}>
                          {t("No songs were analyzed in the last three hours.")}
                        </Text>
                      )
                      : null}
                  </Card>
                )
                : null}
              <Card title={t("What is done")} basis={360}>
                <View>
                  <Each of={groups()} key={(k) => k.name}>
                    {(k) => <Coverage kind={k()} open={() => selected.set(k().steps[0].name)} />}
                  </Each>
                </View>
                <Text style={type.meta}>
                  {t(
                    "Gray means waiting and red means failed. Paler colors show older versions or checks that found nothing.",
                  )}
                </Text>
              </Card>
            </View>
          </View>
        )
        : null}
      {batch()
        ? (
          <Group title={t("Right now")}>
            <Row
              name={batch()!.songs
                ? plural(batch()!.songs, "Listening to {n} song", "Listening to {n} songs")
                : batch()!.paused
                ? t("Paused")
                : t("No songs in progress")}
              description={t("Music analysis in your libraries")}
            >
              <Button
                id="music-pause"
                label={batch()!.paused ? t("Resume") : t("Pause")}
                disabled={p.busy}
                press={() => p.pause(!batch()!.paused)}
              />
            </Row>
          </Group>
        )
        : null}
      {chosen()
        ? (
          <Modal
            label={chosen()!.name}
            title={chosen()!.name}
            closeId="step-close"
            close={() => selected.set("")}
            width={680}
          >
            <View style={{ gap: 16 }}>
              <Each of={chosen()!.steps} key={(s) => s.name}>
                {(s) =>
                  counting(s())
                    ? <Text style={type.body}>{stepInfo(s())}</Text>
                    : <Songs step={s()} />}
              </Each>
              <Button
                label={t("Open Activity")}
                press={() => {
                  selected.set("");
                  openSection("Settings", "Activity");
                }}
              />
            </View>
          </Modal>
        )
        : null}
    </>
  );
}

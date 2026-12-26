// Administration › Activity: every kind of background work in one list, with
// its state, progress and times. A row pauses, resumes or starts its work;
// Edit holds the hours, the schedule and the number of jobs at once.
import { scanAll, stopScans } from "./ScanTracker";
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, inside, later, plural, said, sentences, t } from "../../i18n";
import { clockTime, monthDay } from "../../i18n/dates";
import * as admin from "../../api/admin";
import { shared } from "../../api/catalog";
import { describe, failure, type Schema, username } from "../../api/client";
import { type AdminActivity, adminActivity } from "../../api/events";
import { type Live, live, whileWork } from "../../api/live";
import type { WorkKind, WorkQueue } from "../../api/admin";
import type { Schedule } from "../../api/types";
import { Button } from "../../components/Controls";
import { KindIcon, type SymbolName } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { current, openSection, pushView, selectView } from "../../store";
import { ink, row, type TintName, type } from "../../theme";
import { Group } from "../settings/controls";
import {
  count,
  named,
  queueName,
  serverClock,
  span,
  stamp,
  timeOfDay,
  type Tone,
  until,
  when,
} from "./format";
import { heavy, JobList } from "./Jobs";
import {
  Badge,
  Choices,
  confirmation,
  Field,
  Freshness,
  Meter,
  narrow,
  Notice,
  outcome,
  Panel,
  Pending,
  Step,
  Switch,
} from "./parts";
import { RunHistory, scheduleForm } from "./Schedules";

interface Work {
  /** The queue's name, or the schedule's for work without a queue. */
  id: string;
  name: string;
  about: string;
  icon: SymbolName;
  tint: TintName;
  queue?: string;
  schedule?: string;
  /** The kinds of the activity feed that belong to this work. */
  kinds: string[];
  /** Starts it now. Work without this starts by itself when there is something to do. */
  run?: () => Promise<string>;
  /** Another page with more settings for this work. */
  more?: { label: string; page: string };
}

const scheduled = (name: string, said: string) => async () => {
  await admin.runSchedule(name);
  return said;
};

const known = (): Work[] => [
  {
    id: "library",
    name: t("Library scans"),
    about: t(
      "Finds new, changed and removed files. The schedule scans every library that has scheduled scans on.",
    ),
    icon: "folder",
    tint: "scans",
    queue: "library",
    schedule: "library_scan",
    kinds: ["library_scan"],
    run: scanAll,
  },
  {
    id: "library_processing",
    name: t("File details"),
    about: t("Reads the files that a scan found."),
    icon: "libraryList",
    tint: "files",
    queue: "library_processing",
    kinds: ["library_process", "library_probe", "library_identify"],
  },
  {
    id: "metadata_refresh",
    name: t("Matching and details"),
    about: t("Finds titles, descriptions and people for your files, and updates them."),
    icon: "globe",
    tint: "matching",
    schedule: "metadata_refresh",
    kinds: ["metadata_matching", "metadata_refresh"],
    run: scheduled("metadata_refresh", t("Heya looks for newer details now.")),
  },
  {
    id: "artwork",
    name: t("Artwork"),
    about: t("Downloads and resizes posters and covers."),
    icon: "grid",
    tint: "artwork",
    queue: "artwork",
    kinds: ["artwork_warm"],
  },
  {
    id: "audio_preparation",
    name: t("Loudness"),
    about: t("Measures songs, so that they play equally loud, and recognizes them by sound."),
    icon: "volume",
    tint: "loudness",
    queue: "audio_preparation",
    kinds: ["track_loudness", "track_fingerprint"],
  },
  {
    id: "sonic",
    name: t("Music analysis"),
    about: t("Listens to songs for mixes, moods and radio."),
    icon: "equalizer",
    tint: "analysis",
    queue: "sonic",
    schedule: "sonic_analysis",
    kinds: ["sonic_analysis"],
    run: scheduled("sonic_analysis", t("Music analysis starts now.")),
    more: { label: t("Music analysis settings"), page: "Music analysis" },
  },
  {
    id: "video_preparation",
    name: "Trickplay",
    about: t("Makes the small pictures you see while you drag along the timeline."),
    icon: "movie",
    tint: "previews",
    queue: "video_preparation",
    kinds: ["video_trickplay", "video_keyframes"],
    more: { label: t("Trickplay settings"), page: "Trickplay" },
  },
  {
    id: "markers",
    name: t("Intros and credits"),
    about: t(
      "Finds intros and credits: online first if that is on, then by comparing the episodes.",
    ),
    icon: "next",
    tint: "markers",
    queue: "markers",
    kinds: ["detect_markers"],
    more: { label: t("Skip settings"), page: "Skip intro/credits" },
  },
  {
    id: "beside",
    name: t("Saving beside the media"),
    about: t(
      "Puts pictures and NFO files into your media folders, for the libraries that ask for it.",
    ),
    icon: "folder",
    tint: "files",
    queue: "beside",
    kinds: ["save_beside"],
  },
  {
    id: "maintenance",
    name: t("Cleanup and schedules"),
    about: t("Removes old records and starts the work that runs on a schedule."),
    icon: "settings",
    tint: "upkeep",
    queue: "maintenance",
    schedule: "cleanup",
    kinds: ["cleanup", "maintenance"],
    run: scheduled("cleanup", t("Cleanup starts now.")),
  },
];

type State = "running" | "waiting" | "queued" | "paused" | "idle";
const states = (): Record<Exclude<State, "idle">, [string, Tone]> => ({
  running: [t("Running"), "good"],
  waiting: [t("Waiting"), "fair"],
  queued: [t("Queued"), "accent"],
  paused: [t("Paused"), "quiet"],
});

/** The measured part of several jobs together, when they count the same thing. */
function measured(entries: AdminActivity[]) {
  const known = entries.filter((e) => e.done != null && e.total);
  if (!known.length || known.some((e) => e.unit !== known[0].unit)) return;
  const sum = (part: "done" | "total") => known.reduce((n, e) => n + (e[part] ?? 0), 0);
  return {
    done: sum("done"),
    total: sum("total"),
    unit: known[0].unit ?? "",
    library: known.length === 1
      ? shared().find((l) => l.id === known[0].library_id)?.name
      : undefined,
    seconds: Math.max(0, ...known.map((e) => e.remaining_seconds ?? 0)),
  };
}

type Now = Live<Schema["Work"]>;

/** "Paused by you since 23 December", as far as the server still knows it. */
function pausedText(q: WorkQueue) {
  const at = q.paused_since ? new Date(q.paused_since) : undefined;
  const today = at?.toDateString() === new Date().toDateString();
  const since = at &&
    (today ? clockTime(at) : monthDay(at.getMonth(), at.getDate()));
  if (q.paused_by && q.paused_by === username()) {
    return since ? t("Paused by you since {since}.", { since }) : t("Paused by you.");
  }
  const by = q.paused_by;
  return by
    ? since
      ? t("Paused by {person} since {since}.", { person: by, since })
      : t("Paused by {person}.", { person: by })
    : since
    ? t("Paused since {since}.", { since })
    : t("Paused.");
}

/** What the server says about one kind of work now. */
function facts(work: Work, now: Now) {
  const queue = () => now.data()?.queues.find((q) => q.queue === work.queue);
  const schedule = () => now.data()?.schedules.find((s) => s.name === work.schedule);
  // Matching has no queue: titles wait for an answer of the metadata service.
  const matching = () => work.id === "metadata_refresh" ? now.data()?.matching : undefined;
  const entries = () => adminActivity().filter((e) => work.kinds.includes(e.kind));
  const running = () => entries().filter((e) => e.state === "running");
  const waiting = () => queue()?.waiting ?? matching()?.pending ?? 0;
  const failed = () => queue()?.failed ?? 0;
  const state = (): State =>
    queue()?.paused
      ? "paused"
      : queue()?.running || running().length
      ? "running"
      : waiting()
      ? queue()?.open === false ? "waiting" : "queued"
      : "idle";
  // A scan of a network folder counts its top folders, also after a restart.
  const folders = () => {
    const scans = work.id === "library"
      ? (now.data()?.scans ?? []).filter((s) => s.folders_total && !s.waiting)
      : [];
    if (!scans.length) return;
    const sum = (part: "folders_done" | "folders_total") =>
      scans.reduce((n, s) => n + (s[part] ?? 0), 0);
    return {
      done: sum("folders_done"),
      total: sum("folders_total"),
      unit: later("folders"),
      library: scans.length === 1 ? scans[0].library : undefined,
      seconds: 0,
    };
  };
  const progress = () => state() === "running" ? measured(running()) ?? folders() : undefined;
  // Work that used up the day's requests of a service waits for the next day.
  const resumes = () => {
    if (state() !== "queued") return;
    const times = entries().map((e) => stamp(e.resumes_at) ?? 0).filter((at) => at > Date.now());
    return times.length && times.length === entries().length ? Math.min(...times) : undefined;
  };
  const wait = (n: number) => plural(n, "{n} job waits", "{n} jobs wait");
  const text = () => {
    const now = state();
    const left = waiting();
    if (now === "paused") {
      return sentences(
        pausedText(queue()!),
        left ? plural(left, "{n} job waits.", "{n} jobs wait.") : "",
      );
    }
    if (now === "waiting") {
      return t("{left} until {start}.", {
        left: wait(left),
        start: queue()?.window?.start ?? "",
      });
    }
    if (matching() && left) return plural(left, "{n} title to look up.", "{n} titles to look up.");
    if (now === "queued") {
      return resumes()
        ? plural(left, "{n} job waits {until}.", "{n} jobs wait {until}.", {
          until: until(resumes()!),
        })
        : plural(left, "{n} job waits to start.", "{n} jobs wait to start.");
    }
    if (now === "idle") return t("Nothing to do.");
    const p = progress();
    const more = left ? ", " + wait(left) : "";
    if (!p) {
      return plural(
        queue()?.running || running().length,
        "{n} job running{more}.",
        "{n} jobs running{more}.",
        { more },
      );
    }
    const amount = p.unit
      ? t("{done} of {total} {unit}", {
        done: count(p.done),
        total: count(p.total),
        unit: said(p.unit) ?? "",
      })
      : t("{done} of {total}", { done: count(p.done), total: count(p.total) });
    const rest = p.seconds ? ", " + t("about {time} left", { time: span(p.seconds) }) : "";
    return (p.library ? p.library + ": " : "") + amount + rest + more + ".";
  };
  const last = () => schedule()?.last_run ? when(schedule()!.last_run) : "";
  const next = () => {
    const window = queue()?.window;
    if (state() === "paused") return t("When you resume");
    if (schedule()?.next_run) return when(schedule()!.next_run);
    return window ? window.start + "–" + window.end : t("When needed");
  };
  const serverTime = () => serverClock(now.data());
  return { queue, schedule, state, progress, text, last, next, failed, serverTime };
}
type Facts = ReturnType<typeof facts>;

function WorkRow(p: {
  work: Work;
  facts: Facts;
  busy: boolean;
  toggle: () => void;
  run: () => void;
  edit: () => void;
}) {
  const { work, facts: f } = untracked(() => ({ work: p.work, facts: p.facts }));
  const state = computed(() => f.state());
  const failed = f.failed;
  const moving = computed(() => !!f.progress());
  const fraction = () => {
    const now = f.progress();
    return now ? now.done / now.total : 0;
  };
  const action = () => {
    const now = state();
    // Paused work offers only Resume, so nothing goes round a pause unnoticed.
    if (now === "paused") return { id: "resume-", icon: "play" as const, label: t("Resume") };
    if (work.run && (now === "idle" || !work.queue)) {
      return { id: "run-", icon: "play" as const, label: t("Run now") };
    }
    return { id: "pause-", icon: "pause" as const, label: t("Pause") };
  };
  return (
    <View
      testID={"work-" + work.id}
      style={[row, {
        gap: 14,
        rowGap: 8,
        paddingHorizontal: 16,
        paddingVertical: 11,
        minHeight: 70,
        borderTopWidth: 1,
        borderColor: ink.rule,
        flexWrap: narrow() ? "wrap" : "nowrap",
      }]}
    >
      <KindIcon name={work.icon} tint={work.tint} />
      <View style={{ flex: 1, gap: 6, minWidth: 210 }}>
        <View style={[row, { gap: 9, flexWrap: "wrap" }]}>
          <Text style={type.title}>{work.name}</Text>
          {state() === "idle" ? null : (
            <Badge
              id={"work-state-" + work.id}
              label={states()[state() as Exclude<State, "idle">][0]}
              tone={states()[state() as Exclude<State, "idle">][1]}
            />
          )}
        </View>
        <Text style={[type.meta, { lineHeight: 18 }]}>
          {f.text() + (failed() ? (" " + plural(failed(), "{n} failed.", "{n} failed.")) : "")}
        </Text>
        {moving()
          ? <Meter fraction={fraction()} label={t("{name} progress", { name: work.name })} />
          : null}
      </View>
      {narrow() ? null : (
        <View style={{ width: 184, gap: 4 }}>
          {f.last() ? <Text style={type.meta}>{t("Last  {last}", { last: f.last() })}</Text> : null}
          <Text style={type.meta}>{t("Next  {next}", { next: f.next() })}</Text>
        </View>
      )}
      {/* One width for every action, so that the buttons of all rows line up. */}
      <View style={[row, { gap: 6, marginLeft: narrow() ? 48 : 0 }]}>
        <View style={{ width: 128, alignItems: "stretch" }}>
          <Button
            small
            id={action().id + work.id}
            icon={action().icon}
            label={p.busy ? "…" : action().label}
            about={work.name}
            disabled={p.busy}
            press={() => untracked(action).id === "run-" ? p.run() : p.toggle()}
          />
        </View>
        <Button
          small
          quiet
          id={"edit-" + work.id}
          label={t("Edit")}
          about={work.name}
          press={p.edit}
        />
      </View>
    </View>
  );
}

function EditWork(p: {
  work: Work;
  facts: Facts;
  changed: () => Promise<void>;
  close: () => void;
  saved: (text: string) => void;
  toggle: () => void;
  showFailed: () => void;
  stopScans: () => void;
}) {
  const { work, facts: f } = untracked(() => ({ work: p.work, facts: p.facts }));
  const queue = untracked(f.queue);
  const kind = queue?.window_kind as WorkKind["kind"] | null | undefined;
  const schedule = untracked(f.schedule);
  const limited = signal(!!queue?.window);
  const from = signal(queue?.window?.start ?? "01:00");
  const to = signal(queue?.window?.end ?? "07:00");
  const automatic = signal(!!schedule?.enabled);
  const form = schedule ? scheduleForm(schedule) : undefined;
  const atOnce = signal(queue?.workers ?? 1);
  const busy = signal(false);
  const error = signal("");

  async function save() {
    if (busy()) return;
    const start = timeOfDay(from());
    const end = timeOfDay(to());
    if (kind && limited()) {
      if (!start || !end) {
        return error.set(t("Write each time as hours and minutes, such as 01:30."));
      }
      if (start === end) return error.set(t("Choose two different times."));
    }
    const plan = form && automatic() ? form.result() : undefined;
    if (plan && "problem" in plan) return error.set(plan.problem);
    busy.set(true);
    error.set("");
    try {
      if (kind && limited() && (start !== queue?.window?.start || end !== queue?.window?.end)) {
        await admin.setWorkWindow(kind, { start: start!, end: end! });
      }
      if (kind && queue?.window && !limited()) await admin.clearWorkWindow(kind);
      const number = atOnce();
      if (queue && queue.queue === "sonic" && number !== queue.workers) {
        await admin.setMusicAnalysis(number);
      } else if (queue && number !== queue.workers) {
        await admin.setWorkers({ [queue.queue]: number === queue.default_workers ? null : number });
      }
      if (schedule) {
        const expression = plan?.cron !== schedule.expression ? plan?.cron : undefined;
        if (expression || automatic() !== schedule.enabled) {
          await admin.setSchedule(schedule.name, automatic(), expression);
        }
      }
      await p.changed();
      p.saved(t("Saved. {name} uses the new settings.", { name: work.name }));
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const failed = f.failed;
  const label = { fontSize: 10.5 };
  return (
    <Modal
      form
      label={t("Edit {name}", { name: work.name })}
      title={work.name}
      closeId="close-work"
      close={p.close}
      width={580}
      actions={
        <Button
          id="work-save"
          small
          primary
          label={busy() ? t("Saving…") : t("Save")}
          disabled={busy()}
          press={() => void save()}
        />
      }
    >
      <View style={{ gap: 20 }}>
        <Text style={[type.body, { color: ink.secondary }]}>{work.about}</Text>
        {error() ? <Notice id="work-error" tone="poor" text={error()} /> : null}
        {schedule
          ? (
            <View style={{ gap: 14 }}>
              <Switch
                id="work-automatic"
                name={t("Run on a schedule")}
                description={automatic()
                  ? form!.note()
                  : t("Does not start by itself at set times.")}
                on={automatic()}
                change={(on) => automatic.set(on)}
              />
              {automatic() ? form!.view(() => void save()) : null}
            </View>
          )
          : null}
        {kind
          ? (
            <View style={{ gap: 12 }}>
              <Choices
                id="work-hours"
                label={t("Hours")}
                items={[
                  { id: "any", label: t("Any time") },
                  { id: "limited", label: t("Only between") },
                ]}
                value={limited() ? "limited" : "any"}
                choose={(id) => limited.set(id === "limited")}
              />
              {limited()
                ? (
                  <View style={[row, { gap: 12 }]}>
                    <View style={{ flex: 1 }}>
                      <Field
                        id="work-from"
                        label={t("From")}
                        value={from()}
                        change={(v) => from.set(v)}
                        submit={() => void save()}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field
                        id="work-to"
                        label={t("To")}
                        value={to()}
                        change={(v) => to.set(v)}
                        submit={() => void save()}
                      />
                    </View>
                  </View>
                )
                : null}
              {limited()
                ? (
                  <Text style={[type.meta, { lineHeight: 18 }]}>
                    {f.serverTime()
                      ? t(
                        "These are the server's hours. Its clock shows {serverTime} now. Outside these hours new work waits and running jobs finish. Work that you start yourself runs right away.",
                        { serverTime: f.serverTime()! },
                      )
                      : t(
                        "Outside these hours new work waits and running jobs finish. Work that you start yourself runs right away.",
                      )}
                  </Text>
                )
                : null}
            </View>
          )
          : null}
        {queue && queue.max_workers > 1
          ? (
            <View style={{ gap: 8 }}>
              <Text style={[type.mono, label]}>
                {work.id === "sonic" ? capitals(t("Songs at once")) : capitals(t("Jobs at once"))}
              </Text>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Step
                  id="work-fewer"
                  label={t("Fewer jobs at once")}
                  sign="−"
                  disabled={atOnce() <= 1}
                  press={() => atOnce.update((n) => n - 1)}
                />
                <Text
                  testID="work-count"
                  style={[type.time, { minWidth: 28, textAlign: "center" }]}
                >
                  {count(atOnce())}
                </Text>
                <Step
                  id="work-more"
                  label={t("More jobs at once")}
                  sign="+"
                  disabled={atOnce() >= queue.max_workers}
                  press={() => atOnce.update((n) => n + 1)}
                />
                <Text style={[type.meta, { flex: 1, minWidth: 180 }]}>
                  {t(
                    "Default {defaultWorkers}. More finish sooner and leave less power for playback.",
                    { defaultWorkers: queue.default_workers },
                  )}
                </Text>
              </View>
            </View>
          )
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          {queue
            ? (
              <Button
                small
                id="work-toggle"
                icon={f.queue()?.paused ? "play" : "pause"}
                label={f.queue()?.paused ? t("Resume") : t("Pause")}
                press={p.toggle}
              />
            )
            : null}
          {work.id === "library" && (f.queue()?.running || f.queue()?.waiting)
            ? <Button small id="work-stop-scans" label={t("Stop all scans")} press={p.stopScans} />
            : null}
          {work.more
            ? (
              <Button
                small
                quiet
                id="work-options"
                label={work.more.label}
                press={() => {
                  p.close();
                  openSection("Settings", work.more!.page);
                }}
              />
            )
            : null}
          {failed()
            ? (
              <Button
                small
                quiet
                id="work-failed"
                label={plural(failed(), "Show {n} failed job", "Show {n} failed jobs")}
                press={p.showFailed}
              />
            )
            : null}
        </View>
      </View>
    </Modal>
  );
}

function ResumeAll(p: {
  works: Work[];
  queues: WorkQueue[];
  close: () => void;
  resume: (names: string[]) => Promise<void>;
}) {
  const { works, queues } = untracked(() => ({ works: p.works, queues: p.queues }));
  const together = queues.filter((q) => q.paused_with_all).map((q) => q.queue);
  const chosen = signal(works.filter((w) => together.includes(w.queue!)).map((w) => w.queue!));
  const busy = signal(false);
  const error = signal("");
  const groups = [
    { title: t("Paused with Pause all"), works: works.filter((w) => together.includes(w.queue!)) },
    { title: t("Paused on its own"), works: works.filter((w) => !together.includes(w.queue!)) },
  ].filter((g) => g.works.length);
  const waits = (w: Work) => {
    const queue = queues.find((q) => q.queue === w.queue)!;
    const n = queue.waiting;
    return sentences(
      together.includes(queue.queue) ? "" : pausedText(queue),
      n ? plural(n, "{n} job waits.", "{n} jobs wait.") : t("Nothing waits."),
      heavy.includes(w.queue!) ? t("Heavy work.") : "",
    );
  };
  async function go() {
    busy.set(true);
    error.set("");
    try {
      await p.resume(untracked(chosen));
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      label={t("Resume work")}
      title={t("Resume work?")}
      closeId="close-resume"
      close={p.close}
      width={540}
      actions={
        <Button
          id="resume-chosen"
          small
          primary
          label={busy()
            ? t("Working…")
            : chosen().length
            ? t("Resume {chosen}", { chosen: chosen().length })
            : t("Resume")}
          disabled={busy() || !chosen().length}
          press={() => void go()}
        />
      }
    >
      <View style={{ gap: 18 }}>
        <Text style={type.body}>
          {t("Heavy work uses a lot of processor and graphics power, often for hours.")}
        </Text>
        {error() ? <Notice id="resume-error" tone="poor" text={error()} /> : null}
        <Each of={groups} key={(g) => g.title}>
          {(g) => (
            <View style={{ gap: 8 }}>
              <Text style={[type.mono, { fontSize: 10.5 }]}>{capitals(g().title)}</Text>
              <Each of={g().works} key={(w) => w.id}>
                {(w) => (
                  <Switch
                    id={"resume-choice-" + w().id}
                    name={w().name}
                    description={waits(w())}
                    on={chosen().includes(w().queue!)}
                    change={(on) =>
                      chosen.update((all) =>
                        on ? [...all, w().queue!] : all.filter((name) => name !== w().queue)
                      )}
                  />
                )}
              </Each>
            </View>
          )}
        </Each>
      </View>
    </Modal>
  );
}

const plain = (q: WorkQueue): Work => ({
  id: q.queue,
  name: queueName(q.queue),
  about: t("Other background work."),
  icon: "settings",
  tint: "upkeep",
  queue: q.queue,
  kinds: [],
});
const alone = (s: Schedule): Work => ({
  id: s.name,
  name: named(s.name),
  about: t("Runs on a schedule."),
  icon: "restart",
  tint: "upkeep",
  schedule: s.name,
  kinds: [s.name],
  run: scheduled(s.name, t("{name} starts now.", { name: named(s.name) })),
});

// Its counts cover every job that the server still keeps, not only current work.
function JobsTab(p: { say: ReturnType<typeof outcome>; failed?: boolean }) {
  const queues = live(admin.queues, whileWork(5000));
  return <JobList say={p.say} queues={queues} failed={p.failed} />;
}

function HistoryTab() {
  const runs = live(() => admin.runs(undefined, 50), whileWork(10_000), () => "runs");
  return <RunHistory first={runs} />;
}

export function ActivityPanel() {
  const say = outcome();
  const confirm = confirmation();
  const now = live(admin.work, whileWork(5000));
  const queues = () => now.data()?.queues ?? [];
  const page = untracked(current);
  const tab = () => page.views?.["activity"] ?? "work";
  const busy = signal("");
  const editing = signal("");
  const resuming = signal(false);

  // Known work keeps its order. A queue or schedule from a newer server follows it.
  const works = computed(() => [
    ...known().filter((w) => !w.queue || queues().some((q) => q.queue === w.queue)),
    ...queues().filter((q) =>
      !known().some((w) => w.queue === q.queue) &&
      (q.waiting || q.running || q.failed || q.paused)
    ).map(plain),
    ...(now.data()?.schedules ?? []).filter((s) => !known().some((w) => w.schedule === s.name))
      .map(alone),
  ]);
  const held = new Map<string, Facts>();
  const of = (work: Work) => {
    if (!held.has(work.id)) held.set(work.id, facts(work, now));
    return held.get(work.id)!;
  };
  const paused = computed(() =>
    works().filter((w) => queues().find((q) => q.queue === w.queue)?.paused)
  );
  const open = computed(() =>
    works().filter((w) => queues().find((q) => q.queue === w.queue)?.paused === false)
  );
  const failed = () => queues().reduce((n, q) => n + q.failed, 0);
  const scanning = () =>
    of(known()[0]).state() === "running" || of(known()[0]).state() === "queued";
  const summary = () => {
    const all = works().map((w) => of(w).state());
    const of_ = (s: State) => all.filter((x) => x === s).length;
    return [
      of_("running") ? plural(of_("running"), "{n} running", "{n} running") : t("Nothing runs now"),
      of_("waiting")
        ? plural(of_("waiting"), "{n} outside their hours", "{n} outside their hours")
        : "",
      of_("paused") ? plural(of_("paused"), "{n} paused", "{n} paused") : "",
      failed() ? plural(failed(), "{n} failed job", "{n} failed jobs") : "",
    ].filter(Boolean).join(", ") + ".";
  };
  const show = (name: string, queue = "") =>
    pushView(page, {
      views: { ...page.views, "activity": name, "job-queue": queue, "job-kind": "" },
    }, "activity-" + name);

  async function act(id: string, call: () => Promise<string>) {
    if (untracked(busy)) return;
    busy.set(id);
    try {
      say.say(await call());
    } catch (e) {
      say.say(describe(e), failure(e).kind === "conflict" ? "fair" : "poor");
    } finally {
      busy.set("");
      void now.refresh();
    }
  }
  const pause = (work: Work, on: boolean) =>
    act(work.id, async () => {
      await admin.pauseQueues([work.queue!], on);
      return on
        ? t("{name} is paused. Running jobs can finish.", { name: work.name })
        : t("{name} runs again.", { name: work.name });
    });
  function toggle(work: Work) {
    const queue = untracked(of(work).queue);
    if (!queue) return;
    if (!queue.paused || !heavy.includes(queue.queue)) return void pause(work, !queue.paused);
    confirm.ask({
      title: t("Resume {name}?", { name: inside(work.name) }),
      text: queue.waiting
        ? plural(
          queue.waiting,
          "This work uses a lot of processor and graphics power. {n} job can start now.",
          "This work uses a lot of processor and graphics power. {n} jobs can start now.",
        )
        : t("This work uses a lot of processor and graphics power. No job waits now."),
      action: t("Resume"),
      cancel: t("Keep paused"),
      run: () => pause(work, false),
    });
  }
  const pauseAll = () =>
    act("all", async () => {
      await admin.pauseQueues(untracked(open).map((work) => work.queue!), true, true);
      return t("All background work is paused. Running jobs can finish.");
    });
  async function resumeAll(names: string[]) {
    try {
      await admin.pauseQueues(names, false);
      say.say(
        plural(names.length, "{n} kind of work can run again.", "{n} kinds of work can run again."),
      );
    } finally {
      void now.refresh();
    }
  }
  const stopAll = () => act("library", stopScans);

  return (
    <Panel wide gap={18}>
      <View style={[row, { gap: 12, rowGap: 12, flexWrap: "wrap", marginTop: -6 }]}>
        <Text testID="activity-summary" style={[type.label, { flex: 1, minWidth: 220 }]}>
          {now.data() ? summary() : " "}
        </Text>
        <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
          <Button
            small
            id={scanning() ? "activity-stop-scans" : "activity-scan-all"}
            icon={scanning() ? "close" : "search"}
            label={scanning() ? t("Stop scans") : t("Scan all")}
            disabled={!!busy()}
            press={() => untracked(scanning) ? void stopAll() : void act("library", scanAll)}
          />
          {paused().length
            ? (
              <Button
                small
                id="resume-all"
                icon="play"
                label={t("Resume all…")}
                disabled={!!busy()}
                press={() => resuming.set(true)}
              />
            )
            : null}
          {open().length
            ? (
              <Button
                small
                id="pause-all"
                icon="pause"
                label={t("Pause all")}
                disabled={!!busy()}
                press={() => void pauseAll()}
              />
            )
            : null}
        </View>
      </View>
      <Choices
        id="activity"
        name={t("Activity")}
        items={[
          { id: "work", label: t("Work") },
          { id: "jobs", label: t("Jobs") },
          {
            id: "failed",
            label: failed() ? t("Failed {failed}", { failed: count(failed()) }) : t("Failed"),
          },
          { id: "history", label: t("History") },
        ]}
        value={tab()}
        choose={(name) => selectView("activity", name, "work", "activity-" + name)}
      />
      {say.view("activity-outcome")}
      {tab() === "jobs"
        ? <JobsTab say={say} />
        : tab() === "failed"
        ? <JobsTab say={say} failed />
        : tab() === "history"
        ? <HistoryTab />
        : (
          <>
            <Pending live={now} id="activity" what={t("background work")} />
            <Freshness live={now} id="activity" />
            {now.data()
              ? (
                <Group>
                  <Each of={works()} key={(w) => w.id}>
                    {(w) => (
                      <WorkRow
                        work={w()}
                        facts={of(w())}
                        busy={busy() === w().id}
                        toggle={() => toggle(w())}
                        run={() => void act(w().id, w().run!)}
                        edit={() => editing.set(w().id)}
                      />
                    )}
                  </Each>
                </Group>
              )
              : null}
          </>
        )}
      {editing()
        ? (
          <EditWork
            work={untracked(works).find((w) => w.id === editing())!}
            facts={of(untracked(works).find((w) => w.id === editing())!)}
            changed={now.refresh}
            close={() => editing.set("")}
            saved={(text) => say.say(text)}
            toggle={() => {
              const work = untracked(works).find((w) => w.id === untracked(editing))!;
              editing.set("");
              toggle(work);
            }}
            showFailed={() => {
              const work = untracked(works).find((w) => w.id === untracked(editing))!;
              editing.set("");
              show("failed", work.queue);
            }}
            stopScans={() => {
              editing.set("");
              void stopAll();
            }}
          />
        )
        : null}
      {resuming()
        ? (
          <ResumeAll
            works={untracked(paused)}
            queues={untracked(queues)}
            close={() => resuming.set(false)}
            resume={resumeAll}
          />
        )
        : null}
      {confirm.view()}
    </Panel>
  );
}

// Administration › Activity: every kind of background work in one list, with
// its state, progress and times. A row pauses, resumes or starts its work;
// Edit holds the hours, the schedule and the number of jobs at once.
import { scanAll, stopScans } from "./ScanTracker";
import { computed, signal, Text, untracked, View } from "nsh";
import * as admin from "../../api/admin";
import { shared } from "../../api/catalog";
import { describe, failure, type Schema, username } from "../../api/client";
import { type AdminActivity, adminActivity } from "../../api/events";
import { type Live, live } from "../../api/live";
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
  plural,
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

const known: Work[] = [
  {
    id: "library",
    name: "Library scans",
    about:
      "Finds new, changed and removed files. The schedule scans every library that has scheduled scans on.",
    icon: "folder",
    tint: "scans",
    queue: "library",
    schedule: "library_scan",
    kinds: ["library_scan"],
    run: scanAll,
  },
  {
    id: "library_processing",
    name: "File details",
    about: "Reads the files that a scan found.",
    icon: "libraryList",
    tint: "files",
    queue: "library_processing",
    kinds: ["library_process", "library_probe", "library_identify"],
  },
  {
    id: "metadata_refresh",
    name: "Matching and details",
    about: "Finds titles, descriptions and people for your files, and updates them.",
    icon: "globe",
    tint: "matching",
    schedule: "metadata_refresh",
    kinds: ["metadata_matching", "metadata_refresh"],
    run: scheduled("metadata_refresh", "Heya looks for newer details now."),
  },
  {
    id: "artwork",
    name: "Artwork",
    about: "Downloads and resizes posters and covers.",
    icon: "grid",
    tint: "artwork",
    queue: "artwork",
    kinds: ["artwork_warm"],
  },
  {
    id: "audio_preparation",
    name: "Loudness",
    about: "Measures songs, so that they play equally loud, and recognizes them by sound.",
    icon: "volume",
    tint: "loudness",
    queue: "audio_preparation",
    kinds: ["track_loudness", "track_fingerprint"],
  },
  {
    id: "sonic",
    name: "Music analysis",
    about: "Listens to songs for mixes, moods and radio.",
    icon: "equalizer",
    tint: "analysis",
    queue: "sonic",
    schedule: "sonic_analysis",
    kinds: ["sonic_analysis"],
    run: scheduled("sonic_analysis", "Music analysis starts now."),
    more: { label: "Music analysis settings", page: "Music analysis" },
  },
  {
    id: "video_preparation",
    name: "Trickplay",
    about: "Makes the small pictures you see while you drag along the timeline.",
    icon: "movie",
    tint: "previews",
    queue: "video_preparation",
    kinds: ["video_trickplay", "video_keyframes"],
    more: { label: "Trickplay settings", page: "Trickplay" },
  },
  {
    id: "markers",
    name: "Intros and credits",
    about: "Finds intros and credits: online first if that is on, then by comparing the episodes.",
    icon: "next",
    tint: "markers",
    queue: "markers",
    kinds: ["detect_markers"],
    more: { label: "Skip settings", page: "Skip intro/credits" },
  },
  {
    id: "beside",
    name: "Saving beside the media",
    about:
      "Puts pictures and NFO files into your media folders, for the libraries that ask for it.",
    icon: "folder",
    tint: "files",
    queue: "beside",
    kinds: ["save_beside"],
  },
  {
    id: "maintenance",
    name: "Cleanup and schedules",
    about: "Removes old records and starts the work that runs on a schedule.",
    icon: "settings",
    tint: "upkeep",
    queue: "maintenance",
    schedule: "cleanup",
    kinds: ["cleanup", "maintenance"],
    run: scheduled("cleanup", "Cleanup starts now."),
  },
];

type State = "running" | "waiting" | "queued" | "paused" | "idle";
const states: Record<Exclude<State, "idle">, [string, Tone]> = {
  running: ["Running", "good"],
  waiting: ["Waiting", "fair"],
  queued: ["Queued", "accent"],
  paused: ["Paused", "quiet"],
};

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
    (today
      ? at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
      : at.toLocaleDateString(undefined, { day: "numeric", month: "long" }));
  const by = q.paused_by && (q.paused_by === username() ? "you" : q.paused_by);
  return "Paused" + (by ? " by " + by : "") + (since ? " since " + since : "") + ". ";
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
      unit: "folders",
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
  const wait = (n: number) => plural(n, "job") + (n === 1 ? " waits" : " wait");
  const text = () => {
    const now = state();
    const left = waiting();
    if (now === "paused") return pausedText(queue()!) + (left ? wait(left) + "." : "");
    if (now === "waiting") return wait(left) + " until " + queue()?.window?.start + ".";
    if (matching() && left) return plural(left, "title") + " to look up.";
    if (now === "queued") {
      return wait(left) + " " + (resumes() ? until(resumes()!) : "to start") + ".";
    }
    if (now === "idle") return "Nothing to do.";
    const p = progress();
    const more = left ? ", " + wait(left) : "";
    if (!p) return plural(queue()?.running || running().length, "job") + " running" + more + ".";
    return (p.library ? p.library + ": " : "") + count(p.done) + " of " + count(p.total) +
      (p.unit ? " " + p.unit : "") +
      (p.seconds ? ", about " + span(p.seconds) + " left" : "") + more + ".";
  };
  const last = () => schedule()?.last_run ? when(schedule()!.last_run) : "";
  const next = () => {
    const window = queue()?.window;
    if (state() === "paused") return "When you resume";
    if (schedule()?.next_run) return when(schedule()!.next_run);
    return window ? window.start + "–" + window.end : "When needed";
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
    if (now === "paused") return { id: "resume-", icon: "play" as const, label: "Resume" };
    if (work.run && (now === "idle" || !work.queue)) {
      return { id: "run-", icon: "play" as const, label: "Run now" };
    }
    return { id: "pause-", icon: "pause" as const, label: "Pause" };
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
              label={states[state() as Exclude<State, "idle">][0]}
              tone={states[state() as Exclude<State, "idle">][1]}
            />
          )}
        </View>
        <Text style={[type.meta, { lineHeight: 18 }]}>
          {f.text() + (failed() ? " " + count(failed()) + " failed." : "")}
        </Text>
        {moving() ? <Meter fraction={fraction()} label={work.name + " progress"} /> : null}
      </View>
      {narrow() ? null : (
        <View style={{ width: 184, gap: 4 }}>
          {f.last() ? <Text style={type.meta}>{"Last  " + f.last()}</Text> : null}
          <Text style={type.meta}>{"Next  " + f.next()}</Text>
        </View>
      )}
      {/* One width for every action, so that the buttons of all rows line up. */}
      <View style={[row, { gap: 6, marginLeft: narrow() ? 48 : 0 }]}>
        <View style={{ width: 112, alignItems: "stretch" }}>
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
        <Button small quiet id={"edit-" + work.id} label="Edit" about={work.name} press={p.edit} />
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
      if (!start || !end) return error.set("Write each time as hours and minutes, such as 01:30.");
      if (start === end) return error.set("Choose two different times.");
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
      p.saved("Saved. " + work.name + " uses the new settings.");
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
      label={"Edit " + work.name}
      title={work.name}
      closeId="close-work"
      close={p.close}
      width={580}
      actions={
        <Button
          id="work-save"
          small
          primary
          label={busy() ? "Saving…" : "Save"}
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
                name="Run on a schedule"
                description={automatic() ? form!.note() : "Does not start by itself at set times."}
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
                label="Hours"
                items={[
                  { id: "any", label: "Any time" },
                  { id: "limited", label: "Only between" },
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
                        label="From"
                        value={from()}
                        change={(v) => from.set(v)}
                        submit={() => void save()}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Field
                        id="work-to"
                        label="To"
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
                    {(f.serverTime()
                      ? "These are the server's hours. Its clock shows " + f.serverTime() + " now. "
                      : "") +
                      "Outside these hours new work waits and running jobs finish. Work that you start yourself runs right away."}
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
                {work.id === "sonic" ? "SONGS AT ONCE" : "JOBS AT ONCE"}
              </Text>
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Step
                  id="work-fewer"
                  label="Fewer jobs at once"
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
                  label="More jobs at once"
                  sign="+"
                  disabled={atOnce() >= queue.max_workers}
                  press={() => atOnce.update((n) => n + 1)}
                />
                <Text style={[type.meta, { flex: 1, minWidth: 180 }]}>
                  {"Default " + queue.default_workers +
                    ". More finish sooner and leave less power for playback."}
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
                label={f.queue()?.paused ? "Resume" : "Pause"}
                press={p.toggle}
              />
            )
            : null}
          {work.id === "library" && (f.queue()?.running || f.queue()?.waiting)
            ? <Button small id="work-stop-scans" label="Stop all scans" press={p.stopScans} />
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
                label={"Show " + plural(failed(), "failed job")}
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
    { title: "Paused with Pause all", works: works.filter((w) => together.includes(w.queue!)) },
    { title: "Paused on its own", works: works.filter((w) => !together.includes(w.queue!)) },
  ].filter((g) => g.works.length);
  const waits = (w: Work) => {
    const queue = queues.find((q) => q.queue === w.queue)!;
    const n = queue.waiting;
    return (together.includes(queue.queue) ? "" : pausedText(queue)) +
      (n ? plural(n, "job") + (n === 1 ? " waits." : " wait.") : "Nothing waits.") +
      (heavy.includes(w.queue!) ? " Heavy work." : "");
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
      label="Resume work"
      title="Resume work?"
      closeId="close-resume"
      close={p.close}
      width={540}
      actions={
        <Button
          id="resume-chosen"
          small
          primary
          label={busy() ? "Working…" : chosen().length ? "Resume " + chosen().length : "Resume"}
          disabled={busy() || !chosen().length}
          press={() => void go()}
        />
      }
    >
      <View style={{ gap: 18 }}>
        <Text style={type.body}>
          Heavy work uses a lot of processor and graphics power, often for hours.
        </Text>
        {error() ? <Notice id="resume-error" tone="poor" text={error()} /> : null}
        <Each of={groups} key={(g) => g.title}>
          {(g) => (
            <View style={{ gap: 8 }}>
              <Text style={[type.mono, { fontSize: 10.5 }]}>{g().title.toUpperCase()}</Text>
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
  about: "Other background work.",
  icon: "settings",
  tint: "upkeep",
  queue: q.queue,
  kinds: [],
});
const alone = (s: Schedule): Work => ({
  id: s.name,
  name: named(s.name),
  about: "Runs on a schedule.",
  icon: "restart",
  tint: "upkeep",
  schedule: s.name,
  kinds: [s.name],
  run: scheduled(s.name, named(s.name) + " starts now."),
});

// Its counts cover every job that the server still keeps, not only current work.
function JobsTab(p: { say: ReturnType<typeof outcome>; failed?: boolean }) {
  const queues = live(admin.queues, () => 5000);
  return <JobList say={p.say} queues={queues} failed={p.failed} />;
}

function HistoryTab() {
  const runs = live(() => admin.runs(undefined, 50), () => 10000, () => "runs");
  return <RunHistory first={runs} />;
}

export function ActivityPanel() {
  const say = outcome();
  const confirm = confirmation();
  const now = live(admin.work, () => 5000);
  const queues = () => now.data()?.queues ?? [];
  const page = untracked(current);
  const tab = () => page.views?.["activity"] ?? "work";
  const busy = signal("");
  const editing = signal("");
  const resuming = signal(false);

  // Known work keeps its order. A queue or schedule from a newer server follows it.
  const works = computed(() => [
    ...known.filter((w) => !w.queue || queues().some((q) => q.queue === w.queue)),
    ...queues().filter((q) =>
      !known.some((w) => w.queue === q.queue) &&
      (q.waiting || q.running || q.failed || q.paused)
    ).map(plain),
    ...(now.data()?.schedules ?? []).filter((s) => !known.some((w) => w.schedule === s.name))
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
  const scanning = () => of(known[0]).state() === "running" || of(known[0]).state() === "queued";
  const summary = () => {
    const all = works().map((w) => of(w).state());
    const of_ = (s: State) => all.filter((x) => x === s).length;
    return [
      of_("running") ? of_("running") + " running" : "Nothing runs now",
      of_("waiting") ? of_("waiting") + " outside their hours" : "",
      of_("paused") ? of_("paused") + " paused" : "",
      failed() ? plural(failed(), "failed job") : "",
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
      return on ? work.name + " is paused. Running jobs can finish." : work.name + " runs again.";
    });
  function toggle(work: Work) {
    const queue = untracked(of(work).queue);
    if (!queue) return;
    if (!queue.paused || !heavy.includes(queue.queue)) return void pause(work, !queue.paused);
    confirm.ask({
      title: "Resume " + work.name.toLowerCase() + "?",
      text: "This work uses a lot of processor and graphics power. " +
        (queue.waiting ? plural(queue.waiting, "job") + " can start now." : "No job waits now."),
      action: "Resume",
      cancel: "Keep paused",
      run: () => pause(work, false),
    });
  }
  const pauseAll = () =>
    act("all", async () => {
      await admin.pauseQueues(untracked(open).map((work) => work.queue!), true, true);
      return "All background work is paused. Running jobs can finish.";
    });
  async function resumeAll(names: string[]) {
    try {
      await admin.pauseQueues(names, false);
      say.say(plural(names.length, "kind") + " of work can run again.");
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
            label={scanning() ? "Stop scans" : "Scan all"}
            disabled={!!busy()}
            press={() => untracked(scanning) ? void stopAll() : void act("library", scanAll)}
          />
          {paused().length
            ? (
              <Button
                small
                id="resume-all"
                icon="play"
                label="Resume all…"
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
                label="Pause all"
                disabled={!!busy()}
                press={() => void pauseAll()}
              />
            )
            : null}
        </View>
      </View>
      <Choices
        id="activity"
        name="Activity"
        items={[
          { id: "work", label: "Work" },
          { id: "jobs", label: "Jobs" },
          { id: "failed", label: failed() ? "Failed " + count(failed()) : "Failed" },
          { id: "history", label: "History" },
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
            <Pending live={now} id="activity" what="background work" />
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

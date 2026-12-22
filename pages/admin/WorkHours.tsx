// Work hours in Administration › Schedules: when the heavy queues may run.
// The server keeps minutes after midnight in UTC; people read their own clock.
import { computed, signal, Text, untracked, View } from "nsh";
import { setWorkHours, type WorkHours, workHours } from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { row, type } from "../../theme";
import { Group, SwitchChoice } from "../settings/controls";
import { named, when, zone } from "./format";
import { Badge, Field, Notice, type outcome, Part, Pending } from "./parts";

const day = 24 * 60;
const pad = (n: number) => String(n).padStart(2, "0");

/** UTC minutes after midnight as "01:30" on a clock `offset` minutes ahead. */
export function localClock(minutes: number, offset = zone()) {
  const m = ((minutes + offset) % day + day) % day;
  return pad(Math.floor(m / 60)) + ":" + pad(m % 60);
}
/** "1:30", "01.30" or "0130" on that clock as UTC minutes. Undefined for anything else. */
export function utcMinutes(text: string, offset = zone()) {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return;
  return ((Number(m[1]) * 60 + Number(m[2]) - offset) % day + day) % day;
}

type Queue = WorkHours["queues"][number];
const work: Record<Queue, [name: string, about: string]> = {
  sonic: ["Music analysis", "Listens to every song for mixes, moods and similar music."],
  markers: ["Intro and credits detection", "Compares the episodes of a season."],
  audio_preparation: ["Loudness and fingerprints", "Measures songs for volume leveling."],
  video_preparation: ["Video previews", "Makes the pictures above the seek bar."],
};
const queues = Object.keys(work) as Queue[];

export function WorkHoursPart(p: { say: ReturnType<typeof outcome> }) {
  const hours = live(workHours, () => 30000);
  const loaded = computed(() => !!hours.data());
  return (
    <Part id="work-hours" title="Work hours" note="YOUR TIME ZONE">
      <Pending live={hours} id="work-hours" what="work hours" />
      {loaded()
        ? <Editor hours={() => hours.data()!} saved={(now) => hours.set(now)} say={p.say} />
        : null}
    </Part>
  );
}

function Editor(p: {
  hours: () => WorkHours;
  saved: (now: WorkHours) => void;
  say: ReturnType<typeof outcome>;
}) {
  const start = untracked(p.hours);
  const on = signal(start.enabled);
  const from = signal(localClock(start.start));
  const to = signal(localClock(start.end));
  const covered = signal<Queue[]>(start.queues);
  const busy = signal(false);
  const error = signal("");
  const changed = computed(() => {
    const now = p.hours();
    return on() !== now.enabled ||
      utcMinutes(from()) !== now.start || utcMinutes(to()) !== now.end ||
      queues.some((q) => covered().includes(q) !== now.queues.includes(q));
  });
  const status = () => {
    const now = p.hours();
    if (!now.enabled) return "Heavy work runs at any time.";
    const until = now.next_change ? when(now.next_change) : "";
    if (now.open) return "Heavy work may run until " + until + ".";
    return (now.held.length
      ? now.held.map((q) => work[q as Queue]?.[0] ?? named(q)).join(", ")
      : "Nothing") +
      (now.held.length === 1 ? " waits" : now.held.length ? " wait" : " is held") + " until " +
      until + ".";
  };
  async function save() {
    const begin = utcMinutes(untracked(from));
    const end = utcMinutes(untracked(to));
    if (begin == null || end == null) {
      return error.set("Write each time as hours and minutes, such as 01:30.");
    }
    if (begin === end) {
      return error.set("The two times are the same. Choose a start and a later end.");
    }
    if (untracked(on) && !untracked(covered).length) {
      return error.set("Choose at least one kind of work.");
    }
    error.set("");
    busy.set(true);
    try {
      const now = await setWorkHours({
        enabled: untracked(on),
        start: begin,
        end,
        queues: untracked(covered),
      });
      p.saved(now);
      p.say.say(
        now.enabled
          ? "Heavy work runs from " + localClock(now.start) + " to " + localClock(now.end) + "."
          : "Heavy work runs at any time.",
      );
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 16, maxWidth: 760 }}>
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Badge
          id="work-hours-state"
          label={!p.hours().enabled ? "Off" : p.hours().open ? "Open" : "Holding"}
          tone={!p.hours().enabled ? "quiet" : p.hours().open ? "good" : "fair"}
        />
        <Text testID="work-hours-status" style={[type.meta, { flexShrink: 1 }]}>{status()}</Text>
      </View>
      <Group footer="Outside these hours new jobs wait, also those you start by hand. A running job finishes. Playback is never held.">
        <SwitchChoice
          id="work-hours-on"
          name="Run heavy work only at certain hours"
          description="Keeps the server quiet while people use it."
          checked={on()}
          change={(value) => on.set(value)}
        />
        {on()
          ? (
            <>
              <View
                style={[row, { gap: 14, flexWrap: "wrap", padding: 18 }]}
              >
                <Field
                  id="work-hours-from"
                  label="From"
                  value={from()}
                  change={(v) => from.set(v)}
                />
                <Field id="work-hours-to" label="To" value={to()} change={(v) => to.set(v)} />
              </View>
              <Each of={queues} key={(q) => q}>
                {(q) => (
                  <SwitchChoice
                    id={"work-hours-" + q()}
                    name={work[q()][0]}
                    description={work[q()][1]}
                    checked={covered().includes(q())}
                    change={(value) =>
                      covered.update((all) =>
                        value
                          ? queues.filter((x) => x === q() || all.includes(x))
                          : all.filter((x) => x !== q())
                      )}
                  />
                )}
              </Each>
            </>
          )
          : null}
      </Group>
      {error() ? <Notice id="work-hours-error" tone="poor" text={error()} /> : null}
      <View style={row}>
        <Button
          id="work-hours-save"
          primary
          small
          label={busy() ? "Saving…" : "Save work hours"}
          disabled={busy() || !changed()}
          press={() => void save()}
        />
      </View>
    </View>
  );
}

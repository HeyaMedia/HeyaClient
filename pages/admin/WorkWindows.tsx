// Work windows in Administration › Schedules: the daily hours of each kind of
// background work. The times are the server's own clock.
import { signal, Text, untracked, View } from "nsh";
import {
  clearWorkWindow,
  setWorkWindow,
  type WorkKind,
  type WorkWindows,
  workWindows,
} from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Icon, type SymbolName } from "../../components/Icon";
import { ink, row, type } from "../../theme";
import { Group } from "../settings/controls";
import { zone } from "./format";
import { Badge, Field, Notice, type outcome, Part, Pending } from "./parts";

const pad = (n: number) => String(n).padStart(2, "0");

/** "1:30", "01.30" or "0130" as "01:30". Undefined for anything else. */
export function clock(text: string) {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(text.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return;
  return pad(Number(m[1])) + ":" + m[2];
}

type Kind = WorkKind["kind"];
const work: Record<Kind, [name: string, about: string, icon: SymbolName]> = {
  library_scans: ["Library scans", "Scheduled scans and scans after a folder changes.", "folder"],
  skip_markers: ["Skip markers", "Finds the intro and credits of each season.", "next"],
  music_analysis: ["Music analysis", "Listens to songs for mixes, moods and radio.", "activity"],
  audio_preparation: ["Loudness", "Measures songs and albums for volume leveling.", "volume"],
  video_preparation: ["Video previews", "Makes the pictures above the seek bar.", "movie"],
  artwork: ["Artwork", "Downloads and resizes posters and covers.", "grid"],
  maintenance: ["Maintenance", "Scheduled cleanup and database tasks.", "settings"],
};

export function WorkWindowsPart(p: { say: ReturnType<typeof outcome> }) {
  const windows = live(workWindows, () => 15000);
  // The server's clock matters only when it differs from this device's.
  const note = () => {
    const now = windows.data();
    if (!now || now.utc_offset_minutes === zone()) return "WHEN BACKGROUND WORK MAY RUN";
    const at = new Date(Date.parse(now.now) + now.utc_offset_minutes * 60000);
    return "SERVER TIME, NOW " + pad(at.getUTCHours()) + ":" + pad(at.getUTCMinutes());
  };
  return (
    <Part id="work-windows" title="Work windows" note={note()}>
      <Pending live={windows} id="work-windows" what="work windows" />
      {windows.data()
        ? (
          <Group footer="Outside its hours, new work waits and running jobs finish. Anything you start yourself runs right away.">
            <Each of={windows.data()!.kinds} key={(k) => k.kind}>
              {(k) => <Line item={k()} saved={(now) => windows.set(now)} say={p.say} />}
            </Each>
          </Group>
        )
        : null}
    </Part>
  );
}

function Line(p: {
  item: WorkKind;
  saved: (now: WorkWindows) => void;
  say: ReturnType<typeof outcome>;
}) {
  const kind = untracked(() => p.item.kind);
  const [name, about, icon] = work[kind] ?? [kind, "", "settings"];
  const editing = signal(false);
  const from = signal("");
  const to = signal("");
  const busy = signal(false);
  const error = signal("");
  const state = (): [string, "good" | "fair" | "quiet"] =>
    p.item.paused
      ? ["Paused", "quiet"]
      : p.item.running
      ? ["Running " + p.item.running, "good"]
      : p.item.waiting
      ? [p.item.waiting.toLocaleString() + (p.item.open ? " queued" : " waiting"), "fair"]
      : ["Idle", "quiet"];
  const hours = () => p.item.window ? p.item.window.start + "–" + p.item.window.end : "Any time";
  const edit = () => {
    from.set(p.item.window?.start ?? "01:00");
    to.set(p.item.window?.end ?? "02:00");
    error.set("");
    editing.set(true);
  };
  async function change(call: () => Promise<WorkWindows>, said: string) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      p.saved(await call());
      editing.set(false);
      p.say.say(said);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  function save() {
    const start = clock(untracked(from));
    const end = clock(untracked(to));
    if (!start || !end) return error.set("Write each time as hours and minutes, such as 01:30.");
    if (start === end) return error.set("Choose two different times.");
    void change(
      () => setWorkWindow(kind, { start, end }),
      name + " runs from " + start + " to " + end + ".",
    );
  }
  return (
    <View
      testID={"window-" + kind}
      style={{
        paddingHorizontal: 18,
        paddingVertical: 13,
        gap: 14,
        borderTopWidth: 1,
        borderColor: ink.rule,
      }}
    >
      {/* In a narrow window the state and hours go below the name. */}
      <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
        <View style={[row, { flex: 1, minWidth: 240, gap: 14 }]}>
          <Icon name={icon} size={18} color={p.item.window ? ink.accent : ink.muted} />
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={type.label}>{name}</Text>
            <Text style={type.meta}>{about}</Text>
          </View>
        </View>
        <View style={[row, { gap: 14 }]}>
          <View>
            <Badge label={state()[0]} tone={state()[1]} />
          </View>
          <Text
            style={[type.mono, {
              minWidth: 96,
              textAlign: "right",
              color: p.item.window ? ink.accent : ink.muted,
            }]}
          >
            {hours()}
          </Text>
          <Button
            id={"window-" + kind + "-edit"}
            small
            label={editing() ? "Cancel" : p.item.window ? "Change" : "Set hours"}
            press={() => editing() ? editing.set(false) : edit()}
          />
        </View>
      </View>
      {editing()
        ? (
          <View style={{ gap: 12, paddingLeft: 32 }}>
            <View style={[row, { gap: 14, flexWrap: "wrap", alignItems: "flex-end" }]}>
              <View style={{ width: 200 }}>
                <Field
                  id={"window-" + kind + "-from"}
                  label="From"
                  value={from()}
                  change={(v) => from.set(v)}
                  submit={save}
                />
              </View>
              <View style={{ width: 200 }}>
                <Field
                  id={"window-" + kind + "-to"}
                  label="To"
                  value={to()}
                  change={(v) => to.set(v)}
                  submit={save}
                />
              </View>
              <Button
                id={"window-" + kind + "-save"}
                primary
                small
                label={busy() ? "Saving…" : "Save"}
                disabled={busy()}
                press={save}
              />
              {p.item.window
                ? (
                  <Button
                    id={"window-" + kind + "-clear"}
                    small
                    label="Any time"
                    disabled={busy()}
                    press={() =>
                      void change(() => clearWorkWindow(kind), name + " runs at any time.")}
                  />
                )
                : null}
            </View>
            {error()
              ? <Notice id={"window-" + kind + "-error"} tone="poor" text={error()} />
              : null}
          </View>
        )
        : null}
    </View>
  );
}

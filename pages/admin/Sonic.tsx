// Administration › Music analysis: sonic analysis coverage per music
// library, the worker's measured inference providers, and a run per library.
// The jobs themselves are in the "sonic" queue under Jobs.
import { signal, Text, untracked, View } from "nsh";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import type { SonicLibrary } from "../../api/types";
import {
  Badge,
  Choices,
  Freshness,
  Meter,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Switch,
  Table,
} from "./parts";
import { count, plural } from "./format";

/** Queues missing analyses for one music library (POST /v1/admin/libraries/{id}/sonic). */
export function AnalyzeMusic(
  p: {
    library: { id: string; name: string };
    scheduled?: boolean;
    close: () => void;
    done: (text: string) => void;
  },
) {
  const schedule = signal<"keep" | "on" | "off">("keep");
  const retry = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function go() {
    busy.set(true);
    error.set("");
    try {
      const choice = untracked(schedule);
      const { queued } = await admin.startSonic(p.library.id, {
        retry: untracked(retry),
        ...(choice === "keep" ? {} : { scheduled: choice === "on" }),
      });
      p.done(
        queued
          ? "Queued " + plural(queued, "analysis", "analyses") + " for " + p.library.name +
            ". The worker adds the rest as slots open."
          : "Every track of " + p.library.name + " is analyzed or queued already.",
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "missing"
          ? "Music analysis works on music libraries only (HTTP 404)."
          : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      label={"Analyze " + p.library.name}
      title={"Analyze " + p.library.name}
      eyebrow="Music analysis"
      closeId="close-sonic"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 12 }}>
        <Text style={type.body}>
          The worker analyzes tracks without a profile on this server: loudness, tempo, key, styles
          and similarity. Audio stays on the server.
        </Text>
        <Choices
          id="sonic-schedule"
          label="Scheduled analysis"
          items={[
            {
              id: "keep",
              label: p.scheduled === undefined
                ? "Keep as is"
                : p.scheduled
                ? "Keep included"
                : "Keep left out",
            },
            { id: "on", label: "Include this library" },
            { id: "off", label: "Leave it out" },
          ]}
          value={schedule()}
          choose={(v) => schedule.set(v as "keep" | "on" | "off")}
        />
        <Switch
          id="sonic-retry"
          name="Retry failed and cancelled tracks"
          description="Resolve the reported problem first. Silent audio fails again."
          on={retry()}
          change={(v) => retry.set(v)}
        />
        {error() ? <Notice id="sonic-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="sonic-start"
            primary
            icon="play"
            label={busy() ? "Queuing…" : "Analyze"}
            disabled={busy()}
            press={() => void go()}
          />
        </View>
      </View>
    </Modal>
  );
}

const providers = (l: SonicLibrary) =>
  Object.entries(l.latest_timings ?? {})
    .map(([name, t]) =>
      name + (t.error
        ? " (" + t.error.replace(/_/g, " ") + ")"
        : t.us != null
        ? " " + count(t.us / 1000) + " ms" + (t.verified === false ? ", rejected" : "")
        : "")
    )
    .join(" · ");

export function SonicPanel() {
  const say = outcome();
  const status = live(admin.sonic, () => 10000);
  const analyzing = signal<SonicLibrary | null>(null);
  const totals = () => {
    const list = status.data() ?? [];
    const failed = list.reduce((n, l) => n + l.failed, 0);
    return [
      { label: "Music libraries", value: count(list.length) },
      { label: "Analyzed tracks", value: count(list.reduce((n, l) => n + l.analyzed, 0)) },
      { label: "Queued", value: count(list.reduce((n, l) => n + l.queued, 0)) },
      { label: "Failed", value: count(failed), color: failed ? ink.poor : undefined },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger cells={totals()} />
      </View>
      <Panel wide>
        {say.view("sonic-outcome")}
        <Part
          id="sonic"
          title="Music analysis"
          note={status.data()
            ? plural(status.data()!.length, "library", "libraries").toUpperCase()
            : undefined}
          extra={
            <Button
              small
              id="sonic-refresh"
              icon="restart"
              label="Refresh"
              press={() => void status.refresh()}
            />
          }
        >
          <Pending live={status} id="sonic" what="music analysis" />
          <Freshness live={status} id="sonic" />
          {status.data()
            ? (
              <Table
                id="sonic-table"
                rows={status.data()!}
                keyOf={(l) => l.library_id}
                empty="No music libraries registered. Add a music library in Libraries to analyze tracks."
                actionsWidth={110}
                columns={[
                  {
                    label: "Library",
                    flex: 1.1,
                    cell: (l) => (
                      <View style={{ gap: 4 }}>
                        <Text style={[type.title, { fontSize: 14 }]}>{l.name}</Text>
                        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                          <Badge
                            label={l.scheduled ? "Scheduled" : "Manual"}
                            tone={l.scheduled ? "good" : "quiet"}
                          />
                          {l.pending
                            ? (
                              <Badge
                                id={"sonic-pending-" + l.library_id}
                                label="Queuing"
                                tone="accent"
                              />
                            )
                            : null}
                        </View>
                      </View>
                    ),
                  },
                  {
                    label: "Analyzed",
                    flex: 1.4,
                    cell: (l) => (
                      <View style={{ gap: 6, width: "100%" }}>
                        <Text style={[type.time, { fontSize: 13 }]}>
                          {count(l.analyzed) + " of " + count(l.eligible) + " tracks"}
                        </Text>
                        <Meter
                          label={l.name + " analysis coverage"}
                          fraction={l.eligible ? l.analyzed / l.eligible : 0}
                        />
                      </View>
                    ),
                  },
                  { label: "Queued", flex: 0.6, figure: true, text: (l) => count(l.queued) },
                  { label: "Failed", flex: 0.6, figure: true, text: (l) => count(l.failed) },
                  {
                    label: "Per track",
                    flex: 0.7,
                    figure: true,
                    text: (l) => (l.mean_ms != null ? (l.mean_ms / 1000).toFixed(1) + " s" : "—"),
                  },
                  {
                    label: "Provider",
                    flex: 1.3,
                    text: (l) =>
                      (l.latest_provider ?? "Not measured") +
                      (providers(l) ? " · " + providers(l) : ""),
                  },
                ]}
                actions={(l) => (
                  <Button
                    small
                    id={"analyze-" + l.library_id}
                    icon="play"
                    label="Analyze"
                    press={() => analyzing.set(l)}
                  />
                )}
              />
            )
            : null}
          <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
            Analysis jobs run in the Music analysis queue; pause, cancel or retry them under Jobs.
            The schedule is under Schedules.
          </Text>
        </Part>
        {analyzing()
          ? (
            <AnalyzeMusic
              library={{ id: analyzing()!.library_id, name: analyzing()!.name }}
              scheduled={analyzing()!.scheduled}
              close={() => analyzing.set(null)}
              done={(text) => {
                say.say(text);
                void status.refresh();
              }}
            />
          )
          : null}
      </Panel>
    </View>
  );
}

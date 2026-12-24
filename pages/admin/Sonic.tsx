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
import { changes } from "./Engine";
import { bytes, count, plural } from "./format";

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

/** The analysis models, how many tracks run at once, and description search. */
function Analysis(p: { say: ReturnType<typeof outcome> }) {
  const state = live(admin.musicAnalysis, () => 15_000);
  const change = changes(p.say, () => state.refresh());
  const missing = () => state.data()?.models.filter((m) => !m.installed) ?? [];
  return (
    <>
      <Pending live={state} id="music-analysis" what="analysis settings" />
      <Freshness live={state} id="music-analysis" />
      <If when={state.data()}>
        {(s) => (
          <>
            <Part id="analysis-speed" title="Speed">
              <Choices
                id="tracks-at-once"
                label="Tracks at once"
                items={[1, 2, 3, 4, 6, 8].map((n) => ({ id: String(n), label: String(n) }))}
                value={String(s().tracks_at_once)}
                choose={(n) =>
                  void change.run("tracks", async () => {
                    await admin.setMusicAnalysis(Number(n));
                    return "Each worker analyzes up to " + plural(Number(n), "track") + " at once.";
                  })}
              />
              <Text style={[type.meta, { lineHeight: 19 }]}>
                More tracks at once finish a library sooner and use more processor and memory. The
                models themselves take turns, so doubling this does not halve the time.
              </Text>
            </Part>
            <Part
              id="analysis-models"
              title="Models"
              note={missing().length ? count(missing().length) + " MISSING" : "ALL INSTALLED"}
              extra={missing().length
                ? (
                  <Button
                    small
                    id="models-download"
                    icon="plus"
                    label="Download missing"
                    disabled={!!change.busy()}
                    press={() =>
                      void change.run("models", async () => {
                        const r = await admin.downloadModels();
                        return r.missing
                          ? "The download of " + plural(r.missing, "model") +
                            " is queued. Follow it in Activity."
                          : "Every model is installed.";
                      })}
                  />
                )
                : undefined}
            >
              <Table
                id="model-table"
                rows={s().models}
                keyOf={(m) => m.name}
                empty="This server uses no analysis models."
                columns={[
                  { label: "Model", flex: 1.3, text: (m) => m.name },
                  { label: "Used for", flex: 1.8, text: (m) => m.purpose },
                  {
                    label: "Size",
                    flex: 0.7,
                    figure: true,
                    text: (m) => (m.size_exact ? "" : "up to ") + bytes(m.size_bytes),
                  },
                  {
                    label: "State",
                    flex: 0.8,
                    cell: (m) => (
                      <Badge
                        label={m.installed ? "Installed" : "Missing"}
                        tone={m.installed ? "good" : "fair"}
                      />
                    ),
                  },
                ]}
              />
            </Part>
            {s().libraries.length
              ? (
                <Part id="description-search" title="Search by description">
                  <Text style={[type.meta, { lineHeight: 19 }]}>
                    Analyzed songs can be found by how they sound, such as “slow piano in the rain”.
                    Songs analyzed before this existed need another pass.
                  </Text>
                  <Each of={s().libraries} key={(l) => l.library_id}>
                    {(l) => (
                      <View style={{ gap: 6 }}>
                        <View style={row}>
                          <Text style={[type.label, { flex: 1 }]}>{l().name}</Text>
                          <Text style={[type.time, { fontSize: 13 }]}>
                            {count(l().with_text_embedding) + " of " + count(l().tracks)}
                          </Text>
                        </View>
                        <Meter
                          label={l().name + " songs that description search finds"}
                          fraction={l().tracks ? l().with_text_embedding / l().tracks : 0}
                        />
                      </View>
                    )}
                  </Each>
                </Part>
              )
              : null}
          </>
        )}
      </If>
    </>
  );
}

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
        <Analysis say={say} />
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

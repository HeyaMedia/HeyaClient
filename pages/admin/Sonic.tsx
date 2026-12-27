// Administration › Music analysis: sonic analysis coverage per music
// library, the worker's measured inference providers, and a run per library.
// The jobs themselves are in the "sonic" queue under Activity.
import { signal, Text, untracked, View } from "nsh";
import { capitals, number, plural, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { ink, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live, onNews, whileWork } from "../../api/live";
import type { Schema } from "../../api/client";
import type { SonicLibrary } from "../../api/types";
import {
  Badge,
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
import { Amount, amountOf, songsNote } from "./Amount";
import { BeatsPart } from "./Beats";
import { changes } from "./changes";
import { bytes, count } from "./format";

/** Queues missing analyses for one music library (POST /v1/admin/libraries/{id}/sonic). */
export function AnalyzeMusic(
  p: {
    library: { id: string; name: string };
    close: () => void;
    done: (text: string) => void;
  },
) {
  const status = live(admin.sonic, onNews);
  const tasks = live(admin.schedules, onNews);
  const known = () => status.data()?.find((l) => l.library_id === p.library.id);
  /** The task that looks for new songs, for all libraries that take part. */
  const task = () => tasks.data()?.find((one) => one.name === "sonic_analysis");
  const left = () => Math.max(0, (known()?.eligible ?? 0) - (known()?.analyzed ?? 0));
  const chosen = signal<boolean | undefined>(undefined);
  /** On the first run it is on, or new songs would stay out without a word. */
  const auto = () =>
    chosen() ??
      (known()?.scheduled ? task()?.enabled !== false : !(known()?.analyzed || known()?.queued));
  const retry = signal(false);
  const busy = signal(false);
  const error = signal("");
  async function go() {
    busy.set(true);
    error.set("");
    try {
      // Other libraries may still need the task, so it is never switched off here.
      if (untracked(auto) && untracked(task)?.enabled === false) {
        await admin.setSchedule("sonic_analysis", true);
      }
      const { queued } = await admin.startSonic(p.library.id, {
        retry: untracked(retry),
        // Without the present state only a choice made here may change it.
        ...(untracked(known) || untracked(chosen) !== undefined
          ? { scheduled: untracked(auto) }
          : {}),
      });
      p.done(
        queued
          ? t("Heya now listens to the songs of {name}. See how far it is in Activity.", {
            name: p.library.name,
          })
          : t("Heya knows every song of {name} already, or is about to.", { name: p.library.name }),
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(
        f.kind === "missing"
          ? t("Music analysis works on music libraries only (HTTP 404).")
          : f.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      label={t("Analyze {name}", { name: p.library.name })}
      title={t("Analyze {name}", { name: p.library.name })}
      eyebrow={t("Music analysis")}
      closeId="close-sonic"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 12 }}>
        <Text style={type.body}>
          {left()
            ? plural(
              [left(), count(left())],
              "Heya listens to {n} song, so that mixes, similar songs and search by description work. The songs stay on your server.",
              "Heya listens to {n} songs, so that mixes, similar songs and search by description work. This runs in the background and can take days. The songs stay on your server.",
            )
            : t(
              "Heya listens to songs, so that mixes, similar songs and search by description work. The songs stay on your server.",
            )}
        </Text>
        <Switch
          id="sonic-auto"
          name={t("Analyze new songs automatically")}
          description={t("Songs you add later show up in mixes too.")}
          on={auto()}
          change={(v) => chosen.set(v)}
        />
        {known()?.failed
          ? (
            <Switch
              id="sonic-retry"
              name={plural(
                [known()!.failed, count(known()!.failed)],
                "Try the {n} failed song again",
                "Try the {n} failed songs again",
              )}
              description={t("Songs without any sound will fail again.")}
              on={retry()}
              change={(v) => retry.set(v)}
            />
          )
          : null}
        {error() ? <Notice id="sonic-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="sonic-start"
            primary
            icon="play"
            label={busy() ? t("Starting…") : t("Start")}
            disabled={busy() || status.loading() || tasks.loading()}
            press={() => void go()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** The most memory in GB that the server takes. */
const mostMemory = 1024;

const providers = (l: SonicLibrary) =>
  Object.entries(l.latest_timings ?? {})
    .map(([name, item]) =>
      name + (item.error
        ? " (" + item.error.replace(/_/g, " ") + ")"
        : item.us != null
        ? (item.verified === false
          ? (" " + t("{us} ms, rejected", { us: count(item.us / 1000) }))
          : (" " + t("{n} ms", { n: count(item.us / 1000) })))
        : "")
    )
    .join(" · ");

/** The two limits: a new song begins only when both leave room. */
function Speed(p: { state: Schema["MusicAnalysis"]; change: ReturnType<typeof changes> }) {
  const typedSongs = signal<string | undefined>(undefined);
  const typedMemory = signal<string | undefined>(undefined);
  const songs = () => typedSongs() ?? String(p.state.tracks_at_once);
  const memory = () => typedMemory() ?? String(p.state.memory_gb);
  // A server up to 0.1.12 takes eight songs and has no limit for memory.
  const most = () => p.state.most_tracks_at_once ?? 8;
  const limited = () => p.state.memory_gb !== undefined;
  /** What differs from the server, or nothing while a number is wrong. */
  const edits = () => {
    const tracks_at_once = amountOf(songs(), most());
    const memory_gb = limited() ? amountOf(memory(), mostMemory) : undefined;
    if (!tracks_at_once || (limited() && !memory_gb)) return undefined;
    return {
      ...(tracks_at_once === p.state.tracks_at_once ? {} : { tracks_at_once }),
      ...(memory_gb === p.state.memory_gb ? {} : { memory_gb }),
    };
  };
  const ready = () => !!Object.keys(edits() ?? {}).length && !p.change.busy();
  const save = () => {
    const body = untracked(edits);
    if (!body || !untracked(ready)) return;
    void p.change.run("speed", async () => {
      await admin.setMusicAnalysis(body);
      return t("Saved. Songs that Heya listens to now finish first.");
    }).then(() => {
      typedSongs.set(undefined);
      typedMemory.set(undefined);
    });
  };
  return (
    <Part id="analysis-speed" title={t("Speed")}>
      <Amount
        id="tracks-at-once"
        label={t("Songs at once")}
        fewer={t("Fewer songs at once")}
        more={t("More songs at once")}
        value={songs()}
        most={most()}
        note={songsNote(p.state.default_tracks_at_once)}
        change={(text) => typedSongs.set(text)}
        submit={save}
      />
      {limited()
        ? (
          <Amount
            id="analysis-memory"
            label={t("Memory")}
            fewer={t("Less memory")}
            more={t("More memory")}
            value={memory()}
            most={mostMemory}
            unit="GB"
            note={t(
              "Default {n} GB. The next song waits while the others hold this much, but never one that somebody plays.",
              { n: p.state.default_memory_gb },
            )}
            change={(text) => typedMemory.set(text)}
            submit={save}
          />
        )
        : null}
      <View style={row}>
        <Button
          small
          primary
          id="speed-save"
          label={p.change.busy() === "speed" ? t("Saving…") : t("Save")}
          disabled={!ready()}
          press={save}
        />
      </View>
    </Part>
  );
}

/** The analysis models, how many tracks run at once, and description search. */
function Analysis(p: { say: ReturnType<typeof outcome> }) {
  const state = live(admin.musicAnalysis, whileWork(30_000));
  const change = changes(p.say, () => state.refresh());
  const missing = () => state.data()?.models.filter((m) => !m.installed) ?? [];
  return (
    <>
      <Pending live={state} id="music-analysis" what={t("analysis settings")} />
      <Freshness live={state} id="music-analysis" />
      <If when={state.data()}>
        {(s) => (
          <>
            <Speed state={s()} change={change} />
            <Part
              id="analysis-models"
              title={t("Models")}
              note={missing().length
                ? capitals(plural(missing().length, "{n} missing", "{n} missing"))
                : capitals(t("All installed"))}
              extra={missing().length
                ? (
                  <Button
                    small
                    id="models-download"
                    icon="plus"
                    label={t("Download missing")}
                    disabled={!!change.busy()}
                    press={() =>
                      void change.run("models", async () => {
                        const r = await admin.downloadModels();
                        return r.missing
                          ? plural(
                            r.missing,
                            "The download of {n} model starts soon. See how far it is in Activity.",
                            "The download of {n} models starts soon. See how far it is in Activity.",
                          )
                          : t("Every model is installed.");
                      })}
                  />
                )
                : undefined}
            >
              <Table
                id="model-table"
                rows={s().models}
                keyOf={(m) => m.name}
                empty={t("This server uses no analysis models.")}
                columns={[
                  { label: t("Model"), flex: 1.3, text: (m) => m.name },
                  { label: t("Used for"), flex: 1.8, text: (m) => fromServer(m.purpose) },
                  {
                    label: t("Size"),
                    flex: 0.7,
                    figure: true,
                    text: (m) => (m.size_exact ? "" : t("up to ")) + bytes(m.size_bytes),
                  },
                  {
                    label: t("State"),
                    flex: 0.8,
                    cell: (m) => (
                      <Badge
                        label={m.installed ? t("Installed") : t("Missing")}
                        tone={m.installed ? "good" : "fair"}
                      />
                    ),
                  },
                ]}
              />
            </Part>
            {s().beats ? <BeatsPart beats={s().beats!} /> : null}
            {s().libraries.length
              ? (
                <Part id="description-search" title={t("Search by description")}>
                  <Text style={[type.meta, { lineHeight: 19 }]}>
                    {t(
                      "Analyzed songs can be found by how they sound, such as “slow piano in the rain”. Songs analyzed before this existed need another pass.",
                    )}
                  </Text>
                  <Each of={s().libraries} key={(l) => l.library_id}>
                    {(l) => (
                      <View style={{ gap: 6 }}>
                        <View style={row}>
                          <Text style={[type.label, { flex: 1 }]}>{l().name}</Text>
                          <Text style={[type.time, { fontSize: 13 }]}>
                            {t("{withTextEmbedding} of {tracks}", {
                              withTextEmbedding: count(l().with_text_embedding),
                              tracks: count(l().tracks),
                            })}
                          </Text>
                        </View>
                        <Meter
                          label={t("{name} songs that description search finds", {
                            name: l().name,
                          })}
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
  const status = live(admin.sonic, whileWork(30_000));
  const analyzing = signal<SonicLibrary | null>(null);
  const totals = () => {
    const list = status.data() ?? [];
    const failed = list.reduce((n, l) => n + l.failed, 0);
    return [
      { label: t("Music libraries"), value: count(list.length) },
      { label: t("Analyzed songs"), value: count(list.reduce((n, l) => n + l.analyzed, 0)) },
      { label: t("Queued"), value: count(list.reduce((n, l) => n + l.queued, 0)) },
      { label: t("Failed"), value: count(failed), color: failed ? ink.poor : undefined },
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
          title={t("Music analysis")}
          note={status.data()
            ? capitals(plural(status.data()!.length, "{n} library", "{n} libraries"))
            : undefined}
          extra={
            <Button
              small
              id="sonic-refresh"
              icon="restart"
              label={t("Refresh")}
              press={() => void status.refresh()}
            />
          }
        >
          <Pending live={status} id="sonic" what={t("music analysis")} />
          <Freshness live={status} id="sonic" />
          {status.data()
            ? (
              <Table
                id="sonic-table"
                rows={status.data()!}
                keyOf={(l) => l.library_id}
                empty={t(
                  "Add a music library first.",
                )}
                actionsWidth={110}
                columns={[
                  {
                    label: t("Library"),
                    flex: 1.1,
                    cell: (l) => (
                      <View style={{ gap: 4 }}>
                        <Text style={[type.title, { fontSize: 14 }]}>{l.name}</Text>
                        <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                          <Badge
                            label={l.scheduled ? t("Scheduled") : t("Manual")}
                            tone={l.scheduled ? "good" : "quiet"}
                          />
                          {l.pending
                            ? (
                              <Badge
                                id={"sonic-pending-" + l.library_id}
                                label={t("Queuing")}
                                tone="accent"
                              />
                            )
                            : null}
                        </View>
                      </View>
                    ),
                  },
                  {
                    label: t("Analyzed"),
                    flex: 1.4,
                    cell: (l) => (
                      <View style={{ gap: 6, width: "100%" }}>
                        <Text style={[type.time, { fontSize: 13 }]}>
                          {plural(
                            l.eligible,
                            "{analyzed} of {n} songs",
                            "{analyzed} of {n} songs",
                            { analyzed: count(l.analyzed) },
                          )}
                        </Text>
                        <Meter
                          label={t("{name} analysis coverage", { name: l.name })}
                          fraction={l.eligible ? l.analyzed / l.eligible : 0}
                        />
                      </View>
                    ),
                  },
                  { label: t("Queued"), flex: 0.8, figure: true, text: (l) => count(l.queued) },
                  { label: t("Failed"), flex: 0.8, figure: true, text: (l) => count(l.failed) },
                  {
                    label: t("Per song"),
                    flex: 0.7,
                    figure: true,
                    text: (l) => (l.mean_ms != null ? number(l.mean_ms / 1000, 1) + " s" : "—"),
                  },
                  {
                    label: t("Provider"),
                    flex: 1.3,
                    text: (l) =>
                      (l.latest_provider ?? t("Not measured")) +
                      (providers(l) ? " · " + providers(l) : ""),
                  },
                ]}
                actions={(l) => (
                  <Button
                    small
                    id={"analyze-" + l.library_id}
                    icon="play"
                    label={t("Analyze")}
                    press={() => analyzing.set(l)}
                  />
                )}
              />
            )
            : null}
          <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
            {t("Pause the analysis, change when it runs or retry failed songs under Activity.")}
          </Text>
        </Part>
        <Analysis say={say} />
        {analyzing()
          ? (
            <AnalyzeMusic
              library={{ id: analyzing()!.library_id, name: analyzing()!.name }}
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

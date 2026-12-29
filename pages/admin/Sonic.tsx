// Administration › Music analysis: sonic analysis coverage per music
// library, the worker's measured inference providers, and a run per library.
// The jobs themselves are in the "sonic" queue under Activity.
import { effect, signal, Text, untracked, View } from "nsh";
import { capitals, number, plural, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Group, Row } from "../settings/controls";
import { openSection } from "../../store";
import { musicAttention } from "../settings/server";
import { counting, MusicProgress, stepName } from "./MusicProgress";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live, onNews, whileWork } from "../../api/live";
import type { Schema } from "../../api/client";
import type { SonicLibrary } from "../../api/types";
import {
  Badge,
  Card,
  confirmation,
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
import { bytes, count, span } from "./format";

/** Queues missing analyses for one music library (POST /v1/admin/libraries/{id}/sonic). */
export function AnalyzeMusic(
  p: {
    library: { id: string; name: string };
    close: () => void;
    done: (text: string) => void;
    retry?: boolean;
  },
) {
  const status = live(admin.sonic, onNews);
  const tasks = live(admin.schedules, onNews);
  const known = () => status.data()?.find((l) => l.library_id === p.library.id);
  /** The task that looks for new songs, for all libraries that take part. */
  const task = () => tasks.data()?.find((one) => one.name === "sonic_analysis");
  const left = () =>
    known()?.counting ? 0 : Math.max(0, (known()?.eligible ?? 0) - (known()?.analyzed ?? 0));
  const chosen = signal<boolean | undefined>(undefined);
  /** On the first run it is on, or new songs would stay out without a word. */
  const auto = () =>
    chosen() ??
      (known()?.scheduled ? task()?.enabled !== false : !(known()?.analyzed || known()?.queued));
  const retry = signal(!!p.retry);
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

export function SonicPanel(p: { area: string }) {
  const say = outcome();
  const status = live(admin.sonic, whileWork(30_000));
  const state = live(admin.musicAnalysis, whileWork(30_000));
  const change = changes(say, () => state.refresh());
  const analyzing = signal<SonicLibrary | null>(null);
  const incomplete = () => !state.data() && !state.error() || state.data()?.steps?.some(counting);
  const missing = () => state.data()?.models.filter((m) => !m.installed) ?? [];
  const failed = () => status.data()?.filter((l) => l.failed) ?? [];
  const needs = () => missing().length + failed().length;
  effect(() => {
    if (status.data() && state.data()) musicAttention(needs());
  });
  const download = () => (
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
  );
  const settings = p.area === "Music settings";
  const todo = p.area === "Music to do";
  const models = p.area === "Music models";
  const confirm = confirmation();
  const pause = (paused: boolean) => {
    if (!paused) {
      confirm.ask({
        title: t("Resume music analysis?"),
        text: t("This work uses a lot of processor and graphics power."),
        action: t("Resume"),
        run: async () => {
          await admin.pauseQueues(["sonic"], false);
          void state.refresh();
        },
      });
      return;
    }
    void change.run("pause", async () => {
      await admin.pauseQueues(["sonic"], paused);
      return t("Music analysis paused.");
    });
  };
  return (
    <Panel wide gap={20}>
      {say.view("sonic-outcome")}
      {confirm.view()}
      <Pending live={state} id="music-analysis" what={t("analysis settings")} />
      <Freshness live={state} id="music-analysis" />
      <Pending live={status} id="sonic" what={t("music analysis")} />
      <Freshness live={status} id="sonic" />
      <If when={state.data()}>
        {(s) =>
          settings
            ? (
              <View style={{ gap: 20 }}>
                <Group title={t("How it runs")}>
                  <Row
                    name={t("New songs")}
                    description={t(
                      "Choose Analyze in a library below to turn automatic analysis on or off.",
                    )}
                  >
                    <Button
                      small
                      label={t("Open Activity")}
                      press={() => openSection("Settings", "Activity")}
                    />
                  </Row>
                  <Row
                    name={t("Recognize songs by sound")}
                    description={t("AcoustID helps name songs without good tags.")}
                  >
                    <Button
                      small
                      label={t("Online services")}
                      press={() => openSection("Settings", "Music services")}
                    />
                  </Row>
                </Group>
                <Speed state={s()} change={change} />
              </View>
            )
            : models
            ? (
              <View style={{ gap: 20 }}>
                <Part
                  id="analysis-models"
                  title={t("Models")}
                  note={missing().length
                    ? plural(missing().length, "{n} missing", "{n} missing")
                    : s().models.length
                    ? t("All installed")
                    : undefined}
                  extra={missing().length ? download() : undefined}
                >
                  <View
                    testID="model-table"
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}
                  >
                    <Each of={s().models} key={(m) => m.name}>
                      {(m) => (
                        <Card calm title={m().name}>
                          <Text style={type.body}>{fromServer(m().purpose)}</Text>
                          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                            <Badge
                              label={m().installed ? t("Installed") : t("Missing")}
                              tone={m().installed ? "good" : "fair"}
                            />
                            <Text style={type.meta}>
                              {(m().size_exact ? "" : t("up to ")) + bytes(m().size_bytes)}
                            </Text>
                          </View>
                        </Card>
                      )}
                    </Each>
                    {!s().models.length
                      ? <Text style={type.meta}>{t("This server uses no analysis models.")}</Text>
                      : null}
                  </View>
                </Part>
                {s().steps?.length
                  ? (
                    <Part title={t("Versions")}>
                      <Table
                        id="step-versions"
                        rows={s().steps}
                        keyOf={(x) => x.name}
                        empty={t("No steps yet.")}
                        columns={[
                          { label: t("Step"), text: stepName, flex: 1.5 },
                          {
                            label: t("Runs on"),
                            text: (x) =>
                              x.place === "graphics"
                                ? t("Graphics chip")
                                : x.place === "network"
                                ? t("Online service")
                                : t("Processor"),
                          },
                          { label: t("New songs"), text: (x) => x.version },
                          { label: t("In use"), text: (x) => x.version_in_use },
                          {
                            label: t("Older version"),
                            text: (x) => counting(x) ? t("Still counting") : count(x.old),
                          },
                        ]}
                      />
                    </Part>
                  )
                  : null}
              </View>
            )
            : todo
            ? (
              <View style={{ gap: 18 }}>
                <Group title={t("Needs you")}>
                  {missing().length
                    ? (
                      <Row
                        name={t("Missing models")}
                        description={missing().map((m) => fromServer(m.purpose)).join(", ")}
                      >
                        {download()}
                      </Row>
                    )
                    : null}
                  <Each of={failed()} key={(l) => l.library_id}>
                    {(l) => (
                      <Row
                        name={l().name}
                        description={plural(l().failed, "{n} song failed.", "{n} songs failed.")}
                      >
                        <Button
                          small
                          label={t("Try again")}
                          press={() => analyzing.set(l())}
                        />
                      </Row>
                    )}
                  </Each>
                  {!needs() && status.data()
                    ? <Row name={t("Nothing needs your attention.")} />
                    : null}
                </Group>
                {s().steps?.some((x) => counting(x) || x.missing || x.waiting || x.old || x.failed)
                  ? (
                    <Group title={t("Runs by itself")}>
                      <Each
                        of={s().steps.filter((x) =>
                          counting(x) || x.missing || x.waiting || x.old || x.failed
                        )}
                        key={(x) => x.name}
                      >
                        {(x) => (
                          <Row
                            name={stepName(x())}
                            description={counting(x())
                              ? t("Still counting")
                              : x().per_hour && x().remaining_seconds
                              ? t("About {time} left", { time: span(x().remaining_seconds!) })
                              : undefined}
                          >
                            {!counting(x())
                              ? (
                                <Text style={type.time}>
                                  {plural(
                                    (x().missing ?? 0) + x().waiting + x().old + x().failed,
                                    "{n} song",
                                    "{n} songs",
                                  )}
                                </Text>
                              )
                              : null}
                          </Row>
                        )}
                      </Each>
                    </Group>
                  )
                  : null}
              </View>
            )
            : !s().libraries.length && !s().steps?.some(counting)
            ? (
              <Group>
                <Row name={t("Add a music library first.")}>
                  <Button
                    small
                    label={t("Libraries")}
                    press={() => openSection("Settings", "Libraries")}
                  />
                </Row>
              </Group>
            )
            : (
              <>
                <MusicProgress data={s()} pause={pause} busy={!!change.busy()} />
                {s().beats && !s().steps?.some((x) => x.name === "beats" && counting(x))
                  ? <BeatsPart beats={s().beats!} />
                  : null}
                {s().libraries.length && !s().steps?.some((x) => x.name === "clap" && counting(x))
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
      {settings || todo || (!models && state.data() && !state.data()!.steps?.length)
        ? (
          <Part
            id="sonic"
            title={t("Music libraries")}
            note={status.data()
              ? capitals(plural(status.data()!.length, "{n} library", "{n} libraries"))
              : undefined}
            extra={
              <Button
                small
                id="sonic-refresh"
                icon="restart"
                label={t("Refresh")}
                press={() => {
                  void status.refresh();
                  void state.refresh();
                }}
              />
            }
          >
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
                      cell: (l) =>
                        l.counting || incomplete()
                          ? <Text style={type.meta}>{t("Still counting")}</Text>
                          : (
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
        )
        : null}
      {analyzing()
        ? (
          <AnalyzeMusic
            retry={todo}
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
  );
}

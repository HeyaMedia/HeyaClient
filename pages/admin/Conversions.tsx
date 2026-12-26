// Administration › Conversions: which streams the server converts now, how many
// may run at once, and the disk space that converted video may take.
import { Text, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { ink, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { openSection } from "../../store";
import * as admin from "../../api/admin";
import { type Live, live } from "../../api/live";
import { changes, type Say, steps } from "./changes";
import {
  Choices,
  confirmation,
  Explain,
  Freshness,
  Meter,
  outcome,
  Panel,
  Part,
  Pending,
  Table,
} from "./parts";
import { bytes, count } from "./format";

type State = Awaited<ReturnType<typeof admin.conversions>>;

/** The streams that need a conversion. Everyone who plays is on the Dashboard. */
function Now(p: { sessions: Live<admin.Playback[]> }) {
  const converting = () => (p.sessions.data() ?? []).filter((s) => s.plan.action === "transcode");
  return (
    <Part
      id="converting-now"
      title={t("Converting now")}
      extra={
        <Button
          small
          quiet
          id="converting-dashboard"
          label={t("Open Dashboard")}
          press={() => openSection("Settings", "Dashboard")}
        />
      }
    >
      <Pending live={p.sessions} id="converting" what={t("the streams")} />
      <Freshness live={p.sessions} id="converting" />
      <If when={p.sessions.data()}>
        {() => (
          <Table
            id="converting-table"
            rows={converting()}
            keyOf={(s) => s.id}
            empty={t(
              "No stream needs a conversion right now. Files that a player can open are sent as they are.",
            )}
            columns={[
              { label: t("Title"), flex: 2, text: (s) => s.title ?? t("Unknown title") },
              { label: t("Who"), flex: 1, text: (s) => s.username },
              { label: t("Player"), flex: 1, text: (s) => s.client_name ?? t("Unknown player") },
            ]}
          />
        )}
      </If>
    </Part>
  );
}

function Limit(p: { say: Say; state: Live<State> }) {
  const { state } = p;
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="conversions" title={t("Limit")}>
      <Pending live={state} id="conversions" what={t("conversion settings")} />
      <Freshness live={state} id="conversions" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 8 }}>
            <Choices
              id="video-jobs"
              label={t("Conversions at once")}
              items={steps([1, 2, 3, 4, 6, 8, 12, 16], s().video_jobs).map((n) => ({
                id: String(n),
                label: String(n),
              }))}
              value={String(s().video_jobs)}
              choose={(n) =>
                void change.run("jobs", async () => {
                  await admin.setConversions({ video_jobs: Number(n) });
                  return plural(
                    Number(n),
                    "Up to {n} conversion can run at once.",
                    "Up to {n} conversions can run at once.",
                  );
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              {t(
                "Each stream that needs converting takes one. When all are in use, another stream waits. Lower this if the server slows down while people watch.",
              )}
            </Text>
          </View>
        )}
      </If>
    </Part>
  );
}

const gigabyte = 1_000_000_000;

function VideoCache(
  p: { say: Say; state: Live<Awaited<ReturnType<typeof admin.videoCache>>> },
) {
  const { state } = p;
  const change = changes(p.say, () => state.refresh());
  const confirm = confirmation();
  const used = () => state.data()!.size_bytes / Math.max(1, state.data()!.limit_bytes);
  const limits = () => {
    const { limit_bytes, limit_source } = state.data()!;
    const own = limit_source === "setting" ? limit_bytes : 0;
    return [
      {
        id: "",
        label: limit_source === "setting"
          ? t("Default")
          : t("Default · {limit}", { limit: bytes(limit_bytes) }),
      },
      ...steps([5, 10, 25, 50, 100, 250].map((n) => n * gigabyte), own).filter(Boolean)
        .map((n) => ({ id: String(n), label: bytes(n) })),
    ];
  };
  const kept = (n: number) =>
    n
      ? plural(
        n,
        "{n} file of recent streams stay until those streams end.",
        "{n} files of recent streams stay until those streams end.",
      )
      : "";
  return (
    <Part
      id="video-cache"
      title={t("Converted video")}
      note={state.data() ? bytes(state.data()!.size_bytes) : undefined}
      extra={
        <Button
          small
          id="video-cache-clear"
          label={t("Clear…")}
          disabled={!!change.busy() || !state.data()?.files}
          press={() =>
            confirm.ask({
              title: t("Clear converted video"),
              text: t(
                "Delete {size} of converted video and Trickplay pictures? Heya makes them again when someone plays the title. Your media files stay as they are.",
                { size: bytes(state.data()?.size_bytes) },
              ),
              action: t("Clear converted video"),
              run: () =>
                change.run("clear", async () => {
                  const r = await admin.clearVideoCache();
                  return sentences(
                    t("Freed {removed}.", { removed: bytes(r.removed_bytes) }),
                    kept(r.kept_files),
                  );
                }),
            })}
        />
      }
    >
      <Pending live={state} id="video-cache" what={t("the video cache")} />
      <Freshness live={state} id="video-cache" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 7 }}>
              <Meter label={t("Converted video, share of its limit")} fraction={used()} />
              <Text style={type.meta}>
                {plural(
                  s().files,
                  "{size} of {limit} in {n} file",
                  "{size} of {limit} in {n} files",
                  { size: bytes(s().size_bytes), limit: bytes(s().limit_bytes) },
                )}
              </Text>
            </View>
            <Choices
              id="video-cache-limit"
              label={t("Use at most")}
              items={limits()}
              value={s().limit_source === "setting" ? String(s().limit_bytes) : ""}
              choose={(id) =>
                void change.run("limit", async () => {
                  const r = await admin.limitVideoCache(id ? Number(id) : null);
                  return sentences(
                    t("Converted video now takes up to {limit}.", {
                      limit: bytes(r.cache.limit_bytes),
                    }),
                    r.removed.removed_files
                      ? t("Freed {removed}.", { removed: bytes(r.removed.removed_bytes) })
                      : "",
                    kept(r.removed.kept_files),
                  );
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              {t(
                "Kept so that seeking and replaying start at once. The oldest files go first when it is full.",
              )}
            </Text>
          </View>
        )}
      </If>
      {confirm.view()}
    </Part>
  );
}

export function ConversionsPanel() {
  const say = outcome();
  const state = live(admin.conversions, () => 10_000);
  const sessions = live(admin.playback, () => 5000);
  const cache = live(admin.videoCache, () => 15_000);
  const running = () => state.data()?.active_jobs ?? 0;
  const full = () => !!state.data() && running() >= state.data()!.video_jobs;
  return (
    <View style={{ gap: 26 }}>
      <View style={{ marginTop: -8 }}>
        <Ledger
          cells={[
            {
              label: t("Running now"),
              value: state.data()
                ? t("{running} of {videoJobs}", {
                  running: count(running()),
                  videoJobs: count(state.data()!.video_jobs),
                })
                : "—",
              color: full() ? ink.fair : undefined,
            },
            { label: t("Streams"), value: sessions.data() ? count(sessions.data()!.length) : "—" },
            {
              label: t("Converted video"),
              value: cache.data() ? bytes(cache.data()!.size_bytes) : "—",
            },
            {
              label: t("Space limit"),
              value: cache.data() ? bytes(cache.data()!.limit_bytes) : "—",
            },
          ]}
        />
      </View>
      <Panel wide>
        <Explain
          id="conversions-about"
          text={[
            t("Heya sends a file as it is when the player can open it. That costs the server almost nothing and keeps the full quality."),
            t("It converts a video while it plays when the player cannot open its format, when a lower quality is chosen or set as a limit, or when subtitles have to be drawn into the picture."),
          ]}
        />
        {say.view("conversions-outcome")}
        <Now sessions={sessions} />
        <Limit say={say} state={state} />
        <VideoCache say={say} state={cache} />
      </Panel>
    </View>
  );
}

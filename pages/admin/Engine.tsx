// Administration › Streaming: how many conversions run at once and on which
// hardware, the disk space for converted video, Trickplay and markers.
import { signal, Text, untracked, View } from "nsh";
import { row, type } from "../../theme";
import { openSection } from "../../store";
import { Button } from "../../components/Controls";
import * as admin from "../../api/admin";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import {
  Badge,
  Choices,
  confirmation,
  Freshness,
  Meter,
  outcome,
  Part,
  Pending,
  Switch,
  Table,
} from "./parts";
import { bytes, count, engine, named, plural } from "./format";

type Say = ReturnType<typeof outcome>;

/** One change at a time. The page reports how it ended and reads the state again. */
export function changes(say: Say, refresh: () => unknown) {
  const busy = signal("");
  return {
    busy,
    run: async (id: string, work: () => Promise<string>) => {
      if (untracked(busy)) return;
      busy.set(id);
      try {
        say.say(await work());
      } catch (e) {
        say.say(describe(e), "poor");
      } finally {
        busy.set("");
        void refresh();
      }
    },
  };
}

/** The usual steps, with the current value when it is none of them. */
export const steps = (usual: number[], value: number) =>
  usual.includes(value) ? usual : [...usual, value].sort((a, b) => a - b);

export function Conversions(p: { say: Say }) {
  const state = live(admin.conversions, () => 10_000);
  const change = changes(p.say, () => state.refresh());
  return (
    <Part
      id="conversions"
      title="Conversions"
      note={state.data() ? count(state.data()!.active_jobs) + " RUNNING" : undefined}
    >
      <Pending live={state} id="conversions" what="conversion settings" />
      <Freshness live={state} id="conversions" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 18 }}>
            <View style={{ gap: 8 }}>
              <Choices
                id="video-jobs"
                label="Conversions at once"
                items={steps([1, 2, 3, 4, 6, 8, 12, 16], s().video_jobs).map((n) => ({
                  id: String(n),
                  label: String(n),
                }))}
                value={String(s().video_jobs)}
                choose={(n) =>
                  void change.run("jobs", async () => {
                    await admin.setConversions({ video_jobs: Number(n) });
                    return "Up to " + plural(Number(n), "conversion") + " can run at once.";
                  })}
              />
              <Text style={[type.meta, { lineHeight: 19 }]}>
                Each stream that needs converting takes one. When all are in use, another stream
                waits. Lower this if the server slows down while people watch.
              </Text>
            </View>
            <View style={{ gap: 8 }}>
              <Choices
                id="video-engine"
                label="Run on"
                items={[
                  { id: "auto", label: "Automatic" },
                  ...s().engines.map((e) => ({
                    id: e.id,
                    label: engine(e.engine) + (e.name ? " · " + e.name : ""),
                  })),
                  { id: "software", label: "Processor only" },
                ]}
                value={s().engine}
                choose={(id) =>
                  void change.run("engine", async () => {
                    await admin.setConversions({ engine: id });
                    return id === "auto"
                      ? "Heya uses the path that asks the least of the processor."
                      : id === "software"
                      ? "New conversions use the processor only."
                      : "New conversions try this hardware first.";
                  })}
              />
              <Text style={[type.meta, { lineHeight: 19 }]}>
                Video that the chosen hardware cannot convert falls back to the processor. Streams
                that already play keep their path.
              </Text>
            </View>
          </View>
        )}
      </If>
    </Part>
  );
}

const gigabyte = 1_000_000_000;

export function VideoCache(p: { say: Say }) {
  const state = live(admin.videoCache, () => 15_000);
  const change = changes(p.say, () => state.refresh());
  const confirm = confirmation();
  const used = () => state.data()!.size_bytes / Math.max(1, state.data()!.limit_bytes);
  const limits = () => {
    const { limit_bytes, limit_source } = state.data()!;
    const own = limit_source === "setting" ? limit_bytes : 0;
    return [
      {
        id: "",
        label: limit_source === "setting" ? "Default" : "Default · " + bytes(limit_bytes),
      },
      ...steps([5, 10, 25, 50, 100, 250].map((n) => n * gigabyte), own).filter(Boolean)
        .map((n) => ({ id: String(n), label: bytes(n) })),
    ];
  };
  const kept = (n: number) =>
    n ? " " + plural(n, "file") + " of recent streams stay until those streams end." : "";
  return (
    <Part
      id="video-cache"
      title="Converted video"
      note={state.data() ? bytes(state.data()!.size_bytes) : undefined}
      extra={
        <Button
          small
          id="video-cache-clear"
          label="Clear…"
          disabled={!!change.busy() || !state.data()?.files}
          press={() =>
            confirm.ask({
              title: "Clear converted video",
              text: "Delete " + bytes(state.data()?.size_bytes) +
                " of converted video and Trickplay pictures? Heya makes them again when someone plays the title. Your media files stay as they are.",
              action: "Clear converted video",
              run: () =>
                change.run("clear", async () => {
                  const r = await admin.clearVideoCache();
                  return "Freed " + bytes(r.removed_bytes) + "." + kept(r.kept_files);
                }),
            })}
        />
      }
    >
      <Pending live={state} id="video-cache" what="the video cache" />
      <Freshness live={state} id="video-cache" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 14 }}>
            <View style={{ gap: 7 }}>
              <Meter label="Converted video, share of its limit" fraction={used()} />
              <Text style={type.meta}>
                {bytes(s().size_bytes) + " of " + bytes(s().limit_bytes) + " in " +
                  plural(s().files, "file")}
              </Text>
            </View>
            <Choices
              id="video-cache-limit"
              label="Use at most"
              items={limits()}
              value={s().limit_source === "setting" ? String(s().limit_bytes) : ""}
              choose={(id) =>
                void change.run("limit", async () => {
                  const r = await admin.limitVideoCache(id ? Number(id) : null);
                  return "Converted video now takes up to " + bytes(r.cache.limit_bytes) + "." +
                    (r.removed.removed_files
                      ? " Freed " + bytes(r.removed.removed_bytes) + "."
                      : "") +
                    kept(r.removed.kept_files);
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              Kept so that seeking and replaying start at once. The oldest files go first when it is
              full.
            </Text>
          </View>
        )}
      </If>
      {confirm.view()}
    </Part>
  );
}

type LibraryPreviews = Awaited<ReturnType<typeof admin.previews>>["libraries"][number] & {
  // Servers before 0.1.8 name only how many are ready.
  beside?: number;
  made?: number;
  missing?: number;
};
/** The videos without pictures that Heya can still make. */
const missingOf = (l: LibraryPreviews) =>
  l.missing ?? Math.max(0, l.eligible - l.ready - l.failed - l.uncounted);
const facts = (l: LibraryPreviews) =>
  l.beside == null
    ? [count(l.ready) + " of " + count(l.eligible) + " ready"]
    : [count(l.beside) + " beside your files", count(l.made ?? 0) + " made by Heya"];

export function Previews(p: { say: Say }) {
  const state = live(admin.previews, () => 60_000);
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="previews" title="Trickplay">
      <Pending live={state} id="previews" what="Trickplay" />
      <Freshness live={state} id="previews" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 14 }}>
            <Choices
              id="preview-generation"
              label="Make missing pictures"
              items={[
                { id: "on_demand", label: "When someone plays a title" },
                { id: "all", label: "Ahead of time" },
              ]}
              value={s().generation}
              choose={(id) =>
                void change.run("generation", async () => {
                  await admin.setPreviews(id === "all" ? "all" : "on_demand");
                  return id === "all"
                    ? "Heya makes the missing pictures in the background."
                    : "Heya makes the missing pictures of a title when someone plays it.";
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              The small pictures you see while you drag along the timeline. Heya uses the ones that
              lie beside your files. Making the rest ahead of time reads every video that has none,
              which can take hours.
            </Text>
            <Table
              id="preview-table"
              rows={s().libraries}
              keyOf={(l) => l.library_id}
              empty="No movie or TV library is registered."
              actionsWidth={190}
              columns={[
                { label: "Library", flex: 1.2, text: (l) => l.name },
                { label: "Kind", flex: 0.7, text: (l) => named(l.kind) },
                {
                  label: "Pictures",
                  flex: 2.6,
                  cell: (l) => (
                    <View style={{ gap: 6, width: "100%" }}>
                      <Text style={[type.time, { fontSize: 13 }]}>
                        {[...facts(l), count(missingOf(l)) + " missing"].join(" · ")}
                      </Text>
                      <Meter
                        label={l.name + " Trickplay"}
                        fraction={l.eligible ? l.ready / l.eligible : 0}
                      />
                      {l.dropped || l.failed || l.uncounted
                        ? (
                          <Text style={type.meta}>
                            {[
                              l.dropped ? count(l.dropped) + " removed to save space" : "",
                              l.failed
                                ? count(l.failed) + " not possible, the file has a fault"
                                : "",
                              l.uncounted ? count(l.uncounted) + " still being counted" : "",
                            ].filter(Boolean).join(" · ")}
                          </Text>
                        )
                        : null}
                    </View>
                  ),
                },
              ]}
              actions={(l) =>
                missingOf(l)
                  ? (
                    <Button
                      small
                      id={"previews-" + l.library_id}
                      icon="play"
                      label={change.busy() === l.library_id ? "Queuing…" : "Make the missing ones"}
                      disabled={!!change.busy()}
                      press={() =>
                        void change.run(l.library_id, async () => {
                          const r = await admin.queuePreviews(l.library_id);
                          return r.queued
                            ? "Queued " + plural(r.queued, "video") + " of " + l.name + "."
                            : "The missing ones of " + l.name + " are queued already.";
                        })}
                    />
                  )
                  : (
                    <Badge
                      label={!l.eligible ? "No video" : l.failed ? "All that work" : "Complete"}
                      tone={l.eligible ? "good" : "quiet"}
                    />
                  )}
            />
          </View>
        )}
      </If>
    </Part>
  );
}

export function SkipMarkers(p: { say: Say }) {
  const state = live(admin.markers, () => 60_000);
  const change = changes(p.say, () => state.refresh());
  return (
    <Part id="skip-markers" title="Skip buttons">
      <Pending live={state} id="skip-markers" what="skip buttons" />
      <Freshness live={state} id="skip-markers" />
      <If when={state.data()}>
        {(s) => (
          <View style={{ gap: 8 }}>
            <Switch
              id="online-markers"
              name="Look up intros and credits online"
              description="Asks TheIntroDB, SkipMeDB and AniSkip when somebody plays a title, and when a library finds intros. They see the titles and this server's address, but no account."
              on={s().online_markers}
              change={(on) =>
                void change.run("markers", async () => {
                  await admin.setMarkers(on);
                  return on
                    ? "Heya looks up the times online first."
                    : "Heya asks no other service. Times it already found stay in use.";
                })}
            />
            <Text style={[type.meta, { lineHeight: 19 }]}>
              Heya always uses the chapters in your files. A library can also find intros by
              comparing its episodes on this server. Turn that on in the library's settings.
            </Text>
            <View style={row}>
              <Button
                small
                quiet
                id="markers-libraries"
                label="Open libraries"
                press={() => openSection("Settings", "Libraries")}
              />
            </View>
          </View>
        )}
      </If>
    </Part>
  );
}

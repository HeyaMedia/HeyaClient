// Settings › Import and export › Plex: the connection, and playlists brought from there.
import { cleanup, computed, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, sentences, t } from "../../i18n";
import {
  disconnectPlex,
  importLists,
  newTarget,
  type PlexCard,
  plexCard,
  plexCode,
  plexLists,
  plexOpen,
  plexReason,
  previewLists,
  previewRows,
  readRun,
  type RemoteList,
  type Run,
  type RunList,
  stopRun,
  type Target,
} from "../../api/imports";
import { failure } from "../../api/client";
import { type Live, live } from "../../api/live";
import { rights } from "../../api/rights";
import { Button, Progress, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { Sheet } from "../../components/Sheet";
import { notify } from "../../components/Toast";
import { openSection } from "../../store";
import { playlistSection, songPlaylists } from "../../api/playlists";
import { ink, rounding, row, slab, type } from "../../theme";
import { count, when } from "../admin/format";
import { Choices, confirmation, Notice, Pending, TickBox } from "../admin/parts";
import { PlexServers } from "../admin/PlexServers";
import { Group, Row } from "./controls";
import { ImportRows } from "./ImportRows";
import { PlexPlays } from "./PlexPlays";
import { PlexSignIn } from "./PlexSignIn";

const songs = (n: number) => plural(n, "{n} song", "{n} songs");
const states: Record<RunList["state"], string> = {
  waiting: later("Waits"),
  reading: later("Reading", "the import reads what is in Plex"),
  matching: later("Looking for the songs"),
  done: later("Done"),
  stopped: later("Stopped"),
  failed: later("Failed"),
};
export function progress(l: RunList) {
  if (l.state === "failed") return plexCode(l.error) || t("This playlist could not be read.");
  if (l.state === "reading" || l.state === "matching") {
    return said(states[l.state]) +
      (l.of ? ("  ·  " + t("{read} of {of}", { read: count(l.read), of: count(l.of) })) : "");
  }
  if (l.state !== "done") return said(states[l.state]);
  return [
    plural(l.found, "{n} found", "{n} found"),
    l.unsure ? plural(l.unsure, "{n} unsure", "{n} unsure") : "",
    l.missing ? plural(l.missing, "{n} missing", "{n} missing") : "",
    l.left_out ? plural(l.left_out, "{n} left out", "{n} left out") : "",
  ].filter(Boolean).join("  ·  ");
}

const staysText = later("They stay linked to Plex. Heya looks for changes every hour.");
export const readyLists = (run?: Run | null) => run?.lists.filter((l) => l.state === "done") ?? [];
const sumOf = (run: Run | null | undefined, of: "found" | "unsure" | "missing") =>
  readyLists(run).reduce((n, l) => n + l[of], 0);
/** What an import made: "21 playlists with 1,594 songs are here. 40 songs were not found." */
export function madeText(run?: Run | null) {
  const lists = readyLists(run).length;
  const left = sumOf(run, "unsure") + sumOf(run, "missing");
  return sentences(
    plural(
      lists,
      "{n} playlist with {songs} is here.",
      "{n} playlists with {songs} are here.",
      { songs: songs(sumOf(run, "found")) },
    ),
    left ? plural(left, "{n} song was not found.", "{n} songs were not found.") : "",
  );
}
/** "45 playlists looked at: 3,210 found, 12 unsure, 40 missing." */
export function readyText(run?: Run | null) {
  const lists = readyLists(run);
  return plural(
    lists.length,
    "{n} playlist looked at: {value}.",
    "{n} playlists looked at: {value}.",
    {
      value: [
        plural(sumOf(run, "found"), "{n} found", "{n} found"),
        sumOf(run, "unsure") ? plural(sumOf(run, "unsure"), "{n} unsure", "{n} unsure") : "",
        sumOf(run, "missing") ? plural(sumOf(run, "missing"), "{n} missing", "{n} missing") : "",
      ].filter(Boolean).join(", "),
    },
  );
}

/** Choose playlists, look at what was found, then import them. */
function ImportPlaylists(p: { run: Run | null; close: () => void }) {
  const run = signal<Run | null>(untracked(() => p.run));
  const lists = live(plexLists);
  const picked = signal<ReadonlySet<string>>(new Set());
  const open = signal("");
  /** The playlists here that take the songs, by their ID there. Otherwise a new one is made. */
  const into = signal<Record<string, string>>({});
  // A target keeps its ID, so that a second press after a lost answer makes no second playlist.
  const made = new Map<string, Target>();
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  const running = computed(() => run()?.state === "running");
  const preview = computed(() => !!run()?.preview);
  const choosing = computed(() => !run());
  const ready = computed(() => readyLists(run()));

  function follow(now: Run) {
    run.set(now);
    clearTimeout(timer);
    if (now.state === "running") timer = setTimeout(() => void look(now.id), 1000);
    else if (!now.preview) void playlistSection.load();
  }
  async function look(id: string) {
    try {
      const now = await readRun(id);
      if (!alive || untracked(run)?.id !== id) return;
      error.set("");
      follow(now);
    } catch (e) {
      if (!alive || untracked(run)?.id !== id) return;
      if (failure(e).status === 404) {
        run.set(null);
        void lists.refresh();
        return error.set(t("The server no longer has this import. Finished playlists stay."));
      }
      error.set(plexReason(e));
      timer = setTimeout(() => void look(id), 3000);
    }
  }
  if (untracked(running)) void look(untracked(run)!.id);
  async function begin(work: () => Promise<Run>) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const now = await work();
      if (!alive) return;
      open.set("");
      follow(now);
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      busy.set(false);
    }
  }
  const examine = () =>
    begin(() => {
      made.clear();
      into.set({});
      return previewLists([...untracked(picked)]);
    });
  const bring = () =>
    begin(() =>
      importLists(
        untracked(run)!.id,
        untracked(ready).map((l) => {
          const here = untracked(into)[l.remote_id];
          if (here) return { remote_id: l.remote_id, target: { list_id: here } };
          const target = made.get(l.remote_id) ?? newTarget(l.name);
          made.set(l.remote_id, target);
          return { remote_id: l.remote_id, target };
        }),
      )
    );
  const again = () => {
    clearTimeout(timer);
    run.set(null);
    open.set("");
    error.set("");
    picked.set(new Set());
    void lists.refresh();
  };
  const usable = (l: RemoteList) => !l.reason && !l.link;
  const pick = (id: string) =>
    picked.update((all) => {
      const next = new Set(all);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const about = (l: RemoteList) =>
    [
      l.count
        ? t("About {value}", {
          value: l.kind === "video" ? plural(l.count, "{n} title", "{n} titles") : songs(l.count),
        })
        : "",
      l.smart ? t("Smart playlist, brought as it is now") : "",
      l.link ? t("Here as {list}", { list: l.link.list_name }) : "",
      l.reason ? plexCode(l.reason) : "",
    ].filter(Boolean).join("  ·  ");
  /** A playlist here with the same name can take the songs. */
  const twin = (l: RunList) =>
    songPlaylists().find((mine) => mine.name.toLowerCase() === l.name.trim().toLowerCase());

  const all = computed(() => (lists.data() ?? []).filter(usable).map((l) => l.remote_id));
  const full = computed(() => all().every((id) => picked().has(id)));
  /** What was found in all playlists together. */
  const total = () => {
    const done = ready();
    if (done.length < 2) return "";
    const sum = (of: "found" | "unsure" | "missing" | "left_out") =>
      done.reduce((n, l) => n + l[of], 0);
    return t("Together: {progress}", {
      progress: progress({
        ...done[0]!,
        found: sum("found"),
        unsure: sum("unsure"),
        missing: sum("missing"),
        left_out: sum("left_out"),
      }),
    });
  };
  const counted = () => readyText(run());
  const importButton = (id: string) => (
    <Button
      id={id}
      primary
      label={busy()
        ? t("Starting…")
        : plural(ready().length, "Import {n} playlist", "Import {n} playlists")}
      disabled={busy()}
      press={() => void bring()}
    />
  );
  /** Leaving a finished preview is easily taken for a finished import. */
  const leave = () => {
    if (untracked(waits)) {
      notify(t("Nothing is imported yet. The Plex card still offers the import."));
    }
    p.close();
  };
  const chooser = () => (
    <View style={{ gap: 12 }}>
      <Pending live={lists} id="plex-lists" what={t("your Plex playlists")} />
      {lists.data()?.length === 0
        ? <Text style={type.body}>{t("This Plex account has no playlists.")}</Text>
        : null}
      {all().length > 1
        ? (
          <View style={{ alignItems: "flex-start" }}>
            <Button
              small
              id="plex-all"
              label={full()
                ? t("Choose none")
                : t("Choose all {all}", { all: count(all().length) })}
              press={() => picked.set(new Set(untracked(full) ? [] : untracked(all)))}
            />
          </View>
        )
        : null}
      <View>
        <Each of={lists.data() ?? []} key={(l) => l.remote_id}>
          {(l) => (
            <Tap
              id={"plex-list-" + l().remote_id}
              label={l().name}
              about={about(l())}
              selected={picked().has(l().remote_id)}
              disabled={!usable(l())}
              press={() => pick(untracked(l).remote_id)}
              hover={{ backgroundColor: ink.raised }}
              style={[row, {
                gap: 14,
                minHeight: 52,
                paddingHorizontal: 10,
                paddingVertical: 6,
                ...rounding.button,
              }]}
            >
              {usable(l())
                ? <TickBox on={picked().has(l().remote_id)} />
                : <View style={{ width: 18 }} />}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  style={[type.label, {
                    numberOfLines: 1,
                    color: usable(l()) ? ink.text : ink.muted,
                  }]}
                >
                  {l().name}
                </Text>
                <Text style={[type.meta, { numberOfLines: 2 }]}>{about(l())}</Text>
              </View>
            </Tap>
          )}
        </Each>
      </View>
    </View>
  );
  const result = (l: () => RunList) => {
    // Booleans, so that a fresh answer keeps the songs, the filter and the choices on screen.
    const looked = computed(() => preview() && l().state === "done");
    const shown = computed(() => looked() && open() === l().remote_id);
    const same = computed(() => looked() && !!twin(l()));
    return (
      <View
        testID={"plex-run-" + l().remote_id}
        style={{ gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: ink.rule }}
      >
        <View style={[row, { gap: 12, flexWrap: "wrap", minHeight: 40 }]}>
          <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
            <Text style={[type.label, { numberOfLines: 1 }]}>{l().name}</Text>
            <Text style={[type.meta, l().state === "failed" ? { color: ink.poor } : null]}>
              {progress(l())}
            </Text>
          </View>
          {looked()
            ? (
              <Button
                small
                quiet
                id={"plex-songs-" + l().remote_id}
                label={open() === l().remote_id ? t("Hide songs") : t("Show songs")}
                about={l().name}
                press={() => open.set(untracked(open) === l().remote_id ? "" : l().remote_id)}
              />
            )
            : null}
        </View>
        {l().state === "reading" && l().of ? <Progress fraction={l().read / l().of!} /> : null}
        {same()
          ? (
            <Choices
              id={"plex-into-" + l().remote_id}
              name={t("Where the songs of {name} go", { name: l().name })}
              items={[
                { id: "", label: t("New playlist") },
                { id: twin(l())!.id, label: t("Your playlist {name}", { name: twin(l())!.name }) },
              ]}
              value={into()[l().remote_id] ?? ""}
              choose={(id) => into.update((all) => ({ ...all, [untracked(l).remote_id]: id }))}
            />
          )
          : null}
        {shown()
          ? (
            <ImportRows
              source={previewRows(untracked(run)!.id, l().remote_id)}
              counts={l()}
              changed={() => void look(untracked(run)!.id)}
            />
          )
          : null}
      </View>
    );
  };
  /** A finished preview: everything is found, and nothing is made. */
  const waits = computed(() => preview() && !running() && !!ready().length);
  const heading = () =>
    choosing()
      ? t(
        "Choose the playlists to import. The preview shows what Heya finds before anything is made.",
      )
      : running()
      ? preview() ? t("Heya reads the playlists and looks for their songs.") : t("Importing…")
      : preview()
      ? ready().length
        ? t(
          "This is a preview. Press Import to make the playlists here. Missing songs join them once their files are in your libraries.",
        )
        : t("None of these playlists can be imported.")
      : run()?.state === "stopped"
      ? t("Stopped. Finished playlists stay.")
      : !ready().length
      ? t("No playlist was imported.")
      : ready().length < run()!.lists.length
      ? sentences(
        madeText(run()),
        t("The other playlists say why they are not."),
        said(staysText),
      )
      : sentences(madeText(run()), said(staysText));
  return (
    <Modal
      tall
      width={760}
      label={t("Import playlists from Plex")}
      title={t("Import playlists")}
      eyebrow={capitals(t("Plex"))}
      closeId="close-plex-import"
      close={leave}
    >
      <Sheet
        actions={
          <>
            {running()
              ? (
                <Button
                  id="plex-stop"
                  label={t("Stop")}
                  disabled={busy()}
                  press={() => void begin(() => stopRun(untracked(run)!.id))}
                />
              )
              : null}
            {!choosing() && !running() && preview()
              ? <Button id="plex-again" quiet label={t("Choose other playlists")} press={again} />
              : null}
            {choosing()
              ? (
                <Button
                  id="plex-preview"
                  primary
                  label={busy()
                    ? t("Starting…")
                    : picked().size
                    ? plural(picked().size, "Preview {n} playlist", "Preview {n} playlists")
                    : t("Choose a playlist")}
                  disabled={busy() || !picked().size}
                  press={() => void examine()}
                />
              )
              : null}
            {waits() ? importButton("plex-import") : null}
            {!choosing() && !preview() && !running() && ready().length
              ? (
                <Button
                  id="plex-show"
                  primary
                  label={t("Show playlists")}
                  press={() => {
                    p.close();
                    openSection("Music", "Playlists");
                  }}
                />
              )
              : null}
          </>
        }
      >
        {waits()
          ? (
            <View
              style={[row, {
                gap: 16,
                flexWrap: "wrap",
                padding: 18,
                ...rounding.card,
                backgroundColor: ink.surface,
                ...slab(),
              }]}
            >
              <View style={{ flex: 1, minWidth: 260, gap: 4 }}>
                <Text role="header" testID="plex-waits" style={type.section}>
                  {t("Nothing is imported yet")}
                </Text>
                <Text style={type.body}>{counted()}</Text>
              </View>
              {importButton("plex-import-now")}
            </View>
          )
          : null}
        <Text style={type.body}>{heading()}</Text>
        {error() ? <Notice id="plex-import-error" tone="poor" text={error()} /> : null}
        {choosing() ? chooser() : (
          <View>
            {total() ? <Text testID="plex-total" style={type.meta}>{total()}</Text> : null}
            <Each of={run()?.lists ?? []} key={(l) => l.remote_id}>{(l) => result(l)}</Each>
          </View>
        )}
      </Sheet>
    </Modal>
  );
}

export function PlexPanel() {
  return (
    <Group title="Plex">
      {plexOpen() ? <PlexRows /> : (
        <Row
          id="plex"
          name={t("Import playlists")}
          description={t(
            "Bringing playlists from Plex is built, but not yet tried with a real Plex server. It opens after that.",
          )}
        />
      )}
    </Group>
  );
}

function PlexRows() {
  // `live` may ask for the interval before it returns.
  let kept: Live<PlexCard | undefined> | undefined;
  const state = kept = live(
    () => plexCard(),
    () => {
      const now = kept?.data();
      const plays = now?.play_preview?.state;
      return now?.run?.state === "running" ||
          ["waiting", "reading", "importing"].includes(plays ?? "")
        ? 3000
        : 0;
    },
  );
  const ask = confirmation();
  const dialog = signal<"" | "connect" | "import">("");
  const card = () => state.data();
  const connection = () => card()?.connection ?? null;
  const connected = computed(() => !!connection());
  // These need the listener; an absent server comes back by itself.
  const refused = computed(() =>
    ["token_refused", "remote_user_changed"].includes(connection()?.error ?? "")
  );
  const busy = computed(() => card()?.run?.state === "running");
  /** The newest run is a finished preview that nobody imported. */
  const waits = computed(() => {
    const run = card()?.run;
    return !!run?.preview && run.state === "done" && !!readyLists(run).length;
  });
  const done = computed(() => {
    const run = card()?.run;
    return !!run && !run.preview && run.state === "done" && !!readyLists(run).length;
  });
  const kind = computed(() => !busy() ? "" : card()?.run?.preview ? "look" : "import");
  const loaded = computed(() => !!state.at());
  const advanced = signal(false);
  const close = () => {
    dialog.set("");
    void state.refresh();
  };
  const about = () => {
    const now = connection();
    if (!now) {
      return t("Sign in with Plex and choose your server, to bring your playlists here.");
    }
    return [
      plexCode(now.error) ||
      (now.remote_name
        ? t("Connected to {server} as {remote}", {
          server: now.server_name,
          remote: now.remote_name,
        })
        : t("Connected to {server}", { server: now.server_name })),
      now.checked_at ? t("Checked {checkedAt}", { checkedAt: when(now.checked_at) }) : "",
    ].filter(Boolean).join("  ·  ");
  };
  const disconnect = () =>
    ask.ask({
      title: t("Disconnect Plex"),
      text: t(
        "Forget the connection to Plex? Imported playlists stay here, but no longer take changes from Plex.",
      ),
      action: t("Disconnect"),
      run: async () => {
        await disconnectPlex();
        await state.refresh();
        notify(t("Plex is disconnected."), { tone: "good" });
      },
    });
  return (
    <View>
      {!loaded()
        ? (
          <View style={{ padding: 18 }}>
            <Pending live={state} id="plex-card" what="Plex" />
          </View>
        )
        : (
          <Row id="plex" name={t("Connection")} description={about()}>
            {connected()
              ? (
                <View style={[row, { gap: 8 }]}>
                  {refused()
                    ? (
                      <Button
                        small
                        id="plex-reconnect"
                        label={t("Sign in again")}
                        press={() => dialog.set("connect")}
                      />
                    )
                    : null}
                  <Button small id="plex-disconnect" label={t("Disconnect")} press={disconnect} />
                </View>
              )
              : (
                <Button
                  small
                  id="plex-connect"
                  label={t("Sign in with Plex")}
                  press={() => dialog.set("connect")}
                />
              )}
          </Row>
        )}
      {connected() && !refused()
        ? (
          <Row
            id="plex-playlists"
            name={t("Import playlists")}
            description={kind() === "look"
              ? t("Heya looks at your playlists. Nothing is imported yet.")
              : kind()
              ? t("An import is running.")
              : waits()
              ? t("Nothing is imported yet. {run}", { run: readyText(card()?.run) })
              : done()
              ? sentences(madeText(card()?.run), said(staysText))
              : t("Copy your Plex playlists to Heya. Nothing in Plex changes.")}
          >
            <Button
              small
              id="plex-import-open"
              primary={waits()}
              label={kind() === "look"
                ? t("Show progress")
                : kind()
                ? t("Show import")
                : waits()
                ? plural(
                  readyLists(card()?.run).length,
                  "Import {n} playlist",
                  "Import {n} playlists",
                )
                : t("Import…")}
              press={() => dialog.set("import")}
            />
          </Row>
        )
        : null}
      {loaded()
        ? (
          <PlexPlays
            connected={connected() && !refused()}
            now={card()?.play_preview}
            last={card()?.plays}
            changed={() => void state.refresh()}
          />
        )
        : null}
      {rights()?.admin
        ? (
          <Row
            id="plex-advanced"
            name={t("Advanced")}
            description={t(
              "For administrators: servers that Plex does not list, and which folders there are the same as here.",
            )}
          >
            <Button
              small
              id="plex-advanced-open"
              label={advanced() ? t("Hide") : t("Show")}
              about={t("Advanced")}
              press={() => advanced.update((on) => !on)}
            />
          </Row>
        )
        : null}
      {advanced() ? <PlexServers changed={() => void state.refresh()} /> : null}
      {dialog() === "connect"
        ? (
          <PlexSignIn
            close={close}
            done={() => notify(t("Plex is connected."), { tone: "good" })}
          />
        )
        : null}
      {dialog() === "import"
        ? (
          <ImportPlaylists
            run={untracked(() => busy() || waits() ? card()?.run ?? null : null)}
            close={close}
          />
        )
        : null}
      {ask.view()}
    </View>
  );
}

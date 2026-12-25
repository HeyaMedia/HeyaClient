// Settings › Import and export › Plex: the connection, and playlists brought from there.
import { cleanup, computed, openUrl, signal, Text, untracked, View } from "nsh";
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
  plexSignIn,
  previewLists,
  previewRows,
  readRun,
  type RemoteList,
  type Run,
  type RunList,
  type SignIn,
  signInToPlex,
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
import { ink, radius, row, type } from "../../theme";
import { count, plural, when } from "../admin/format";
import { Choices, confirmation, Notice, Pending, TickBox } from "../admin/parts";
import { PlexServers } from "../admin/PlexServers";
import { Group, Row } from "./controls";
import { ImportRows } from "./ImportRows";

/** Shows the code, opens Plex in the browser, and waits until the listener allowed it there. */
function ConnectPlex(p: { servers: PlexCard["servers"]; close: () => void; done: () => void }) {
  const servers = untracked(() => p.servers);
  const chosen = signal(servers[0]!.id);
  const asked = signal<SignIn | null>(null);
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  const waiting = computed(() => asked()?.state === "waiting");
  async function look(id: string) {
    try {
      const now = await plexSignIn(id);
      if (!alive || untracked(asked)?.id !== id) return;
      asked.set(now);
      error.set("");
      if (now.state === "done") {
        p.done();
        return p.close();
      }
      if (now.state !== "waiting") {
        return error.set(
          now.state === "expired"
            ? "The code is no longer valid. Get a new one."
            : plexCode(now.error) || "The sign-in did not work. Get a new code.",
        );
      }
    } catch (e) {
      if (!alive || untracked(asked)?.id !== id) return;
      error.set(plexReason(e));
      // The server forgets a sign-in when it restarts.
      if (failure(e).status === 404) return asked.set(null);
    }
    timer = setTimeout(() => void look(id), 2000);
  }
  async function start() {
    if (untracked(busy)) return;
    clearTimeout(timer);
    busy.set(true);
    error.set("");
    try {
      const now = await signInToPlex(untracked(chosen));
      if (!alive) return;
      asked.set(now);
      timer = setTimeout(() => void look(now.id), 2000);
      await openUrl(now.url);
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal label="Connect Plex" title="Connect Plex" closeId="close-plex-connect" close={p.close}>
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {waiting()
            ? "Sign in on the Plex page that opened in your browser. This window goes on by itself."
            : "Plex opens in your browser and asks you to sign in. Heya never sees your Plex password."}
        </Text>
        {servers.length > 1 && !waiting()
          ? (
            <Choices
              id="plex-server"
              label="Server"
              items={servers.map((s) => ({ id: s.id, label: s.name }))}
              value={chosen()}
              choose={(id) => chosen.set(id)}
            />
          )
          : null}
        {waiting()
          ? (
            <View style={{ gap: 6 }}>
              <Text style={type.meta}>If Plex asks for a code, enter this one:</Text>
              <Text
                testID="plex-code"
                style={[type.mono, { fontSize: 28, letterSpacing: 6, color: ink.text }]}
              >
                {asked()?.code ?? ""}
              </Text>
            </View>
          )
          : null}
        {error() ? <Notice id="plex-connect-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          {waiting()
            ? (
              <Button
                id="plex-open"
                label="Open the page again"
                press={() => void openUrl(untracked(asked)!.url)}
              />
            )
            : (
              <Button
                id="plex-continue"
                primary
                label={busy() ? "One moment…" : asked() ? "Get a new code" : "Open Plex"}
                disabled={busy()}
                press={() => void start()}
              />
            )}
        </View>
      </View>
    </Modal>
  );
}

const songs = (n: number) => plural(n, "song");
const states: Record<RunList["state"], string> = {
  waiting: "Waits",
  reading: "Reading",
  matching: "Looking for the songs",
  done: "Done",
  stopped: "Stopped",
  failed: "Failed",
};
function progress(l: RunList) {
  if (l.state === "failed") return plexCode(l.error) || "This playlist could not be read.";
  if (l.state === "reading" || l.state === "matching") {
    return states[l.state] + (l.of ? "  ·  " + count(l.read) + " of " + count(l.of) : "");
  }
  if (l.state !== "done") return states[l.state];
  return [
    count(l.found) + " found",
    l.unsure ? count(l.unsure) + " unsure" : "",
    l.missing ? count(l.missing) + " missing" : "",
    l.left_out ? count(l.left_out) + " left out" : "",
  ].filter(Boolean).join("  ·  ");
}

const staysText = "They stay linked to Plex. Heya looks for changes every hour.";
const readyLists = (run?: Run | null) => run?.lists.filter((l) => l.state === "done") ?? [];
const sumOf = (run: Run | null | undefined, of: "found" | "unsure" | "missing") =>
  readyLists(run).reduce((n, l) => n + l[of], 0);
/** What an import made: "21 playlists with 1,594 songs are here. 40 songs were not found." */
function madeText(run?: Run | null) {
  const lists = readyLists(run).length;
  const left = sumOf(run, "unsure") + sumOf(run, "missing");
  return plural(lists, "playlist") + " with " + plural(sumOf(run, "found"), "song") +
    (lists === 1 ? " is here." : " are here.") +
    (left ? " " + plural(left, "song") + (left === 1 ? " was" : " were") + " not found." : "");
}
/** "45 playlists looked at: 3,210 found, 12 unsure, 40 missing." */
function readyText(run?: Run | null) {
  const lists = readyLists(run);
  return plural(lists.length, "playlist") + " looked at: " + [
    count(sumOf(run, "found")) + " found",
    sumOf(run, "unsure") ? count(sumOf(run, "unsure")) + " unsure" : "",
    sumOf(run, "missing") ? count(sumOf(run, "missing")) + " missing" : "",
  ].filter(Boolean).join(", ") + ".";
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
        // Runs live in the server's memory.
        run.set(null);
        void lists.refresh();
        return error.set("The server restarted and lost this import. Finished playlists stay.");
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
      l.count ? "About " + (l.kind === "video" ? plural(l.count, "title") : songs(l.count)) : "",
      l.smart ? "Smart playlist, brought as it is now" : "",
      l.link ? "Here as " + l.link.list_name : "",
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
    return "Together: " + progress({
      ...done[0]!,
      found: sum("found"),
      unsure: sum("unsure"),
      missing: sum("missing"),
      left_out: sum("left_out"),
    });
  };
  const counted = () => readyText(run());
  const importButton = (id: string) => (
    <Button
      id={id}
      primary
      label={busy() ? "Starting…" : "Import " + plural(ready().length, "playlist")}
      disabled={busy()}
      press={() => void bring()}
    />
  );
  /** Leaving a finished preview is easily taken for a finished import. */
  const leave = () => {
    if (untracked(waits)) notify("Nothing is imported yet. The Plex card still offers the import.");
    p.close();
  };
  const chooser = () => (
    <View style={{ gap: 12 }}>
      <Pending live={lists} id="plex-lists" what="your Plex playlists" />
      {lists.data()?.length === 0
        ? <Text style={type.body}>This Plex account has no playlists.</Text>
        : null}
      {all().length > 1
        ? (
          <View style={{ alignItems: "flex-start" }}>
            <Button
              small
              id="plex-all"
              label={full() ? "Choose none" : "Choose all " + count(all().length)}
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
                borderRadius: radius.button,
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
                label={open() === l().remote_id ? "Hide songs" : "Show songs"}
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
              name={"Where the songs of " + l().name + " go"}
              items={[
                { id: "", label: "New playlist" },
                { id: twin(l())!.id, label: "Your playlist " + twin(l())!.name },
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
      ? "Choose the playlists to bring. You see what Heya finds before anything is made."
      : running()
      ? preview() ? "Heya reads the playlists and looks for their songs." : "Importing…"
      : preview()
      ? ready().length
        ? "This was only a look. Press Import to make the playlists here. Missing songs join them once their files are in your libraries."
        : "None of these playlists can be imported."
      : run()?.state === "stopped"
      ? "Stopped. Finished playlists stay."
      : !ready().length
      ? "No playlist was imported."
      : ready().length < run()!.lists.length
      ? madeText(run()) + " The other playlists say why they are not. " + staysText
      : madeText(run()) + " " + staysText;
  return (
    <Modal
      tall
      width={760}
      label="Import playlists from Plex"
      title="Import playlists"
      eyebrow="PLEX"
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
                  label="Stop"
                  disabled={busy()}
                  press={() => void begin(() => stopRun(untracked(run)!.id))}
                />
              )
              : null}
            {!choosing() && !running() && preview()
              ? <Button id="plex-again" quiet label="Choose other playlists" press={again} />
              : null}
            {choosing()
              ? (
                <Button
                  id="plex-preview"
                  primary
                  label={busy()
                    ? "Starting…"
                    : picked().size
                    ? "Look at " + plural(picked().size, "playlist")
                    : "Choose a playlist"}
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
                  label="Show playlists"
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
                borderRadius: radius.card,
                backgroundColor: ink.surface,
              }]}
            >
              <View style={{ flex: 1, minWidth: 260, gap: 4 }}>
                <Text role="header" testID="plex-waits" style={type.section}>
                  Nothing is imported yet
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
          name="Playlists"
          description="Bringing playlists from Plex is built, but not yet tried with a real Plex server. It opens after that."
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
    () => kept?.data()?.run?.state === "running" ? 3000 : 0,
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
  const ready = computed(() => !!card()?.servers.length);
  const loaded = computed(() => !!state.at());
  const advanced = signal(false);
  const close = () => {
    dialog.set("");
    void state.refresh();
  };
  const about = () => {
    const now = connection();
    if (!now) {
      return ready()
        ? "Brings your playlists from Plex here."
        : rights()?.admin
        ? "Add your Plex server first, under Advanced."
        : "An administrator adds the Plex server first.";
    }
    return [
      plexCode(now.error) || "Connected as " + now.remote_name,
      now.checked_at ? "Checked " + when(now.checked_at) : "",
    ].filter(Boolean).join("  ·  ");
  };
  const disconnect = () =>
    ask.ask({
      title: "Disconnect Plex",
      text: "Forget the connection to Plex? Imported playlists stay here, but no longer take " +
        "changes from Plex.",
      action: "Disconnect",
      run: async () => {
        await disconnectPlex();
        await state.refresh();
        notify("Plex is disconnected.", { tone: "good" });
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
          <Row id="plex" name="Connection" description={about()}>
            {connected()
              ? (
                <View style={[row, { gap: 8 }]}>
                  {refused()
                    ? (
                      <Button
                        small
                        id="plex-reconnect"
                        label="Connect again"
                        disabled={!ready()}
                        press={() => dialog.set("connect")}
                      />
                    )
                    : null}
                  <Button small id="plex-disconnect" label="Disconnect" press={disconnect} />
                </View>
              )
              : ready()
              ? (
                <Button
                  small
                  id="plex-connect"
                  label="Connect"
                  press={() => dialog.set("connect")}
                />
              )
              : null}
          </Row>
        )}
      {connected() && !refused()
        ? (
          <Row
            id="plex-playlists"
            name="Playlists"
            description={kind() === "look"
              ? "Heya looks at your playlists. Nothing is imported yet."
              : kind()
              ? "An import is running."
              : waits()
              ? "Nothing is imported yet. " + readyText(card()?.run)
              : done()
              ? madeText(card()?.run) + " " + staysText
              : "Choose which playlists to bring here. Nothing is written to Plex."}
          >
            <Button
              small
              id="plex-import-open"
              primary={waits()}
              label={kind() === "look"
                ? "Show progress"
                : kind()
                ? "Show import"
                : waits()
                ? "Import " + plural(readyLists(card()?.run).length, "playlist")
                : "Choose playlists"}
              press={() => dialog.set("import")}
            />
          </Row>
        )
        : null}
      {rights()?.admin
        ? (
          <Row
            id="plex-advanced"
            name="Advanced"
            description="For administrators: the addresses of Plex servers, and which folders there are the same as here."
          >
            <Button
              small
              id="plex-advanced-open"
              label={advanced() ? "Hide" : "Show"}
              about="Advanced"
              press={() => advanced.update((on) => !on)}
            />
          </Row>
        )
        : null}
      {advanced() ? <PlexServers changed={() => void state.refresh()} /> : null}
      {dialog() === "connect"
        ? (
          <ConnectPlex
            servers={untracked(card)!.servers}
            close={close}
            done={() => notify("Plex is connected.", { tone: "good" })}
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

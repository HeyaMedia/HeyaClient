// Settings › Import and export › Plex: what was watched and listened to there.
import { cleanup, computed, signal, Text, untracked, View } from "nsh";
import { failure } from "../../api/client";
import {
  importPlays,
  type LastPlayImport,
  lookAtPlays,
  type PlayImport,
  type PlayKind,
  type PlayNumbers,
  playRows,
  playsCode,
  playsReason,
  readPlays,
  stopPlays,
  undoPlays,
} from "../../api/plexPlays";
import { Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { Sheet } from "../../components/Sheet";
import { notify } from "../../components/Toast";
import * as catalog from "../../api/catalog";
import { ink, radius, row, type } from "../../theme";
import { count, plural, when } from "../admin/format";
import { confirmation, Notice, TickBox } from "../admin/parts";
import { Row } from "./controls";
import { ImportRows } from "./ImportRows";

const names: Record<PlayKind, string> = { movie: "Movies", episode: "Episodes", track: "Songs" };
const working = (now?: PlayImport | null) =>
  !!now && ["waiting", "reading", "importing"].includes(now.state);
type Of = Exclude<keyof PlayNumbers, "kind">;
const sum = (kinds: PlayNumbers[], of: Of) => kinds.reduce((n, k) => n + k[of], 0);
const facts = (parts: (string | false | 0)[]) => parts.filter(Boolean).join("  ·  ");

/** What comes over, in one line. */
const brings = (kinds: PlayNumbers[]) => {
  const n = (of: Of) => sum(kinds, of);
  return facts([
    n("watched") && plural(n("watched"), "title") + " marked as played",
    n("resume") && plural(n("resume"), "place") + " to resume from",
    n("plays_dated") && plural(n("plays_dated"), "play") + " with a date",
    n("plays_only_counted") && plural(n("plays_only_counted"), "play") + " only counted",
  ]);
};
/** What stays as it is, in one line. */
const stays = (k: PlayNumbers) =>
  facts([
    k.newer_here && count(k.newer_here) + " newer in Heya and kept",
    k.already_here && count(k.already_here) + " here already",
  ]);
const open = (k: PlayNumbers) =>
  facts([
    k.unsure && count(k.unsure) + " unsure",
    k.missing && count(k.missing) + " not in your libraries",
    k.left_out && count(k.left_out) + " left out",
  ]);

function PlaysDialog(p: { now: PlayImport | null; close: () => void }) {
  const now = signal<PlayImport | null>(untracked(() => p.now));
  const without = signal<ReadonlySet<PlayKind>>(new Set());
  const titles = signal(false);
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });
  const state = computed(() => now()?.state);
  const ready = computed(() => state() === "ready");
  const reading = computed(() => state() === "waiting" || state() === "reading");
  const counted = computed(() => state() === "reading" && !!now()?.done);
  const kinds = computed(() => now()?.kinds ?? []);
  const chosen = computed(() => kinds().filter((k) => !without().has(k.kind)));
  const wanted = computed(() => brings(chosen()));

  function follow(next: PlayImport) {
    now.set(next);
    clearTimeout(timer);
    if (working(next)) timer = setTimeout(() => void look(next.id), 1000);
    else if (next.state === "done") void catalog.refresh();
  }
  async function look(id: string) {
    try {
      const next = await readPlays(id);
      if (!alive || untracked(now)?.id !== id) return;
      error.set("");
      follow(next);
    } catch (e) {
      if (!alive || untracked(now)?.id !== id) return;
      if (failure(e).status === 404) {
        // The server forgets this work when it restarts.
        const importing = untracked(state) === "importing";
        now.set(null);
        return error.set(
          importing
            ? "The server restarted while it imported. Start a new preview: nothing arrives twice."
            : playsCode("preview_gone"),
        );
      }
      error.set(playsReason(e));
      timer = setTimeout(() => void look(id), 3000);
    }
  }
  if (untracked(() => working(now()))) void look(untracked(now)!.id);
  async function begin(work: () => Promise<PlayImport>) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const next = await work();
      if (!alive) return;
      titles.set(false);
      follow(next);
    } catch (e) {
      if (!alive) return;
      if (failure(e).code === "preview_gone") now.set(null);
      error.set(playsReason(e));
    } finally {
      busy.set(false);
    }
  }
  const toggle = (kind: PlayKind) =>
    without.update((all) => {
      const next = new Set(all);
      if (!next.delete(kind)) next.add(kind);
      return next;
    });
  const heading = () => {
    switch (state()) {
      case undefined:
        return "What you watched, where you stopped, and your history, for movies, series and music. The preview shows the numbers before anything is imported.";
      case "waiting":
      case "reading":
        return "Heya reads Plex. Nothing is imported yet.";
      case "ready":
        return kinds().length
          ? "This is a preview. Choose what to import, then press Import. Start it while nothing is playing: it can take some seconds, and saving your place in a movie waits that long."
          : "Plex knows nothing that you watched or listened to.";
      case "importing":
        return "Importing… You can close this window. The import goes on.";
      case "done":
        return brings(kinds())
          ? "Imported: " + brings(kinds()) + "."
          : "Everything was here already. Nothing changed.";
      default:
        return playsCode(now()?.error_code);
    }
  };
  const leave = () => {
    if (untracked(ready) && untracked(wanted)) {
      notify("Nothing is imported yet. The Plex card still offers the import.");
    }
    p.close();
  };
  const line = (text: string, muted = false) =>
    text ? <Text style={muted ? type.meta : type.body}>{text}</Text> : null;
  const kind = (k: () => PlayNumbers) => {
    const on = () => !without().has(k().kind);
    const body = () => (
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={type.label}>{names[k().kind]}</Text>
        {line(brings([k()]) || "Nothing new")}
        {line(stays(k()), true)}
        {line(open(k()), true)}
      </View>
    );
    const box = [row, {
      gap: 14,
      alignItems: "flex-start",
      padding: 14,
      borderRadius: radius.card,
      backgroundColor: ink.surface,
    }] as const;
    const choice = computed(ready);
    return (
      <View testID={"plex-plays-" + k().kind}>
        {choice()
          ? (
            <Tap
              id={"plex-plays-take-" + k().kind}
              label={"Import " + names[k().kind].toLowerCase()}
              about={brings([k()]) || "Nothing new"}
              selected={on()}
              press={() => toggle(untracked(k).kind)}
              hover={{ backgroundColor: ink.raised }}
              style={box}
            >
              <TickBox on={on()} />
              {body()}
            </Tap>
          )
          : <View style={box}>{body()}</View>}
      </View>
    );
  };
  const counts = () => ({
    found: sum(kinds(), "found"),
    unsure: sum(kinds(), "unsure"),
    missing: sum(kinds(), "missing"),
    left_out: sum(kinds(), "left_out"),
  });
  const rules =
    "Nothing in Plex changes. Nothing here becomes less watched, and a newer mark or place in Heya stays. " +
    "Imported plays are not sent on to Last.fm or ListenBrainz.";
  return (
    <Modal
      tall
      width={760}
      label="Import watch state from Plex"
      title="Import watch state"
      eyebrow="PLEX"
      closeId="close-plex-plays"
      close={leave}
    >
      <Sheet
        actions={
          <>
            {reading()
              ? (
                <Button
                  id="plex-plays-stop"
                  label="Stop"
                  disabled={busy()}
                  press={() => void begin(() => stopPlays(untracked(now)!.id))}
                />
              )
              : null}
            {!state() || state() === "failed"
              ? (
                <Button
                  id="plex-plays-look"
                  primary
                  label={busy() ? "Starting…" : state() ? "Preview again" : "Preview"}
                  disabled={busy()}
                  press={() => void begin(lookAtPlays)}
                />
              )
              : null}
            {ready() && kinds().length
              ? (
                <Button
                  id="plex-plays-import"
                  primary
                  label={busy()
                    ? "Starting…"
                    : !chosen().length
                    ? "Choose what to import"
                    : wanted()
                    ? "Import"
                    : "Nothing to import"}
                  disabled={busy() || !wanted()}
                  press={() =>
                    void begin(() =>
                      importPlays(untracked(now)!.id, untracked(chosen).map((k) => k.kind))
                    )}
                />
              )
              : null}
            {state() === "done"
              ? <Button id="plex-plays-done" primary label="Done" press={leave} />
              : null}
          </>
        }
      >
        <Text testID="plex-plays-says" style={type.body}>{heading()}</Text>
        {error() ? <Notice id="plex-plays-error" tone="poor" text={error()} /> : null}
        {counted()
          // The server counts each library when its turn comes, so the total still grows.
          ? <Text style={type.meta}>{plural(now()!.done, "title") + " read"}</Text>
          : null}
        <View style={{ gap: 10 }}>
          <Each of={ready() || state() === "done" ? kinds() : []} key={(k) => k.kind}>
            {(k) => kind(k)}
          </Each>
        </View>
        {ready() && kinds().length && !now()!.history
          ? (
            <Text testID="plex-plays-undated" style={type.meta}>
              Plex gave no dates for your plays. The marks, places and numbers come over, but no
              entries for your history.
            </Text>
          )
          : null}
        {ready() || !state() ? <Text style={type.meta}>{rules}</Text> : null}
        {ready() && kinds().length
          ? (
            <View style={{ gap: 12, alignItems: "stretch" }}>
              <View style={{ alignItems: "flex-start" }}>
                <Button
                  small
                  quiet
                  id="plex-plays-titles"
                  label={titles() ? "Hide titles" : "Show titles"}
                  press={() => titles.update((on) => !on)}
                />
              </View>
              {titles()
                ? (
                  <ImportRows
                    name="Titles to show"
                    counts={counts()}
                    source={playRows(untracked(now)!.id, (next) => now.set(next))}
                    changed={() => {}}
                  />
                )
                : null}
            </View>
          )
          : null}
      </Sheet>
    </Modal>
  );
}

/** The row of the Plex card, with its window. */
export function PlexPlays(p: {
  connected: boolean;
  now?: PlayImport | null;
  last?: LastPlayImport | null;
  changed: () => void;
}) {
  const shown = signal(false);
  const ask = confirmation();
  const busy = computed(() => working(p.now));
  const waits = computed(() => p.now?.state === "ready" && !!brings(p.now.kinds));
  const undo = computed(() => !!p.last?.undo && !busy());
  const about = () => {
    if (busy()) {
      return p.now!.state === "importing"
        ? "An import is running."
        : "Heya reads Plex. Nothing is imported yet.";
    }
    if (waits()) return "Nothing is imported yet. Ready: " + brings(p.now!.kinds) + ".";
    if (p.last?.undone_at) return "The import was undone " + when(p.last.undone_at) + ".";
    if (p.last) {
      return "Imported " + when(p.last.at) + ": " +
        (brings(p.last.kinds) || "everything was here already") + ".";
    }
    return "What you watched, where you stopped, and your history, for movies, series and music. Nothing in Plex changes.";
  };
  const takeBack = () =>
    ask.ask({
      title: "Undo the import",
      text: "Undo everything that came from Plex this way, also from earlier imports? " +
        "Titles that you played or changed here since keep their state.",
      action: "Undo import",
      run: async () => {
        const done = await undoPlays();
        p.changed();
        void catalog.refresh();
        notify(
          "Undone: " + plural(done.plays, "play") + " and " + plural(done.marks, "title") +
            "." + (done.changed_since
              ? " " + plural(done.changed_since, "title") + " changed here since and stayed."
              : ""),
          { tone: "good" },
        );
      },
    });
  return (
    <View>
      {p.connected || undo()
        ? (
          <Row id="plex-plays" name="Import watch state" description={about()}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              {undo()
                ? (
                  <Button
                    small
                    quiet
                    id="plex-plays-undo"
                    label="Undo import"
                    about="The import of what you played in Plex"
                    press={takeBack}
                  />
                )
                : null}
              {p.connected
                ? (
                  <Button
                    small
                    id="plex-plays-open"
                    primary={waits()}
                    label={busy() ? "Show progress" : waits() ? "Continue import" : "Import…"}
                    press={() => shown.set(true)}
                  />
                )
                : null}
            </View>
          </Row>
        )
        : null}
      {shown()
        ? (
          <PlaysDialog
            now={untracked(() => busy() || p.now?.state === "ready" ? p.now ?? null : null)}
            close={() => {
              shown.set(false);
              p.changed();
            }}
          />
        )
        : null}
      {ask.view()}
    </View>
  );
}

// Playlists from a file: Spotify's account data, a Google Takeout, CSV or M3U.
import { cleanup, computed, Picker, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, sentences, t } from "../../i18n";
import {
  endLink,
  filePreviewRows,
  fileReason,
  importFileLists,
  linkRows,
  newTarget,
  previewFile,
  readFileRun,
  readLink,
  refusedFile,
  type Run,
  type RunList,
  stopFileRun,
  type Target,
} from "../../api/imports";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { type Playlist, playlistSection, songPlaylists } from "../../api/playlists";
import { Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { Sheet } from "../../components/Sheet";
import { notify } from "../../components/Toast";
import { openPlaylist, openSection } from "../../store";
import { ink, row, type } from "../../theme";
import { Choices, Notice, Pending, TickBox } from "../admin/parts";
import { ImportRows } from "./ImportRows";
import { madeText, progress, readyLists, readyText } from "./Plex";

const MAX_FILE = 64 * 1024 * 1024;
interface Picked {
  name: string;
  /** Missing when the file is too large. */
  file: Blob | null;
}
/** How a person picks the file. A test sets another way. */
export const pickImportFile = signal<() => Promise<Picked | undefined>>(async () =>
  (await Picker.pickFiles({
    maxSize: MAX_FILE,
    filters: [{ name: t("Playlists"), extensions: ["zip", "json", "csv", "m3u8", "m3u"] }],
  }))[0]
);

const sources = [
  {
    name: "Spotify",
    about: later(
      "On Spotify's website, open your account, then Privacy, and ask for your account data. Spotify sends a ZIP within a few days. Choose it here as it is.",
    ),
  },
  {
    name: "YouTube Music",
    about: later(
      "On takeout.google.com, choose YouTube and YouTube Music only, with playlists, music library songs and history. Set history to JSON. Google gives playlists without titles, so Heya takes them from the library and the history.",
    ),
  },
  {
    name: "M3U, CSV",
    about: later(
      "From another player or an export tool. A CSV needs a heading, and columns for title and artist.",
    ),
  },
];

/** Choose a file, look at what was found, then make the playlists. */
export function ImportFile(p: { close: () => void }) {
  const run = signal<Run | null>(null);
  const skipped = signal<ReadonlySet<string>>(new Set());
  const open = signal("");
  /** The playlists here that take the songs, by the ID in the preview. Otherwise a new one is made. */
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
  const wanted = computed(() => ready().filter((l) => !skipped().has(l.remote_id)));
  /** A finished preview: everything is found, and nothing is made. */
  const waits = computed(() => preview() && !running() && !!ready().length);

  function follow(now: Run) {
    run.set(now);
    clearTimeout(timer);
    if (now.state === "running") timer = setTimeout(() => void look(now.id), 700);
    else if (!now.preview) void playlistSection.load();
  }
  async function look(id: string) {
    try {
      const now = await readFileRun(id);
      if (!alive || untracked(run)?.id !== id) return;
      error.set("");
      follow(now);
    } catch (e) {
      if (!alive || untracked(run)?.id !== id) return;
      if (failure(e).status === 404) {
        run.set(null);
        return error.set(t("The server no longer has this import. Finished playlists stay."));
      }
      error.set(fileReason(e));
      timer = setTimeout(() => void look(id), 3000);
    }
  }
  async function begin(work: () => Promise<Run | undefined>, reason = fileReason) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const now = await work();
      if (!alive || !now) return;
      open.set("");
      follow(now);
    } catch (e) {
      error.set(reason(e));
    } finally {
      busy.set(false);
    }
  }
  const choose = () =>
    begin(async () => {
      const picked = await untracked(pickImportFile)();
      if (!picked) return;
      if (!picked.file) {
        error.set(t("That file is larger than 64 MB."));
        return;
      }
      made.clear();
      into.set({});
      skipped.set(new Set());
      return await previewFile(picked.name, picked.file);
    }, refusedFile);
  const bring = () =>
    begin(() =>
      importFileLists(
        untracked(run)!.id,
        untracked(wanted).map((l) => {
          const here = untracked(into)[l.remote_id];
          if (here) return { remote_id: l.remote_id, target: { list_id: here } };
          const target = made.get(l.remote_id) ?? newTarget(l.name);
          made.set(l.remote_id, target);
          return { remote_id: l.remote_id, target };
        }),
      )
    );
  const skip = (id: string) =>
    skipped.update((all) => {
      const next = new Set(all);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  /** A playlist here with the same name can take the songs. */
  const twin = (l: RunList) =>
    songPlaylists().find((mine) => mine.name.toLowerCase() === l.name.trim().toLowerCase());
  const about = (l: RunList) =>
    [
      progress(l),
      l.unnamed ? plural(l.unnamed, "{n} without a title", "{n} without a title") : "",
    ].filter(Boolean).join("  ·  ");
  const show = () => {
    const lists = untracked(ready);
    p.close();
    if (lists.length === 1 && lists[0]!.list_id) openPlaylist("playlist-" + lists[0]!.list_id);
    else openSection("Music", "Playlists");
  };

  const titled = (l: () => RunList) => (
    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
      <Text style={[type.label, { numberOfLines: 1 }]}>{l().name}</Text>
      <Text style={[type.meta, l().state === "failed" ? { color: ink.poor } : null]}>
        {about(l())}
      </Text>
    </View>
  );
  const result = (l: () => RunList) => {
    // Booleans, so that a fresh answer keeps the songs, the filter and the choices on screen.
    const looked = computed(() => preview() && l().state === "done");
    const taken = computed(() => looked() && !skipped().has(l().remote_id));
    const shown = computed(() => taken() && open() === l().remote_id);
    const same = computed(() => taken() && !!twin(l()));
    return (
      <View
        testID={"file-run-" + l().remote_id}
        style={{ gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderColor: ink.rule }}
      >
        <View style={[row, { gap: 12, flexWrap: "wrap", minHeight: 44 }]}>
          {looked()
            ? (
              <Tap
                id={"file-list-" + l().remote_id}
                label={l().name}
                about={about(l())}
                selected={taken()}
                press={() => skip(untracked(l).remote_id)}
                style={[row, { flex: 1, minWidth: 220, gap: 14, minHeight: 44 }]}
              >
                <TickBox on={taken()} />
                {titled(l)}
              </Tap>
            )
            : titled(l)}
          {taken()
            ? (
              <Button
                small
                quiet
                id={"file-songs-" + l().remote_id}
                label={open() === l().remote_id ? t("Hide songs") : t("Show songs")}
                about={l().name}
                press={() => open.set(untracked(open) === l().remote_id ? "" : l().remote_id)}
              />
            )
            : null}
        </View>
        {same()
          ? (
            <Choices
              id={"file-into-" + l().remote_id}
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
              source={filePreviewRows(untracked(run)!.id, l().remote_id)}
              counts={l()}
              changed={() => void look(untracked(run)!.id)}
            />
          )
          : null}
      </View>
    );
  };
  const heading = () =>
    choosing()
      ? t("Heya reads the playlists in the file and shows what it finds before anything is made.")
      : running()
      ? preview() ? t("Heya looks for the songs in your libraries.") : t("Importing…")
      : preview()
      ? ready().length
        ? sentences(
          readyText(run()),
          t(
            "Press Import to make the playlists. Missing songs join them once their files are in your libraries.",
          ),
        )
        : t("None of these playlists can be imported.")
      : run()?.state === "stopped"
      ? t("Stopped. Finished playlists stay.")
      : !ready().length
      ? t("No playlist was imported.")
      : madeText(run());
  const actions = () => (
    <>
      {running()
        ? (
          <Button
            id="file-stop"
            label={t("Stop")}
            disabled={busy()}
            press={() => void begin(() => stopFileRun(untracked(run)!.id))}
          />
        )
        : null}
      {!choosing() && !running() && (preview() || !ready().length)
        ? (
          <Button
            id="file-again"
            quiet
            label={t("Choose another file")}
            disabled={busy()}
            press={() => void choose()}
          />
        )
        : null}
      {choosing()
        ? (
          <Button
            id="file-choose"
            primary
            label={busy() ? t("Reading the file…") : t("Choose a file")}
            disabled={busy()}
            press={() => void choose()}
          />
        )
        : null}
      {waits()
        ? (
          <Button
            id="file-import"
            primary
            label={busy()
              ? t("Starting…")
              : wanted().length
              ? plural(wanted().length, "Import {n} playlist", "Import {n} playlists")
              : t("Choose a playlist")}
            disabled={busy() || !wanted().length}
            press={() => void bring()}
          />
        )
        : null}
      {!choosing() && !preview() && !running() && ready().length
        ? (
          <Button
            id="file-show"
            primary
            label={ready().length === 1 ? t("Show playlist") : t("Show playlists")}
            press={show}
          />
        )
        : null}
    </>
  );
  return (
    <Modal
      tall
      width={760}
      label={t("Import playlists from a file")}
      title={t("Import playlists")}
      eyebrow={capitals(t("From a file"))}
      closeId="close-file-import"
      close={() => {
        if (untracked(waits)) notify(t("Nothing was imported."));
        p.close();
      }}
    >
      <Sheet actions={actions()}>
        <Text testID="file-heading" style={type.body}>{heading()}</Text>
        {error() ? <Notice id="file-import-error" tone="poor" text={error()} /> : null}
        {choosing()
          ? (
            <View style={{ gap: 16 }}>
              {sources.map((source) => (
                <View style={{ gap: 4 }}>
                  <Text style={type.label}>{source.name}</Text>
                  <Text style={[type.meta, { lineHeight: 19 }]}>{said(source.about)}</Text>
                </View>
              ))}
            </View>
          )
          : (
            <View>
              <Each of={run()?.lists ?? []} key={(l) => l.remote_id}>{(l) => result(l)}</Each>
            </View>
          )}
      </Sheet>
    </Modal>
  );
}

/** The songs of a playlist that came from a file: what was found, and a choice for the others. */
export function FilePlaylist(p: { list: Playlist; close: () => void }) {
  const { id, name } = untracked(() => p.list);
  const state = live(() => readLink(id));
  const busy = signal(false);
  const error = signal("");
  const linked = computed(() => !!state.data());
  async function forget() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await endLink(id);
      await playlistSection.load();
      notify(t("{name} no longer waits for missing songs.", { name }), { tone: "good" });
      p.close();
    } catch (e) {
      error.set(fileReason(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      tall
      width={760}
      label={t("Songs from the file")}
      title={name}
      eyebrow={capitals(t("Songs from the file"))}
      closeId="close-file-playlist"
      close={p.close}
    >
      <Sheet
        actions={linked()
          ? (
            <Button
              id="file-link-forget"
              label={t("Forget missing songs")}
              disabled={busy()}
              press={() => void forget()}
            />
          )
          : null}
      >
        {state.at() ? null : <Pending live={state} id="file-link" what={t("the songs")} />}
        {error() ? <Notice id="file-link-error" tone="poor" text={error()} /> : null}
        {linked()
          ? (
            <View style={{ gap: 14 }}>
              <Text style={type.body}>
                {t("Missing songs take their place here once their files are in your libraries.")}
              </Text>
              <ImportRows
                source={linkRows(id)}
                counts={state.data()!}
                changed={() => {
                  void state.refresh();
                  void playlistSection.load();
                }}
              />
            </View>
          )
          : null}
      </Sheet>
    </Modal>
  );
}

import { computed, Scroll, signal, Text, untracked, View } from "nsh";
import { compact, ink, radius, row, type } from "../../theme";
import { Page } from "../../components/Layout";
import { Path } from "../../components/Path";
import { settingsPath } from "../settings/path";
import {
  backToLibraries,
  current,
  type Entry,
  openSection,
  pushView,
  selectView,
} from "../../store";
import { Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import type { AdminLibrary, Attempt, Issue, LibraryPath, LibraryPathInput } from "../../api/admin";
import { describe, failure } from "../../api/client";
import { type Live, live } from "../../api/live";
import { libraryState, ScanTracker, StartScan } from "./ScanTracker";
import { LibraryReview } from "./Metadata";
import { MatchDialogs } from "./FixMatch";
import { MatchQueue } from "./MatchQueue";
import type { ReviewRow } from "../../api/libraryReview";
import { HeldFiles } from "./HeldFiles";
import { ShortSongs } from "./ShortSongs";
import {
  onServer,
  pathDraft,
  PathFields,
  pathProblem,
  readLabel,
  readNote,
  readPath,
  shareNote,
  storageLabel,
} from "./Smb";
import { count, duration, named, plural, problem, scanState, stage, stamp, when } from "./format";
import {
  Badge,
  Choices,
  confirmation,
  Field,
  Fold,
  Freshness,
  More,
  Notice,
  outcome,
  Pairs,
  Panel,
  Part,
  Pending,
  Pick,
  Switch,
  Table,
} from "./parts";
import { Retry } from "../../components/Retry";

/** Languages with good coverage. The command line accepts more. */
const metadataLanguages = [
  { id: "en-US", label: "English" },
  { id: "ar-SA", label: "Arabic" },
  { id: "zh-CN", label: "Chinese (Simplified)" },
  { id: "zh-TW", label: "Chinese (Traditional)" },
  { id: "cs-CZ", label: "Czech" },
  { id: "da-DK", label: "Danish" },
  { id: "nl-NL", label: "Dutch" },
  { id: "fi-FI", label: "Finnish" },
  { id: "fr-FR", label: "French" },
  { id: "de-DE", label: "German" },
  { id: "el-GR", label: "Greek" },
  { id: "he-IL", label: "Hebrew" },
  { id: "hu-HU", label: "Hungarian" },
  { id: "it-IT", label: "Italian" },
  { id: "ja-JP", label: "Japanese" },
  { id: "ko-KR", label: "Korean" },
  { id: "no-NO", label: "Norwegian" },
  { id: "pl-PL", label: "Polish" },
  { id: "pt-BR", label: "Portuguese (Brazil)" },
  { id: "pt-PT", label: "Portuguese (Portugal)" },
  { id: "ro-RO", label: "Romanian" },
  { id: "ru-RU", label: "Russian" },
  { id: "es-ES", label: "Spanish" },
  { id: "sv-SE", label: "Swedish" },
  { id: "th-TH", label: "Thai" },
  { id: "tr-TR", label: "Turkish" },
  { id: "uk-UA", label: "Ukrainian" },
  { id: "vi-VN", label: "Vietnamese" },
];

const watchReasons: Record<string, string> = {
  folder_unavailable: "A folder of this library cannot be reached.",
  permission_denied: "The server may not read a folder of this library.",
  watch_limit_reached:
    "The system allows no more watched folders. Raise fs.inotify.max_user_watches on the server.",
  local_not_used:
    "The folder on the server is not the one that was scanned, so nothing is watched. Scheduled scans go on.",
  watch_failed: "The system refused to watch a folder of this library.",
  not_running: "No worker is watching yet. This can take a few seconds.",
};
/** What folder watching does right now, or why it does not work. */
function watchNote(l: AdminLibrary): string {
  if (!l.paths.some(onServer)) {
    return "A network share does not report changes. Use scheduled scans, or enter the folder's path on the server under Folders.";
  }
  const { state, reason } = l.watch_status;
  if (state === "failed") return watchReasons[reason ?? ""] ?? watchReasons.watch_failed;
  if (state === "watching") return "Watching. New and changed files appear within a minute.";
  return "Scan soon after files change in a local folder.";
}

/** Files that were indexed once and are gone now, and their removal. */
function MissingMedia(
  p: { library: () => AdminLibrary; say: ReturnType<typeof outcome>; refresh: () => void },
) {
  const id = untracked(p.library).id;
  const missing = live(() => admin.missingFiles(id), () => 30_000, () => "missing files " + id);
  const confirm = confirmation();
  const m = () => missing.data()!;
  const kept = (n: number) =>
    n ? " " + plural(n, "title") + " with progress, list entries or edits stay hidden." : "";
  function remove() {
    const { files, titles, kept_titles } = untracked(m);
    confirm.ask({
      title: "Remove missing files",
      text: "Remove the records of " + plural(files, "missing file") + " and " +
        plural(Math.max(0, titles - kept_titles), "title") + " from " +
        untracked(p.library).name + "?" + kept(kept_titles) +
        " They return with everything intact if their files come back. Nothing on disk changes.",
      action: "Remove missing files",
      run: async () => {
        try {
          const r = await admin.removeMissingFiles(id);
          p.say.say(
            "Removed " + plural(r.removed_files, "file record") + " and " +
              plural(r.removed_titles, "title") + "." + kept(r.kept_titles),
          );
        } catch (e) {
          const { code } = failure(e);
          p.say.say(
            code === "scan_active"
              ? "A scan is running. Try again when it is done."
              : code === "library_folder_unavailable"
              ? "Heya cannot reach a folder of this library, so its files may only look missing. Connect the folder and scan first."
              : code === "library_folder_empty"
              ? "A folder of this library is empty, so its disk may not be connected. Nothing was removed."
              : describe(e),
            "poor",
          );
        }
        await missing.refresh();
        p.refresh();
      },
    });
  }
  return (
    <>
      {missing.data()?.files
        ? (
          <Notice
            id="missing-files"
            tone="fair"
            text={plural(m().files, "file") + " of this library " +
              (m().files === 1 ? "is" : "are") + " gone from disk" +
              (m().titles
                ? ", which leaves " + plural(m().titles, "title") + " unplayable."
                : ".") +
              (m().since ? " First noticed around " + when(m().since) + "." : "")}
            action={
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Button
                  small
                  id="missing-show"
                  label="Show files"
                  press={() =>
                    pushView(untracked(current), {
                      views: {
                        ...untracked(current).views,
                        "library-tab": "issues",
                        "issues-filter": "missing",
                      },
                    }, "issues-filter-missing")}
                />
                <Button small id="missing-remove" label="Remove…" press={remove} />
              </View>
            }
          />
        )
        : null}
      {confirm.view()}
    </>
  );
}

/** Why a scan left something out, where the path alone does not tell. */
const unreadWhy: Record<string, string> = {
  unopenable: "could not be opened",
  case_collision:
    "the share does not keep this name apart from another one here (upper and lower case, or a dot at the end)",
  not_in_library: "has media, and none of it is in the library",
};

/** What the last scan left out. The rest of the library was read. */
function UnreadMedia(p: { id: string }) {
  const id = untracked(() => p.id);
  const unread = live(() => admin.unreadPaths(id), () => 60_000, () => "unread paths " + id);
  const open = signal(false);
  const total = () => unread.data()?.total ?? 0;
  const paths = () => unread.data()?.paths ?? [];
  return (
    <>
      {total()
        ? (
          <View style={{ gap: 10 }}>
            <Notice
              id="unread-paths"
              tone="fair"
              text={"The last scan left out " +
                plural(total(), "file or folder", "files or folders") +
                ". What Heya knew about them stays. Open the list for the reasons, then scan again."}
              action={
                <Button
                  small
                  id="unread-show"
                  label={open() ? "Hide them" : "Show them"}
                  press={() => open.update((on) => !on)}
                />
              }
            />
            {open()
              ? (
                <Text
                  testID="unread-list"
                  style={[type.meta, { lineHeight: 20, userSelect: "text" }]}
                >
                  {paths().map((x) =>
                    unreadWhy[x.reason] ? x.path + "  ·  " + unreadWhy[x.reason] : x.path
                  ).join("\n") +
                    (total() > paths().length
                      ? "\nand " + count(total() - paths().length) + " more"
                      : "")}
                </Text>
              )
              : null}
          </View>
        )
        : null}
    </>
  );
}

const tabs = [
  { id: "overview", label: "Overview" },
  { id: "history", label: "Scan history" },
  { id: "settings", label: "Settings" },
  { id: "issues", label: "Issues" },
] as const;

function ScanResult(p: { scan: Attempt }) {
  const state = () => stage(scanState(p.scan));
  return (
    <View
      testID={"scan-attempt-" + p.scan.id}
      style={{ gap: 10, padding: 14, backgroundColor: ink.surface, borderRadius: radius.button }}
    >
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Badge id={"attempt-stage-" + p.scan.id} label={state()[0]} tone={state()[1]} />
        <Text style={type.label}>{when(p.scan.started_at)}</Text>
        <Text style={type.meta}>{duration(p.scan.started_at, p.scan.finished_at)}</Text>
      </View>
      {p.scan.finished_at
        ? (
          <Pairs
            rows={[
              ["Added", count(p.scan.added_count)],
              ["Changed", count(p.scan.changed_count)],
              ["Missing", count(p.scan.missing_count), p.scan.missing_count ? "fair" : undefined],
              ["Failed", count(p.scan.failed_count), p.scan.failed_count ? "poor" : undefined],
            ]}
          />
        )
        : null}
      {p.scan.summary
        ? (
          p.scan.outcome === "failed"
            ? <Notice tone="poor" text={problem(p.scan.summary)} />
            : <Text style={type.meta}>{p.scan.summary}</Text>
        )
        : null}
    </View>
  );
}

function OverviewTab(p: {
  library: () => AdminLibrary;
  say: ReturnType<typeof outcome>;
  openSonic: (library: AdminLibrary) => void;
  openSettings: () => void;
  refresh: () => void;
  onStarted: (id: string, job: number) => void;
}) {
  const l = p.library;
  const busy = signal<string | null>(null);
  async function run(action: "scan" | "markers" | "metadata" | "probes") {
    if (untracked(busy)) return;
    busy.set(action);
    const id = untracked(l).id;
    try {
      switch (action) {
        case "scan": {
          const { job_id } = await admin.startScan(id, {});
          p.onStarted(id, job_id);
          p.say.say("Scan queued as job " + job_id + ".");
          break;
        }
        case "markers": {
          const { job_id } = await admin.detectMarkers(id);
          p.say.say(
            (l().kind === "movies" ? "Finding credits" : "Finding intros") + " is queued as job " +
              job_id + ". Follow it in Activity.",
          );
          break;
        }
        case "metadata": {
          const { queued } = await admin.refreshLibrary(id);
          p.say.say(
            queued
              ? "Queued " + plural(queued, "metadata check") + "."
              : "No new metadata checks needed.",
          );
          break;
        }
        case "probes": {
          const { job_id } = await admin.startProbes(id);
          p.say.say("File inspection queued as job " + job_id + ". Follow it in Activity.");
          break;
        }
      }
    } catch (e) {
      p.say.say(describe(e), "poor");
    } finally {
      busy.set(null);
    }
  }
  return (
    <View style={{ gap: 24 }}>
      <MissingMedia library={l} say={p.say} refresh={p.refresh} />
      <HeldFiles library={l().id} name={l().name} changed={p.refresh} />
      <UnreadMedia id={l().id} />
      <Part id="detail-actions" title="Actions">
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Button
            primary
            id="detail-scan"
            icon="play"
            label={busy() === "scan" ? "Starting…" : "Scan"}
            disabled={!!busy()}
            press={() => void run("scan")}
          />
          <Button id="detail-rescan" icon="restart" label="Scan options…" press={p.openSettings} />
          {l().kind !== "books"
            ? (
              <Button
                id="detail-probe"
                label="Analyze new files"
                disabled={!!busy()}
                press={() => void run("probes")}
              />
            )
            : null}
          {l().kind === "tv" || l().kind === "anime" || l().kind === "movies"
            ? (
              <Button
                id={"markers-" + l().id}
                label={l().kind === "movies" ? "Find credits now" : "Find intros now"}
                disabled={!!busy()}
                press={() => void run("markers")}
              />
            )
            : null}
          {l().kind === "music"
            ? <Button id={"sonic-" + l().id} label="Analyze music" press={() => p.openSonic(l())} />
            : null}
          <Button
            id="detail-recheck-metadata"
            icon="globe"
            label="Refresh metadata"
            disabled={!l().enrich || !!busy()}
            press={() => void run("metadata")}
          />
        </View>
      </Part>
      <Part
        id="detail-report"
        title="Latest scan"
        note={l().scanned_at ? "Last success " + when(l().scanned_at) : undefined}
      >
        {!l().last_scan
          ? <Text style={type.meta}>Start a scan to index this library's folders.</Text>
          : null}
        <If when={l().last_scan}>
          {(scan) => <ScanResult scan={scan()} />}
        </If>
      </Part>
      <Part
        id="detail-configuration"
        title="Folders"
        note={count(l().paths.length)}
        extra={
          <Button
            small
            quiet
            id="detail-open-settings"
            label="Manage folders"
            press={p.openSettings}
          />
        }
      >
        <Each of={l().paths} key={(path) => path.id}>
          {(path) => (
            <View style={{ gap: 2 }}>
              <Text style={type.mono}>{readLabel(path())}</Text>
              {shareNote(path()) ? <Text style={type.meta}>{shareNote(path())}</Text> : null}
            </View>
          )}
        </Each>
      </Part>
    </View>
  );
}

const pageSize = 50;
const scanPages = new WeakMap<Entry, { older: Attempt[]; more: boolean }>();

function HistoryTab(p: { library: () => AdminLibrary }) {
  const entry = untracked(current);
  const saved = scanPages.get(entry);
  const libraryId = untracked(p.library).id;
  const loaded = new Map<string, Attempt>();
  const older = signal<Attempt[]>(saved?.older ?? []);
  const paging = signal(false);
  const pageError = signal("");
  const more = signal<boolean | undefined>(saved?.more);
  const first: Live<Attempt[]> = live(
    () => admin.scans({ library_id: libraryId, limit: pageSize }),
    () => untracked(first.data)?.some((scan) => !scan.finished_at) ? 1000 : 10000,
  );
  const rows = computed(() => {
    const latest = first.data();
    if (!latest) return [];
    for (const scan of older()) if (!loaded.has(scan.id)) loaded.set(scan.id, scan);
    for (const scan of latest) loaded.set(scan.id, scan);
    return [...loaded.values()].sort((a, b) =>
      (stamp(b.started_at) ?? 0) - (stamp(a.started_at) ?? 0) || b.id.localeCompare(a.id)
    );
  });

  async function loadOlder() {
    const cursor = untracked(older).at(-1)?.id ?? untracked(first.data)?.at(-1)?.id;
    if (!cursor || untracked(paging)) return;
    paging.set(true);
    pageError.set("");
    try {
      const page = await admin.scans({ library_id: libraryId, before: cursor, limit: pageSize });
      const restored = { older: [...untracked(older), ...page], more: page.length === pageSize };
      scanPages.set(entry, restored);
      older.set(restored.older);
      more.set(restored.more);
    } catch (e) {
      pageError.set(describe(e));
    } finally {
      paging.set(false);
    }
  }
  return (
    <Part
      id="scan-history-part"
      title="Scan history"
      extra={
        <Button
          small
          id="history-refresh"
          label="Refresh"
          press={() => void first.refresh()}
        />
      }
    >
      <Pending live={first} id="history" what="scan history" />
      <Freshness live={first} id="history" />
      {pageError()
        ? (
          <Notice
            id="history-error"
            tone="poor"
            text={pageError()}
            action={<Retry small label="Retry" press={() => void loadOlder()} />}
          />
        )
        : null}
      <View testID="scan-history" style={{ gap: 10 }}>
        {first.data() && !rows().length
          ? <Text style={type.meta}>No scans have run yet.</Text>
          : null}
        <Each of={rows()} key={(scan) => scan.id}>{(scan) => <ScanResult scan={scan()} />}</Each>
      </View>
      {rows().length
        ? (
          <More
            id="history-more"
            more={more() ?? (first.data()?.length === pageSize)}
            busy={paging()}
            label="Show older"
            press={() => void loadOlder()}
          />
        )
        : null}
    </Part>
  );
}

function PathEditor(
  p: {
    library: string;
    path?: LibraryPath;
    roots: string[];
    close: () => void;
    saved: (message: string) => void;
  },
) {
  const current = p.path;
  const draft = pathDraft(p.roots, current);
  const busy = signal(false);
  const error = signal("");
  const title = current ? "Edit folder" : "Add folder";
  const close = () => {
    if (untracked(busy)) return;
    draft.clear();
    p.close();
  };
  async function save() {
    if (untracked(busy)) return;
    let body: LibraryPathInput;
    try {
      body = readPath(draft);
    } catch (e) {
      return error.set(e instanceof Error ? e.message : "Check the folder settings.");
    }
    busy.set(true);
    error.set("");
    try {
      if (current) await admin.configureLibraryPath(p.library, current.id, body);
      else await admin.addLibraryPath(p.library, body);
      draft.clear();
      p.saved(current ? "Folder updated." : "Folder added. Scan the library to index its files.");
      p.close();
    } catch (e) {
      error.set(pathProblem(e, body.storage === "smb" ? body : undefined));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      tall
      label={title}
      title={title}
      closeId="close-library-path"
      close={close}
      width={600}
    >
      <>
        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14, padding: 20 }}>
          {current
            ? (
              <Text style={type.meta}>
                A folder with indexed files keeps its location. You can still change its network
                sign-in, and the path on the server of a network share.
              </Text>
            )
            : null}
          <PathFields id="library-path" draft={draft} roots={p.roots} />
        </Scroll>
        <View style={{ padding: 16, gap: 10, borderTopWidth: 1, borderColor: ink.rule }}>
          {error() ? <Notice id="library-path-error" tone="poor" text={error()} /> : null}
          <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
            <Button quiet label="Cancel" disabled={busy()} press={close} />
            <Button
              primary
              id="library-path-save"
              label={busy() ? "Saving…" : current ? "Save folder" : "Add folder"}
              disabled={busy()}
              press={() => void save()}
            />
          </View>
        </View>
      </>
    </Modal>
  );
}

/** Finding intros in a library. Whether it asks online first is one setting for the whole server. */
function IntroSettings(p: { on: boolean; change: (on: boolean) => void }) {
  const state = live(admin.markers, () => 60_000);
  const how = () =>
    !state.data()
      ? "For the Skip intro button."
      : state.data()!.online_markers
      ? "Asks online first, then compares the sound of the episodes for what is missing."
      : "Compares the sound of the episodes on this server. Online lookup is off.";
  return (
    <>
      <Switch
        id="library-markers"
        name="Find intros by comparing episodes"
        description={how() + " Choose when it runs under Activity."}
        on={p.on}
        change={p.change}
      />
      <View style={row}>
        <Button
          small
          quiet
          id="library-online-markers"
          label="Online lookup settings"
          press={() => openSection("Settings", "Skip intro/credits")}
        />
      </View>
    </>
  );
}

export function SettingsTab(p: {
  library: () => AdminLibrary;
  roots: () => string[];
  say: ReturnType<typeof outcome>;
  refresh: () => void;
  removed: (message: string) => void;
  /** One group at a time, for the window over the cards. */
  tabbed?: boolean;
}) {
  const l = p.library;
  const initial = untracked(l);
  const group = signal("general");
  const shows = (id: string) => !p.tabbed || group() === id;
  const name = signal(initial.name);
  const scheduled = signal(initial.scheduled);
  const enrich = signal(initial.enrich);
  const watch = signal(initial.watch);
  const markers = signal(initial.detect_markers);
  const local = signal(initial.use_local_data);
  const collections = signal(initial.auto_collections);
  // Servers before 0.1.7 cannot save beside the media, and do not name these.
  const saves = (initial.save_pictures as boolean | undefined) !== undefined;
  const pictures = signal(!!initial.save_pictures);
  const nfo = signal(!!initial.save_nfo);
  const episodes = initial.kind === "tv" || initial.kind === "anime";
  const interval = signal<AdminLibrary["metadata_refresh_days"]>(
    initial.metadata_refresh_days ?? 0,
  );
  const language = signal(initial.metadata_language);
  const busy = signal(false);
  const error = signal("");
  const editing = signal<{ path?: LibraryPath } | null>(null);
  const confirm = confirmation();
  const dirty = () =>
    name().trim() !== l().name || scheduled() !== l().scheduled ||
    enrich() !== l().enrich || watch() !== l().watch ||
    markers() !== l().detect_markers ||
    local() !== l().use_local_data || collections() !== l().auto_collections ||
    pictures() !== !!l().save_pictures || nfo() !== !!l().save_nfo ||
    interval() !== (l().metadata_refresh_days ?? 0) ||
    language() !== l().metadata_language;

  function reset() {
    const saved = untracked(l);
    name.set(saved.name);
    scheduled.set(saved.scheduled);
    enrich.set(saved.enrich);
    watch.set(saved.watch);
    markers.set(saved.detect_markers);
    local.set(saved.use_local_data);
    collections.set(saved.auto_collections);
    pictures.set(!!saved.save_pictures);
    nfo.set(!!saved.save_nfo);
    interval.set(saved.metadata_refresh_days ?? 0);
    language.set(saved.metadata_language);
    error.set("");
  }

  async function save() {
    if (untracked(busy) || !untracked(dirty)) return;
    const saved = untracked(l);
    const title = untracked(name).trim();
    if (!title) return error.set("Enter a name.");
    busy.set(true);
    error.set("");
    try {
      await admin.configureLibrary(saved.id, {
        name: title === saved.name ? undefined : title,
        scheduled: untracked(scheduled) === saved.scheduled ? undefined : untracked(scheduled),
        enrich: untracked(enrich) === saved.enrich ? undefined : untracked(enrich),
        watch: untracked(watch) === saved.watch ? undefined : untracked(watch),
        detect_markers: untracked(markers) === saved.detect_markers
          ? undefined
          : untracked(markers),
        use_local_data: untracked(local) === saved.use_local_data ? undefined : untracked(local),
        auto_collections: untracked(collections) === saved.auto_collections
          ? undefined
          : untracked(collections),
        save_pictures: untracked(pictures) === !!saved.save_pictures
          ? undefined
          : untracked(pictures),
        save_nfo: untracked(nfo) === !!saved.save_nfo ? undefined : untracked(nfo),
        metadata_refresh_days: untracked(interval) === (saved.metadata_refresh_days ?? 0)
          ? undefined
          : untracked(interval),
        metadata_language: untracked(language) === saved.metadata_language
          ? undefined
          : untracked(language),
      });
      p.say.say("Library settings saved.");
      p.refresh();
    } catch (e) {
      // Servers before 0.1.8 refuse every network folder, also one with a path on the server.
      error.set(
        failure(e).code === "network_watch_unsupported" && saved.paths.some(onServer)
          ? "This server cannot watch a folder that also has a network address. It needs version 0.1.8."
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }

  function removePath(path: LibraryPath) {
    const id = untracked(l).id;
    confirm.ask({
      title: "Remove folder?",
      text: "Remove " + readLabel(path) + " from this library. Media files stay in place.",
      action: "Remove folder",
      run: async () => {
        try {
          await admin.removeLibraryPath(id, path.id);
          p.say.say("Folder removed.");
          p.refresh();
        } catch (e) {
          p.say.say(pathProblem(e), "poor");
        }
      },
    });
  }

  function removeLibrary() {
    const library = untracked(l);
    confirm.ask({
      title: "Remove " + library.name + "?",
      text:
        "Heya hides this library now and removes its index, local metadata edits, saved progress and grants in the background. Media files stay in place.",
      action: "Remove library",
      run: async () => {
        await admin.removeLibrary(library.id);
        p.removed("Library removed. Index cleanup is queued.");
      },
    });
  }

  return (
    <View style={{ gap: p.tabbed ? 16 : 24, maxWidth: 900 }}>
      {p.tabbed
        ? (
          <Choices
            id="library-group"
            items={[
              { id: "general", label: "General" },
              { id: "metadata", label: "Metadata" },
              { id: "folders", label: "Folders" },
            ]}
            value={group()}
            choose={(id) => group.set(id)}
          />
        )
        : <Part title="Library settings">{null}</Part>}
      <View testID="library-general" style={{ gap: 12 }}>
        {shows("general")
          ? (
            <>
              <Field
                id="library-name"
                label="Name"
                value={name()}
                change={(value) => name.set(value)}
              />
              <Switch
                id="library-scheduled"
                name="Scheduled scans"
                description="Include all folders in the library scan schedule."
                on={scheduled()}
                change={(value) => scheduled.set(value)}
              />
              <Switch
                id="library-watch"
                name="Watch folders"
                description={watch() === l().watch
                  ? watchNote(l())
                  : watch()
                  ? "Heya starts to watch when you save."
                  : "Heya stops watching when you save."}
                on={watch()}
                disabled={!watch() && !l().paths.some(onServer)}
                change={(value) => watch.set(value)}
              />
            </>
          )
          : null}
        {episodes && shows("general")
          ? <IntroSettings on={markers()} change={(value) => markers.set(value)} />
          : null}
        {shows("metadata")
          ? (
            <>
              <Switch
                id="library-local-data"
                name="Use NFO files and local pictures"
                description="Reads the details and pictures stored beside your media. NFO files follow at the next scan of a changed file."
                on={local()}
                change={(value) => local.set(value)}
              />
              {saves
                ? (
                  <>
                    <Switch
                      id="library-save-pictures"
                      name="Save pictures beside the media"
                      description="Puts posters, covers and Trickplay pictures into the folders of your media. Heya needs permission to write there."
                      on={pictures()}
                      change={(value) => pictures.set(value)}
                    />
                    <Switch
                      id="library-save-nfo"
                      name="Save details beside the media"
                      description="Writes NFO files that other programs can read. In files of other programs, Heya only adds what is missing."
                      on={nfo()}
                      change={(value) => nfo.set(value)}
                    />
                  </>
                )
                : null}
              <Switch
                id="library-enrich"
                name="Metadata lookups"
                description="Use Heya Metadata to match artwork, credits and descriptions."
                on={enrich()}
                change={(value) => enrich.set(value)}
              />
            </>
          )
          : null}
        {shows("metadata") && enrich() && (episodes || initial.kind === "movies")
          ? (
            <Switch
              id="library-collections"
              name="Create collections automatically"
              description="Adds newly matched titles to the collections they belong to. Collections you already have stay."
              on={collections()}
              change={(value) => collections.set(value)}
            />
          )
          : null}
        {shows("metadata") && enrich()
          ? (
            <View style={{ gap: 8 }}>
              <Choices
                id="library-metadata-refresh"
                label="Periodic metadata refresh"
                items={[
                  { id: "0", label: "Off" },
                  { id: "30", label: "30 days" },
                  { id: "60", label: "60 days" },
                  { id: "90", label: "90 days" },
                ]}
                value={String(interval())}
                choose={(id) => {
                  const days = Number(id);
                  if (days === 0 || days === 30 || days === 60 || days === 90) interval.set(days);
                }}
              />
              <Text style={type.meta}>
                Heya always checks new items and updates from heya.media. This interval adds a
                routine check for saved items.
              </Text>
              <View style={[row, { marginTop: 6 }]}>
                <Pick
                  id="library-language"
                  label="Metadata language"
                  value={language()}
                  items={metadataLanguages.some((x) => x.id === l().metadata_language)
                    ? metadataLanguages
                    : [
                      { id: l().metadata_language, label: l().metadata_language },
                      ...metadataLanguages,
                    ]}
                  choose={(id) => language.set(id)}
                />
              </View>
              <Text style={type.meta}>
                {language() === l().metadata_language
                  ? "The language of titles, descriptions and artwork."
                  : "Heya reads the library's titles again in the background after you save. Your own edits stay."}
              </Text>
            </View>
          )
          : null}
        {error() ? <Notice id="library-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button
            quiet
            id="library-reset"
            label="Reset"
            disabled={!dirty() || busy()}
            press={reset}
          />
          <Button
            primary
            id="library-save"
            label={busy() ? "Saving…" : "Save changes"}
            disabled={!dirty() || busy()}
            press={() => void save()}
          />
        </View>
      </View>
      {shows("folders") ? folders() : null}
      <If when={editing()}>
        {(entry) => (
          <PathEditor
            library={l().id}
            path={entry().path}
            roots={p.roots()}
            close={() => editing.set(null)}
            saved={(message) => {
              p.say.say(message);
              p.refresh();
            }}
          />
        )}
      </If>
      {confirm.view()}
    </View>
  );

  function folders() {
    return (
      <>
        <Part
          id="library-paths"
          title="Folders"
          extra={
            <Button
              small
              id="library-add-path"
              icon="plus"
              label="Add folder"
              press={() => editing.set({})}
            />
          }
        >
          <Text style={type.meta}>
            Only folders without indexed files or unfinished scans can be moved or removed. Each
            library needs at least one folder.
          </Text>
          {l().shares_folders_with.length
            ? (
              <Notice
                id="library-shared-folders"
                tone="fair"
                text={"A folder here is also read by " + l().shares_folders_with.join(" and ") +
                  ". Its files count twice. Remove the folder from one of the libraries."}
              />
            )
            : null}
          <Each of={l().paths} key={(path) => path.id}>
            {(path) => (
              <View
                style={[row, {
                  gap: 10,
                  flexWrap: "wrap",
                  padding: 12,
                  borderRadius: radius.button,
                  backgroundColor: ink.surface,
                }]}
              >
                <View style={{ flex: 1, minWidth: 200, gap: 5 }}>
                  <Text style={type.mono}>{readLabel(path())}</Text>
                  <Text style={type.meta}>
                    {readNote(path())}
                  </Text>
                  {shareNote(path())
                    ? (
                      <Text
                        style={[
                          type.meta,
                          path().local?.in_use === false ? { color: ink.fair } : undefined,
                        ]}
                      >
                        {shareNote(path())}
                      </Text>
                    )
                    : null}
                </View>
                <Button
                  small
                  id={"edit-path-" + path().id}
                  label="Edit…"
                  press={() => editing.set({ path: untracked(path) })}
                />
                <Button
                  small
                  quiet
                  id={"remove-path-" + path().id}
                  label="Remove…"
                  disabled={l().paths.length < 2}
                  press={() => removePath(untracked(path))}
                />
              </View>
            )}
          </Each>
        </Part>
        <Part id="library-danger-zone" title="Remove library">
          <View style={{ alignItems: "flex-start" }}>
            <Button
              small
              id="library-remove"
              label="Remove library…"
              disabled={busy()}
              press={removeLibrary}
            />
          </View>
        </Part>
      </>
    );
  }
}

const issueFilters = [
  { id: "all", label: "All issues" },
  { id: "missing", label: "Missing" },
  { id: "unresolved", label: "Unresolved" },
  { id: "inspection", label: "Inspection error" },
  { id: "sidecars", label: "Sidecars" },
];

function IssuesTab(p: { library: () => AdminLibrary }) {
  const libraryId = untracked(p.library).id;
  const rows = signal<Issue[]>([]);
  const more = signal(false);
  const busy = signal(false);
  const error = signal("");
  const entry = untracked(current);
  const scope = () => entry.views?.["issues-filter"] ?? "all";
  const folder = () => entry.views?.["issues-folder"] ?? "";
  const search = signal(entry.query);
  /** The item whose review is open, and its parents. */
  const reviewing = signal<ReviewRow[]>([]);
  let term = entry.query;
  let request = 0;

  async function load(reset = false) {
    if (!reset && untracked(busy)) return;
    if (reset) {
      entry.query = term = untracked(search).trim();
      rows.set([]);
      more.set(false);
    }
    const current = ++request;
    busy.set(true);
    error.set("");
    try {
      const page = await admin.issues(libraryId, {
        scope: untracked(scope),
        q: term,
        library_path_id: untracked(folder) || undefined,
        offset: untracked(rows).length,
        limit: pageSize,
      });
      if (current !== request) return;
      rows.update((all) => [...all, ...page]);
      more.set(page.length === pageSize);
    } catch (e) {
      if (current === request) error.set(describe(e));
    } finally {
      if (current === request) busy.set(false);
    }
  }
  void load();

  function clearFilters() {
    pushView(entry, {
      views: { ...entry.views, "issues-filter": "all", "issues-folder": "" },
      query: "",
    }, "issues-filter-all");
  }
  return (
    <View style={{ gap: 24 }}>
      <MatchQueue
        library={libraryId}
        name="Waiting for your choice"
        music={untracked(p.library).kind === "music"}
        open={(item) => reviewing.set([item])}
      />
      <MatchDialogs library={libraryId} open={reviewing} />
      <Fold
        id="every-match"
        title="All matches"
        about="Every item of this library with its state, also those that settle themselves."
      >
        <LibraryReview library={libraryId} />
      </Fold>
      {untracked(p.library).kind === "music" ? <ShortSongs library={libraryId} /> : null}
      <Part id="issues-part" title="File issues">
        <Choices
          id="issues-filter"
          items={issueFilters}
          value={scope()}
          choose={(id) => selectView("issues-filter", id, "all", "issues-filter-" + id)}
        />
        {p.library().paths.length > 1
          ? (
            <Choices
              id="issues-folder"
              label="Folder"
              items={[
                { id: "", label: "All folders" },
                ...p.library().paths.map((path) => ({ id: path.id, label: readLabel(path) })),
              ]}
              value={folder()}
              choose={(id) => selectView("issues-folder", id, "", "issues-folder-" + id)}
            />
          )
          : null}
        <View style={[row, { gap: 10, alignItems: "flex-end", flexWrap: "wrap" }]}>
          <Field
            id="issues-search"
            label="Filter by relative path"
            value={search()}
            change={(value) => search.set(value)}
            submit={() => void load(true)}
          />
          <Button small id="issues-apply" label="Search" press={() => void load(true)} />
          {scope() !== "all" || folder() || search()
            ? (
              <Button
                small
                quiet
                id="issues-clear-filters"
                label="Clear filters"
                press={clearFilters}
              />
            )
            : null}
        </View>
        {error()
          ? (
            <Notice
              id="issues-error"
              tone="poor"
              text={error()}
              action={
                <Retry
                  small
                  id="issues-retry"
                  label="Retry"
                  press={() => void load()}
                />
              }
            />
          )
          : null}
        <Table
          id="issues"
          long
          rows={rows()}
          keyOf={(issue) => issue.id}
          empty={busy()
            ? "Loading issues…"
            : error()
            ? "Issues unavailable."
            : "No issues match this filter."}
          columns={[
            {
              label: "Folder",
              flex: 1.5,
              text: (issue) => {
                const path = p.library().paths.find((root) => root.id === issue.library_path_id);
                return path ? readLabel(path) : "—";
              },
            },
            { label: "Path", flex: 2, text: (issue) => issue.path },
            { label: "Class", text: (issue) => named(issue.class) },
            {
              label: "Reason",
              flex: 1.4,
              cell: (issue) => (
                <Badge
                  label={issue.missing
                    ? "Missing file"
                    : issue.issue
                    ? problem(issue.issue)
                    : named(issue.status)}
                  tone={issue.status === "ok" ? "fair" : "poor"}
                />
              ),
            },
          ]}
        />
        {rows().length
          ? <More id="issues-more" more={more()} busy={busy()} press={() => void load()} />
          : null}
      </Part>
    </View>
  );
}

export function LibraryDetail(p: {
  library: () => AdminLibrary;
  roots: () => string[];
  refresh: () => void;
  removed: (message: string) => void;
  openSonic: (library: AdminLibrary) => void;
  job: () => number | undefined;
  dismissJob: () => void;
  onStarted: (library: string, job: number) => void;
}) {
  const page = untracked(current);
  const tab = page.views?.["library-tab"] ?? "overview";
  const choose = (id: string) =>
    selectView("library-tab", id, "overview", "library-tab-" + id, true);
  const say = outcome();
  const l = p.library;
  const state = () => libraryState(l());
  const jobs = () => {
    const job = p.job();
    return job === undefined ? [] : [job];
  };
  return (
    <View testID="library-detail" style={{ flex: 1, minHeight: 0 }}>
      <Page id="library-detail-scroll" flush restoreAfterLayout>
        <Panel wide gap={22}>
          <Path
            parts={[
              ...settingsPath("Libraries", true),
              { id: "library-back-to-grid", label: "Libraries", open: backToLibraries },
            ]}
            accent={ink.accent}
          />
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text role="header" style={type.page}>{l().name}</Text>
            <Badge label={named(l().kind)} tone="accent" />
            <Badge id={"detail-state-" + l().id} label={state()[0]} tone={state()[1]} />
            <Badge id={"detail-storage-" + l().id} label={storageLabel(l())} tone="quiet" />
          </View>
          <Scroll horizontal scrollbar={false} contentStyle={{ flexDirection: "row" }}>
            <View role="tablist" accessibilityLabel="Library sections" style={[row, { gap: 4 }]}>
              <Each of={tabs} key={(item) => item.id}>
                {(item) => (
                  <Tap
                    id={"library-tab-" + item().id}
                    label={item().label}
                    selected={tab === item().id}
                    press={() => choose(item().id)}
                    style={[row, {
                      minHeight: 44,
                      // All four fit a phone's width.
                      paddingHorizontal: compact() ? 9 : 14,
                      borderRadius: radius.button,
                      backgroundColor: tab === item().id ? ink.selected : ink.page,
                    }]}
                  >
                    <Text style={type.label}>{item().label}</Text>
                  </Tap>
                )}
              </Each>
            </View>
          </Scroll>
          {say.view("library-detail-outcome")}
          <Each of={jobs()} key={String}>
            {(job) => (
              <ScanTracker library={l} job={job()} changed={p.refresh} dismiss={p.dismissJob} />
            )}
          </Each>
          {tab === "overview"
            ? (
              <OverviewTab
                library={l}
                say={say}
                openSonic={p.openSonic}
                openSettings={() => choose("settings")}
                refresh={p.refresh}
                onStarted={p.onStarted}
              />
            )
            : tab === "history"
            ? <HistoryTab library={l} />
            : tab === "settings"
            ? (
              <>
                <StartScan
                  library={l}
                  started={(job) => {
                    p.onStarted(l().id, job);
                    p.refresh();
                  }}
                />
                <SettingsTab
                  library={l}
                  roots={p.roots}
                  say={say}
                  refresh={p.refresh}
                  removed={p.removed}
                />
              </>
            )
            : <IssuesTab library={l} />}
        </Panel>
      </Page>
    </View>
  );
}

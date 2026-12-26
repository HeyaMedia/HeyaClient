// Administration › Clean up: what Heya tidies by itself at night, the same parts one at a time,
// and the few questions that only a person can answer. Nothing here touches a media file.
import { signal, Text, untracked, View } from "nsh";
import { later, plural, said, sentences, t, tx } from "../../i18n";
import {
  answerCleanUp,
  type CleanUp,
  type CleanUpPart,
  type CleanUpQuestion,
  cleanUpQuestions,
  keepMissing,
  readCleanUp,
  startCleanUp,
} from "../../api/cleanUp";
import { describe, failure } from "../../api/client";
import { type Live, live, onNews } from "../../api/live";
import { Button } from "../../components/Controls";
import { openSection } from "../../store";
import { ink, rounding, row, slab, type } from "../../theme";
import { type Say, steps } from "./changes";
import { bytes, stamp, when } from "./format";
import { Choices, confirmation, Freshness, narrow, Notice, outcome, Panel, Pending } from "./parts";

const refusals: Record<string, string> = {
  clean_up_running: later("Heya is already cleaning up."),
  not_counted: later("Heya has not counted the unused data yet. Press Clean up now first."),
  scan_active: later("A scan is running. Try again when it is done."),
  playback_active: later("Somebody is playing something. Try again when nobody does."),
  list_changed: later("The number has changed since you opened this page. Nothing was changed."),
  not_found: later("This question is settled already."),
  library_folder_unavailable: later(
    "The server cannot reach the folder, so nothing was changed. Connect its disk and look again.",
  ),
};
const refusal = (e: unknown) => said(refusals[failure(e).code ?? ""]) ?? describe(e);

/** "today", "yesterday" or "Dec 19, 03:30", in the middle of a sentence. */
function day(text?: string | null) {
  const at = stamp(text);
  if (at === undefined) return "";
  const before = new Date();
  if (new Date(at).toDateString() === before.toDateString()) {
    return tx("in the middle of a sentence", "today");
  }
  before.setDate(before.getDate() - 1);
  return new Date(at).toDateString() === before.toDateString()
    ? tx("in the middle of a sentence", "yesterday")
    : when(text);
}

/** "Heya cleans up every night. Last time: yesterday, 4.2 GB freed." */
function summary(c: CleanUp) {
  if (c.running) return t("Heya is cleaning up now. You can leave this page.");
  return sentences(
    c.next_run_at
      ? t("Heya cleans up every night.")
      : t("Heya does not clean up by itself now. Its time is under Activity, in the schedules."),
    !c.last_run_at
      ? t("It has not run yet.")
      : c.bytes_freed
      ? t("Last time: {day}, {size} freed.", {
        day: day(c.last_run_at),
        size: bytes(c.bytes_freed),
      })
      : t("Last time: {day}.", { day: day(c.last_run_at) }),
  );
}

/** Why Heya asks, in one sentence. */
function cause(q: CleanUpQuestion) {
  const { library } = q;
  switch (q.code) {
    case "library_folder_unavailable":
      return t("The server cannot reach a folder of {library}. Is its disk connected?", {
        library,
      });
    case "library_folder_empty":
      return t("A folder of {library} is suddenly empty. Is its disk connected?", { library });
    case "folder_empty":
      return t("A folder in {library} is suddenly empty. Is a disk away?", { library });
    default:
      return t("Many titles of {library} are gone at once. Is a disk away?", { library });
  }
}

function Question(p: { question: () => CleanUpQuestion; say: Say; refresh: () => Promise<void> }) {
  const q = p.question;
  const busy = signal("");
  async function answer(choice: "look_again" | "gone") {
    if (untracked(busy)) return;
    busy.set(choice);
    p.say.clear();
    try {
      const done = await answerCleanUp(untracked(q), choice);
      p.say.say(
        choice === "look_again"
          ? t("Heya looks again. The question goes away when the files are there.")
          : done.found_files
          ? sentences(
            plural(
              done.found_files,
              "{n} file is there after all.",
              "{n} files are there after all.",
            ),
            done.hidden_files ? t("Heya hides the titles of the others.") : "",
          )
          : t("Heya hides these titles now. They return when their files do."),
      );
    } catch (e) {
      p.say.say(refusal(e), "poor");
    } finally {
      busy.set("");
      await p.refresh();
    }
  }
  return (
    <View
      testID={"question-" + q().id}
      style={{
        gap: 12,
        padding: 16,
        ...rounding.button,
        backgroundColor: ink.surface,
        ...slab(),
        borderLeftWidth: 3,
        borderColor: ink.fair,
        // Native Shell draws specks where a border of one side meets an eased corner.
        borderCurve: "circular",
      }}
    >
      <Text style={[type.title, { fontSize: 16 }]}>{cause(q())}</Text>
      <View style={{ gap: 3 }}>
        <Text style={type.label}>
          {plural(q().titles, "{n} title was not found", "{n} titles were not found")}
        </Text>
        <Text style={[type.meta, { userSelect: "text" }]}>
          {[plural(q().files, "{n} file", "{n} files"), q().folder ?? ""].filter(Boolean)
            .join("  ·  ")}
        </Text>
      </View>
      {q().code === "library_folder_unavailable" ? null : (
        <Text style={type.meta}>
          {t(
            "If they are gone, Heya only hides the titles. Plays, marks, ratings and playlists stay.",
          )}
        </Text>
      )}
      <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
        <Button
          primary
          small
          id={"look-again-" + q().id}
          icon="search"
          label={busy() === "look_again" ? t("Starting…") : t("Look again")}
          about={q().library}
          disabled={!!busy()}
          press={() => void answer("look_again")}
        />
        {q().code === "library_folder_unavailable" ? null : (
          <Button
            small
            id={"gone-" + q().id}
            label={busy() === "gone" ? t("Looking once more…") : t("They are gone")}
            about={q().library}
            disabled={!!busy()}
            press={() => void answer("gone")}
          />
        )}
      </View>
    </View>
  );
}

const kinds: Record<CleanUpPart["kinds"][number]["kind"], string> = {
  seek_previews: "Trickplay",
  loudness_curves: later("Loudness of songs"),
  converted_subtitles: later("Converted subtitles"),
  scan_reports: later("Old scan reports"),
  beside_media: later("Beside your media files, which Heya leaves alone"),
};

/** What Heya leaves alone stands last. */
const kindsOf = (part: CleanUpPart) => [
  ...part.kinds.filter((k) => k.kind !== "beside_media"),
  ...part.kinds.filter((k) => k.kind === "beside_media"),
];

const names: Record<CleanUpPart["id"], string> = {
  missing_files: later("Missing files"),
  unused_data: later("Unused data"),
  optimize_database: later("Optimize database"),
  trash: later("Trash"),
};

/** What the button of a part would free, or what is in it. */
function content(part: CleanUpPart) {
  const { titles, files, bytes: size } = part;
  switch (part.id) {
    case "missing_files":
      return titles
        ? plural(titles, "{n} title is gone from your disks", "{n} titles are gone from your disks")
        : files
        ? plural(
          files,
          "{n} file is gone, and its title has another one",
          "{n} files are gone, and their titles have others",
        )
        : t("Nothing is missing");
    case "unused_data":
      return size == null
        ? t("Not counted yet")
        : size
        ? t("{size} that no title needs", { size: bytes(size) })
        : t("Nothing is unused");
    case "optimize_database":
      return size == null ? "" : t("The database takes {size}", { size: bytes(size) });
    case "trash":
      return files
        ? plural(files, "{size} in {n} file", "{size} in {n} files", { size: bytes(size ?? 0) })
        : t("The trash is empty");
  }
}

/** What the part does, and what stays safe. */
function about(part: CleanUpPart, days: number) {
  switch (part.id) {
    case "missing_files":
      return sentences(
        days
          ? plural(
            days,
            "Heya removes them from the library after {n} day.",
            "Heya removes them from the library after {n} days.",
          )
          : t("Heya keeps them in the library until you remove them."),
        t("Plays, marks, ratings and playlists stay, and are back when the files are."),
      );
    case "unused_data":
      return t(
        "Pictures, loudness and subtitles that Heya made for files that are gone. Heya counts them at night, and you delete them.",
      );
    case "optimize_database":
      return t(
        "Keeps lists and searches fast. At night, it waits until no scan runs and nobody plays.",
      );
    case "trash":
      return t(
        "Files that you moved there. Heya never deletes them by itself. The trash is at the end of the Libraries page.",
      );
  }
}

/** "Last time yesterday: 12 titles removed." */
function lastRun(part: CleanUpPart) {
  if (part.running) return t("Running now");
  const done = part.last_result;
  if (!part.last_run_at || !done) return part.id === "trash" ? "" : t("Not run yet");
  const at = { day: day(part.last_run_at) };
  if (done.failed) return t("Last time: {day}. It failed.", at);
  if (part.id === "missing_files" && done.titles) {
    return plural(
      done.titles,
      "Last time: {day}, {n} title removed.",
      "Last time: {day}, {n} titles removed.",
      at,
    );
  }
  if (part.id === "optimize_database" && part.size_before && part.size_after) {
    if (part.size_after < part.size_before) {
      return t("Last time: {day}, from {before} to {after}.", {
        ...at,
        before: bytes(part.size_before),
        after: bytes(part.size_after),
      });
    }
  } else if (done.bytes_freed) {
    return t("Last time: {day}, {size} freed.", { ...at, size: bytes(done.bytes_freed) });
  }
  return t("Last time: {day}.", at);
}

function PartRow(p: {
  part: () => CleanUpPart;
  days: number;
  busy: string;
  /** All of it runs, so no part can start. */
  running: boolean;
  start: () => void;
}) {
  const part = p.part;
  const empty = () =>
    part().id === "missing_files" || part().id === "trash" ? !part().files : !part().bytes;
  const label = () => {
    if (p.busy === part().id) return t("Starting…");
    if (part().running) return t("Running…");
    switch (part().id) {
      case "missing_files":
        return t("Remove…");
      case "unused_data":
        return t("Delete…");
      case "optimize_database":
        return t("Optimize");
      case "trash":
        return t("Open the trash");
    }
  };
  return (
    <View
      testID={"clean-up-" + part().id}
      style={{
        flexDirection: narrow() ? "column" : "row",
        alignItems: narrow() ? "stretch" : "center",
        gap: narrow() ? 12 : 24,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }}
    >
      <View style={{ flex: narrow() ? undefined : 1, minWidth: 0, gap: 5 }}>
        <View style={[row, { columnGap: 12, rowGap: 3, flexWrap: "wrap" }]}>
          <Text role="header" style={[type.title, { fontSize: 16 }]}>{said(names[part().id])}</Text>
          <Text style={[type.label, { color: empty() ? ink.muted : ink.accent }]}>
            {content(part())}
          </Text>
        </View>
        <Text style={[type.meta, { lineHeight: 19 }]}>{about(part(), p.days)}</Text>
        {part().kinds.length
          ? (
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {kindsOf(part()).map((k) =>
                t("{what}: {size}", { what: said(kinds[k.kind]) ?? k.kind, size: bytes(k.bytes) })
              ).join("  ·  ")}
            </Text>
          )
          : null}
        {lastRun(part())
          ? (
            <Text
              style={[type.meta, {
                fontSize: 12,
                color: part().last_result?.failed && !part().running ? ink.poor : ink.muted,
              }]}
            >
              {lastRun(part())}
            </Text>
          )
          : null}
      </View>
      <View style={row}>
        <Button
          small
          id={"clean-up-start-" + part().id}
          label={label()}
          about={said(names[part().id])}
          disabled={empty() || (part().id !== "trash" &&
            (!!p.busy || p.running || part().running))}
          press={p.start}
        />
      </View>
    </View>
  );
}

function Parts(p: { state: Live<CleanUp>; say: Say }) {
  const { state, say } = p;
  const busy = signal("");
  const confirm = confirmation();
  const c = () => state.data()!;
  async function start(part: "all" | Exclude<CleanUpPart["id"], "trash">) {
    if (untracked(busy)) return;
    busy.set(part);
    say.clear();
    try {
      await startCleanUp(part);
      say.say(t("Heya started. This page shows when it is done."));
    } catch (e) {
      say.say(refusal(e), "poor");
    } finally {
      busy.set("");
      await state.refresh();
    }
  }
  function press({ id, titles, files, bytes: size }: CleanUpPart) {
    if (id === "trash") return openSection("Settings", "Libraries");
    if (id === "optimize_database") return void start(id);
    confirm.ask(
      id === "missing_files"
        ? {
          title: titles
            ? plural(
              titles,
              "Remove {n} missing title from the library?",
              "Remove {n} missing titles from the library?",
            )
            : plural(
              files ?? 0,
              "Remove {n} missing file from the library?",
              "Remove {n} missing files from the library?",
            ),
          text: t(
            "Heya does not wait for the days you set. No media file is touched. Plays, marks, ratings and playlists stay, and are back when the files are.",
          ),
          action: t("Remove"),
          run: () => start(id),
        }
        : {
          title: plural(
            files ?? 0,
            "Delete {n} unused file ({size})?",
            "Delete {n} unused files ({size})?",
            { size: bytes(size ?? 0) },
          ),
          text: t(
            "Heya made it for files that are gone, and makes it again if they return. No media file is touched.",
          ),
          action: t("Delete"),
          run: () => start(id),
        },
    );
  }
  return (
    <>
      <View style={[row, { gap: 16, flexWrap: "wrap" }]}>
        <Text testID="clean-up-summary" style={[type.body, { flex: 1, minWidth: 240 }]}>
          {summary(c())}
        </Text>
        <Button
          primary
          id="clean-up-now"
          label={c().running
            ? t("Cleaning up…")
            : busy() === "all"
            ? t("Starting…")
            : t("Clean up now")}
          disabled={!!busy() || c().running}
          press={() => void start("all")}
        />
      </View>
      <View testID="clean-up-parts" style={{ borderTopWidth: 1, borderColor: ink.rule }}>
        <Each of={c().parts} key={(part) => part.id}>
          {(part) => (
            <PartRow
              part={part}
              days={c().missing_days}
              busy={busy()}
              running={c().running}
              start={() => press(untracked(part))}
            />
          )}
        </Each>
      </View>
      <Days state={state} say={say} />
      {confirm.view()}
    </>
  );
}

function Days(p: { state: Live<CleanUp>; say: Say }) {
  const days = () => p.state.data()!.missing_days;
  const busy = signal(false);
  async function choose(next: number) {
    if (untracked(busy) || next === untracked(days)) return;
    busy.set(true);
    p.say.clear();
    try {
      await keepMissing(next);
      p.say.say(
        next
          ? plural(
            next,
            "Saved. A missing file stays in the library for {n} day.",
            "Saved. A missing file stays in the library for {n} days.",
          )
          : t("Saved. A missing file stays in the library until you remove it."),
      );
    } catch (e) {
      p.say.say(refusal(e), "poor");
    } finally {
      busy.set(false);
      await p.state.refresh();
    }
  }
  return (
    <View testID="clean-up-days" style={{ gap: 9 }}>
      <Choices
        id="missing-days"
        label={t("Remove missing files from the library after")}
        items={steps([0, 7, 30, 90], days()).map((n) => ({
          id: String(n),
          label: n
            ? plural(n, "{n} day", "{n} days")
            : tx("missing files are never removed", "Never"),
        }))}
        value={String(days())}
        choose={(id) => void choose(Number(id))}
      />
      <Text style={type.meta}>
        {t("Days on which a disk was away do not count.")}
      </Text>
    </View>
  );
}

/** Dashboard: what Heya asks, in one line for each question. */
export const questionText = (q: CleanUpQuestion) =>
  q.code === "library_folder_unavailable" ? cause(q) : sentences(
    cause(q),
    plural(q.titles, "{n} title was not found.", "{n} titles were not found."),
  );

export function CleanUpPanel() {
  const say = outcome();
  const state = live(readCleanUp, onNews);
  const questions = live(cleanUpQuestions, onNews);
  /** A server before this page. */
  const old = () => state.error()?.status === 404;
  const refresh = async () => {
    await Promise.all([questions.refresh(), state.refresh()]);
  };
  return (
    <Panel wide gap={24}>
      {old()
        ? (
          <Notice
            id="clean-up-old"
            tone="quiet"
            text={t("This server cannot clean up yet. Update it first.")}
          />
        )
        : <Pending live={state} id="clean-up" what={t("the clean-up")} />}
      <Freshness live={state} id="clean-up" />
      {!old() && questions.error() && state.data()
        ? <Pending live={questions} id="clean-up-questions" what={t("the questions")} />
        : null}
      {say.view("clean-up-outcome")}
      <Each of={questions.data() ?? []} key={(q) => q.id}>
        {(q) => <Question question={q} say={say} refresh={refresh} />}
      </Each>
      {state.data() ? <Parts state={state} say={say} /> : null}
    </Panel>
  );
}

// The trash: what a removal would move, shown first, and the removals that can be put back.
import { cleanup, computed, List, Scroll, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import * as trash from "../../api/trash";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { bytes } from "../../library";
import { ink, rounding, row, slab, type } from "../../theme";
import { count, named, when } from "./format";
import { facts } from "./matchParts";
import { deletedOf, DeleteTrash } from "./DeleteTrash";
import { confirmation, Fold, More, narrow, Notice, outcome, Part } from "./parts";

function refusal(e: unknown) {
  const { code } = failure(e);
  if (code === "list_changed") {
    return t(
      "The files have changed since you opened this. Nothing was moved. Look at them again.",
    );
  }
  if (code === "trash_unavailable") {
    return t(
      "The server cannot move files here now. It must be able to write in the library folder.",
    );
  }
  return describe(e);
}
/** What became of the files, and why some stayed. */
export function outcomeOf(done: trash.TrashResult, back = false) {
  const moved = back
    ? plural(done.files, "Put {n} file back.", "Put {n} files back.")
    : plural(done.files, "Moved {n} file to the trash.", "Moved {n} files to the trash.");
  if (!done.failed.length) return moved;
  return facts([
    moved,
    plural(done.failed.length, "{n} file stayed: {reason}", "{n} files stayed: {reason}", {
      reason: fromServer(done.failed[0].reason),
    }),
  ]);
}

/** Asks before titles leave the library, with every file that goes along. */
export function MoveToTrash(p: {
  items: string[];
  close: () => void;
  done: (result: trash.TrashResult) => void;
}) {
  const items = untracked(() => p.items);
  const seen = signal<trash.TrashPreview | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  async function look() {
    try {
      const plan = await trash.previewTrash(items);
      if (alive) seen.set(plan);
    } catch (e) {
      if (alive) error.set(refusal(e));
    }
  }
  void look();
  const used = (title: trash.TrashPreview["titles"][number]) =>
    title.plays + title.loved + title.playlists > 0;
  /** What somebody uses comes first. */
  const titles = computed(() => {
    const all = seen()?.titles ?? [];
    return [...all.filter(used), ...all.filter((x) => !used(x))];
  });
  const inUse = () => titles().filter(used).length;
  const blocked = () => seen()?.blocked ?? [];
  const ready = () => !!seen()?.count && !blocked().length;
  async function move() {
    const plan = untracked(seen);
    if (!plan || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const result = await trash.moveToTrash(items, plan);
      if (alive) p.done(result);
    } catch (e) {
      if (!alive) return;
      error.set(refusal(e));
      if (failure(e).code === "list_changed") {
        seen.set(undefined);
        await look();
      }
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      label={t("Move to the trash")}
      title={seen()
        ? plural(seen()!.count, "Move {n} file to the trash?", "Move {n} files to the trash?")
        : t("Move to the trash")}
      eyebrow={seen() ? bytes(seen()!.size_bytes) : undefined}
      closeId="trash-close"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={720}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
        <Text testID="trash-about" style={[type.body, { color: ink.text }]}>
          {t(
            "A title without another file leaves the library. The files stay on the disk, in the folder {folder} of their library folder. This frees no room until you delete them for good under Libraries.",
            { folder: seen()?.folder ?? ".heya-trash" },
          )}
        </Text>
        <Text style={type.body}>
          {t(
            "You can put them back under Libraries. Plays, loved marks and playlists come back too.",
          )}
        </Text>
        {!seen() && !error() ? <Text style={type.meta}>{t("Looking at the files…")}</Text> : null}
        {inUse()
          ? (
            <Notice
              id="trash-used"
              tone="fair"
              text={plural(
                inUse(),
                "{n} title was played, loved or put in a playlist. It stands first.",
                "{n} titles were played, loved or put in a playlist. They stand first.",
              )}
            />
          )
          : null}
        <Each of={blocked()} key={(b) => b.library_path_id}>
          {(b) => (
            <Notice
              id="trash-blocked"
              tone="poor"
              text={t("The server cannot move files here: {reason}", {
                reason: fromServer(b().reason),
              })}
            />
          )}
        </Each>
        {seen() && !seen()!.count
          ? <Text style={type.meta}>{t("None of these has a file that can be moved.")}</Text>
          : null}
        <List
          each={titles()}
          viewport="parent"
          keyExtractor={(x) => x.id}
          estimatedItemSize={48}
        >
          {(x) => (
            <View testID={"trash-title-" + x().id} style={{ gap: 2, paddingVertical: 6 }}>
              <Text style={[type.label, { numberOfLines: 1 }]}>{x().title}</Text>
              <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
                {facts([
                  named(x().kind),
                  x().plays ? plural(x().plays, "played {n} time", "played {n} times") : "",
                  x().loved ? plural(x().loved, "loved by {n} person", "loved by {n} people") : "",
                  x().playlists ? plural(x().playlists, "in {n} playlist", "in {n} playlists") : "",
                  x().stays ? t("another file stays, so it can still be played") : "",
                ])}
              </Text>
            </View>
          )}
        </List>
        {seen()?.count
          ? (
            <Fold
              id="trash-files"
              title={plural(seen()!.count, "{n} file", "{n} files")}
              about={t("With the subtitles, pictures and details that go along.")}
            >
              <List
                each={seen()!.files}
                viewport="parent"
                keyExtractor={(f) => f.id}
                estimatedItemSize={36}
              >
                {(f) => (
                  <View style={[row, { gap: 14, minHeight: 36 }]}>
                    <Text
                      style={[type.meta, {
                        flex: 1,
                        fontSize: 12,
                        numberOfLines: 2,
                        userSelect: "text",
                      }]}
                    >
                      {f().path}
                    </Text>
                    <Text style={[type.meta, { fontSize: 12 }]}>{bytes(f().size_bytes)}</Text>
                  </View>
                )}
              </List>
            </Fold>
          )
          : null}
      </Scroll>
      <View style={{ gap: 12, padding: 20, borderTopWidth: 1, borderColor: ink.rule }}>
        {error() ? <Notice id="trash-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="trash-cancel"
            quiet
            label={t("Cancel")}
            disabled={busy()}
            press={() => p.close()}
          />
          <Button
            id="trash-move"
            primary
            label={busy() ? t("Moving…") : t("Move to the trash")}
            disabled={busy() || !ready()}
            press={() => void move()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** The removals, newest first. Nothing shows while the trash is empty. */
export function TrashPanel(p: { changed: () => void }) {
  const state = live(() => trash.removals(), onNews, () => "trash");
  const extra = signal<trash.TrashRemoval[]>([]);
  const more = signal(false);
  const paging = signal(false);
  const working = signal("");
  const deleting = signal<trash.DeleteChoice | undefined>(undefined);
  const say = outcome();
  const confirm = confirmation();
  const all = computed(() => {
    const first = state.data() ?? [];
    const known = new Set(first.map((r) => r.id));
    return [...first, ...extra().filter((r) => !known.has(r.id))];
  });
  const some = computed(() => all().length > 0);
  const further = () => extra().length ? more() : all().length >= trash.removalPage;
  async function next() {
    if (untracked(paging)) return;
    paging.set(true);
    try {
      const page = await trash.removals(untracked(all).length);
      extra.update((rows) => [...rows, ...page]);
      more.set(page.length >= trash.removalPage);
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      paging.set(false);
    }
  }
  const back = (removal: trash.TrashRemoval) =>
    confirm.ask({
      title: plural(removal.files, "Put {n} file back?", "Put {n} files back?"),
      text: t(
        "The files go back to their old places and the titles return to the library. A file whose place is taken stays in the trash.",
      ),
      action: t("Put back"),
      cancel: t("Cancel"),
      run: async () => {
        working.set(removal.id);
        try {
          const done = await trash.putBack(removal.id);
          say.say(outcomeOf(done, true), done.failed.length ? "poor" : "good");
        } catch (e) {
          say.say(refusal(e), "poor");
        } finally {
          working.set("");
        }
        extra.set([]);
        await state.refresh();
        p.changed();
      },
    });
  return (
    <>
      {say.view("trash-result")}
      {some()
        ? (
          <Part id="trash" title={t("Trash")}>
            <Text style={type.meta}>
              {t(
                "Files that left the library. They still take room. Heya never deletes them by itself.",
              )}
            </Text>
            {all().some((r) => r.old) || further()
              ? (
                <View style={row}>
                  <Button
                    small
                    id="delete-old"
                    label={t("Delete everything older than 30 days…")}
                    disabled={!!working()}
                    press={() => deleting.set({ older_than_days: 30 })}
                  />
                </View>
              )
              : null}
            <Each of={all()} key={(r) => r.id}>
              {(r) => (
                <View
                  testID={"trash-" + r().id}
                  style={{
                    flexDirection: narrow() ? "column" : "row",
                    alignItems: narrow() ? "stretch" : "center",
                    gap: 14,
                    padding: 14,
                    ...rounding.button,
                    backgroundColor: ink.surface,
                    ...slab(),
                  }}
                >
                  <View style={{ flex: narrow() ? undefined : 1, minWidth: 0, gap: 4 }}>
                    <Text style={type.label}>
                      {facts([
                        plural(r().files, "{n} file", "{n} files"),
                        bytes(r().size_bytes),
                      ])}
                    </Text>
                    <Text style={[type.meta, { fontSize: 12 }]}>
                      {facts([
                        when(r().removed_at),
                        r().removed_by ?? "",
                        r().old ? t("older than 30 days") : "",
                      ])}
                    </Text>
                    <Text
                      style={[type.meta, { fontSize: 12, numberOfLines: 4, userSelect: "text" }]}
                    >
                      {[
                        ...r().examples.slice(0, 3),
                        ...(r().files > 3 && r().examples.length >= 3
                          ? [t("and {n} more", { n: count(r().files - 3) })]
                          : []),
                      ].join("\n")}
                    </Text>
                    <Text
                      style={[type.meta, { fontSize: 12, numberOfLines: 3, userSelect: "text" }]}
                    >
                      {r().folders.join("\n")}
                    </Text>
                  </View>
                  <Button
                    small
                    quiet
                    id={"delete-" + r().id}
                    label={t("Delete for good…")}
                    about={r().examples[0]}
                    disabled={!!working()}
                    press={() => deleting.set({ removals: [untracked(r).id] })}
                  />
                  <Button
                    small
                    id={"put-back-" + r().id}
                    icon="restart"
                    label={working() === r().id ? t("Putting back…") : t("Put back")}
                    about={r().examples[0]}
                    disabled={!!working()}
                    press={() => back(untracked(r))}
                  />
                </View>
              )}
            </Each>
            {further()
              ? (
                <More
                  id="trash-more"
                  more
                  busy={paging()}
                  label={t("Show more")}
                  press={() => void next()}
                />
              )
              : null}
          </Part>
        )
        : null}
      {confirm.view()}
      {deleting()
        ? (
          <DeleteTrash
            choice={deleting()!}
            close={() => deleting.set(undefined)}
            done={(result) => {
              deleting.set(undefined);
              say.say(deletedOf(result), result.failed.length ? "poor" : "good");
              extra.set([]);
              void state.refresh();
              p.changed();
            }}
          />
        )
        : null}
    </>
  );
}

// Deletes files of the trash for good: first every file, then a second question.
import { cleanup, List, Scroll, signal, Text, untracked, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { describe, failure } from "../../api/client";
import * as trash from "../../api/trash";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { bytes } from "../../library";
import { ink, row, type } from "../../theme";
import { Notice } from "./parts";

function refusal(e: unknown) {
  const { code, status } = failure(e);
  if (code === "list_changed") {
    return t(
      "The files have changed since you opened this. Nothing was deleted. Look at them again.",
    );
  }
  if (code === "trash_unavailable") {
    return t(
      "The server cannot delete files here now. It must be able to write in the library folder.",
    );
  }
  if (status === 404 || status === 405) return t("This needs a newer Heya server.");
  return describe(e);
}
/** What went, and why some files stayed. */
export function deletedOf(done: trash.TrashDeleted) {
  const gone = plural(
    done.files,
    "Deleted {n} file for good. {size} is free again.",
    "Deleted {n} files for good. {size} is free again.",
    { size: bytes(done.size_bytes) },
  );
  if (!done.failed.length) return gone;
  return sentences(
    gone,
    plural(done.failed.length, "{n} file stayed: {reason}", "{n} files stayed: {reason}", {
      reason: fromServer(done.failed[0].reason),
    }),
  );
}

export function DeleteTrash(p: {
  choice: trash.DeleteChoice;
  close: () => void;
  done: (result: trash.TrashDeleted) => void;
}) {
  const choice = untracked(() => p.choice);
  const seen = signal<trash.TrashDeletePreview | undefined>(undefined);
  /** The second question is open. */
  const sure = signal(false);
  /** The last button stands where the first one stood: a double click must not press both. */
  const armed = signal(false);
  let arming: ReturnType<typeof setTimeout> | undefined;
  const ask = () => {
    armed.set(false);
    sure.set(true);
    clearTimeout(arming);
    arming = setTimeout(() => armed.set(true), 1000);
  };
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
    clearTimeout(arming);
  });
  async function look() {
    try {
      const plan = await trash.previewDelete(choice);
      if (alive) seen.set(plan);
    } catch (e) {
      if (alive) error.set(refusal(e));
    }
  }
  void look();
  async function remove() {
    const plan = untracked(seen);
    if (!plan?.count || !untracked(sure) || !untracked(armed) || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const result = await trash.deleteForGood(plan);
      if (alive) p.done(result);
    } catch (e) {
      if (!alive) return;
      error.set(refusal(e));
      // Other files than the ones shown need a new look, and a new answer.
      sure.set(false);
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
      label={t("Delete for good")}
      title={seen()?.count
        ? plural(seen()!.count, "Delete {n} file for good?", "Delete {n} files for good?")
        : t("Delete for good")}
      eyebrow={seen()?.count ? bytes(seen()!.size_bytes) : undefined}
      closeId="delete-close"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={720}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 18 }}>
        <Text testID="delete-about" style={[type.body, { color: ink.text }]}>
          {t(
            "These files leave the disk, and Heya cannot bring them back. Plays, loved marks and playlists of the titles stay.",
          )}
        </Text>
        {!seen() && !error() ? <Text style={type.meta}>{t("Looking at the files…")}</Text> : null}
        {seen() && !seen()!.count
          ? <Text testID="delete-none" style={type.meta}>{t("There is nothing to delete.")}</Text>
          : null}
        <List
          each={seen()?.files ?? []}
          viewport="parent"
          keyExtractor={(f) => f.removal_id + f.library_path_id + f.path}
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
      </Scroll>
      <View style={{ gap: 12, padding: 20, borderTopWidth: 1, borderColor: ink.rule }}>
        {error() ? <Notice id="delete-error" tone="poor" text={error()} /> : null}
        {sure() && seen()
          ? (
            <Notice
              id="delete-sure"
              tone="poor"
              text={plural(
                seen()!.count,
                "{n} file with {size} is deleted from the disk. This cannot be undone.",
                "{n} files with {size} are deleted from the disk. This cannot be undone.",
                { size: bytes(seen()!.size_bytes) },
              )}
            />
          )
          : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="delete-cancel"
            quiet
            label={t("Cancel")}
            disabled={busy()}
            press={() => p.close()}
          />
          {sure()
            ? (
              <Button
                id="delete-yes"
                primary
                label={busy() ? t("Deleting…") : t("Yes, delete them")}
                disabled={busy() || !armed()}
                press={() => void remove()}
              />
            )
            : (
              <Button
                id="delete-next"
                label={t("Delete for good…")}
                disabled={!seen()?.count}
                press={ask}
              />
            )}
        </View>
      </View>
    </Modal>
  );
}

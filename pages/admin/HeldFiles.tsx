// Files that a scan did not find any more. They stay in the library until somebody confirms.
import { computed, List, signal, Text, untracked, View } from "nsh";
import { later, plural, said, t } from "../../i18n";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { live, whileWork } from "../../api/live";
import { Button } from "../../components/Controls";
import { Retry } from "../../components/Retry";
import { ink, rounding, row, slab, type } from "../../theme";
import { count, when } from "./format";
import { confirmation, More, narrow, Notice, outcome } from "./parts";

const pageSize = 100;
type Held = Awaited<ReturnType<typeof admin.heldFiles>>;

const why: Record<string, string> = {
  over_limit: later("Many files were gone at once."),
  folder_empty: later("Its folder is empty."),
};
const split = (path: string) => {
  const at = path.lastIndexOf("/");
  return { folder: at > 0 ? path.slice(0, at) : "", file: path.slice(at + 1) };
};
function refusal(e: unknown) {
  const { code, status } = failure(e);
  if (code === "scan_active") return t("A scan is running. Try again when it is done.");
  if (code === "list_changed") {
    return t("The list has changed since you opened it. Nothing was marked. Look at it again.");
  }
  if (code === "library_folder_unavailable" || status === 503) {
    return t(
      "The server could not read the storage again, so it stopped. It marks a file only after it has looked for it.",
    );
  }
  return describe(e);
}

export function HeldFiles(p: { library: string; name: string; changed: () => void }) {
  const id = untracked(() => p.library);
  const state = live(
    () => admin.heldFiles(id, { limit: pageSize }),
    whileWork(60_000),
    () => "held files " + id,
  );
  const extra = signal<Held["files"]>([]);
  const open = signal(false);
  const paging = signal(false);
  const problem = signal("");
  const result = outcome();
  const confirm = confirmation();
  const total = () => state.data()?.total ?? 0;
  const some = computed(() => total() > 0);
  const files = computed(() => {
    const first = state.data()?.files ?? [];
    const known = new Set(first.map((f) => f.path));
    return [...first, ...extra().filter((f) => !known.has(f.path))];
  });
  const folders = () => state.data()?.folders ?? [];
  async function next() {
    if (untracked(paging)) return;
    paging.set(true);
    problem.set("");
    try {
      const page = await admin.heldFiles(id, {
        limit: pageSize,
        offset: untracked(files).length,
      });
      extra.update((all) => [...all, ...page.files]);
    } catch (e) {
      problem.set(describe(e));
    } finally {
      paging.set(false);
    }
  }
  function mark() {
    const seen = untracked(state.data);
    if (!seen?.total || !seen.as_of) return;
    const { as_of, total } = seen;
    confirm.ask({
      title: plural(total, "Mark {n} file as missing?", "Mark {n} files as missing?"),
      text: plural(
        total,
        "Heya looks for this file of {untracked} once more and marks only what is not there. No file is deleted, on the NAS or on a disk. A title without any file left cannot be played until its file is back.",
        "Heya looks for these files of {untracked} once more and marks only what is not there. No file is deleted, on the NAS or on a disk. A title without any file left cannot be played until its file is back.",
        { untracked: untracked(() => p.name) },
      ),
      action: t("Mark as missing"),
      run: async () => {
        try {
          const done = await admin.confirmHeldFiles(id, { as_of, total });
          result.say(
            done.found
              ? plural(
                done.marked,
                "{n} file is marked as missing. {found} found again.",
                "{n} files are marked as missing. {found} found again.",
                { found: plural(done.found, "{n} file was", "{n} files were") },
              )
              : plural(
                done.marked,
                "{n} file is marked as missing.",
                "{n} files are marked as missing.",
              ),
          );
        } catch (e) {
          result.say(refusal(e), "poor");
        }
        extra.set([]);
        await state.refresh();
        p.changed();
      },
    });
  }
  return (
    <>
      {result.view("held-result")}
      {some()
        ? (
          <View style={{ gap: 12 }}>
            <View style={[row, { gap: 12, flexWrap: "wrap", minHeight: 40 }]}>
              <Text testID="held-files" style={[type.body, { flex: 1, minWidth: 220 }]}>
                {plural(
                  total(),
                  "{n} file was not found. Heya changes nothing until you confirm it.",
                  "{n} files were not found. Heya changes nothing until you confirm it.",
                )}
              </Text>
              <Button
                small
                quiet
                id="held-show"
                label={open() ? t("Hide them") : t("Show them")}
                press={() => open.update((on) => !on)}
              />
            </View>
            {open()
              ? (
                <View
                  testID="held-list"
                  style={{
                    gap: 12,
                    padding: 14,
                    backgroundColor: ink.surface,
                    ...slab(),
                    ...rounding.button,
                  }}
                >
                  <View style={[row, { gap: 12, flexWrap: "wrap", minHeight: 40 }]}>
                    <Text style={[type.meta, { flex: 1, minWidth: 220, userSelect: "text" }]}>
                      {folders().slice(0, 8).map((f) => f.folder + " " + count(f.files))
                        .join("  ·  ") +
                        (folders().length > 8
                          ? ("  ·  " +
                            plural(
                              folders().length - 8,
                              "and {n} more folder",
                              "and {n} more folders",
                            ))
                          : "")}
                    </Text>
                    <Button small id="held-mark" label={t("Mark as missing")} press={mark} />
                  </View>
                  <List
                    each={files()}
                    viewport="parent"
                    keyExtractor={(f) => f.path}
                    estimatedItemSize={52}
                  >
                    {(f) => (
                      <View
                        style={{
                          flexDirection: narrow() ? "column" : "row",
                          gap: narrow() ? 2 : 14,
                          minHeight: 52,
                          paddingVertical: 6,
                        }}
                      >
                        <View style={{ flex: narrow() ? undefined : 1, minWidth: 0, gap: 2 }}>
                          <Text style={[type.label, { numberOfLines: 1, userSelect: "text" }]}>
                            {split(f().path).file}
                          </Text>
                          <Text
                            style={[type.meta, {
                              fontSize: 12,
                              numberOfLines: 2,
                              userSelect: "text",
                            }]}
                          >
                            {[split(f().path).folder, said(why[f().reason])].filter(Boolean)
                              .join("  ·  ")}
                          </Text>
                        </View>
                        <Text style={[type.meta, { fontSize: 12 }]}>
                          {t("since {foundAt}", { foundAt: when(f().found_at) })}
                        </Text>
                      </View>
                    )}
                  </List>
                  {problem()
                    ? (
                      <Notice
                        tone="poor"
                        text={problem()}
                        action={<Retry small label={t("Retry")} press={() => void next()} />}
                      />
                    )
                    : null}
                  {files().length < total()
                    ? (
                      <More
                        id="held-more"
                        more
                        busy={paging()}
                        label={t("Show more of {total}", { total: count(total()) })}
                        press={() => void next()}
                      />
                    )
                    : null}
                </View>
              )
              : null}
          </View>
        )
        : null}
      {confirm.view()}
    </>
  );
}

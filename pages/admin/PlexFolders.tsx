// How a Plex server names the folders of the libraries here. Heya finds most by itself.
import { readLabel } from "./Smb";
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { libraries } from "../../api/admin";
import {
  plexReason,
  type PlexRoot,
  plexRoots,
  type PlexServer,
  setPlexRoots,
} from "../../api/imports";
import { live } from "../../api/live";
import { Button, Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { center, curve, ink, rounding, row, type } from "../../theme";
import { Sheet } from "../../components/Sheet";
import { Field, Notice, Pending } from "./parts";

export function PlexFolders(p: { server: PlexServer; close: () => void }) {
  const { id, name } = untracked(() => p.server);
  const state = live(() => plexRoots(id));
  const here = live(() => libraries());
  const adding = signal(false);
  const remote = signal("");
  const local = signal("");
  const busy = signal(false);
  const error = signal("");
  const none = computed(() => state.data()?.length === 0);
  const paths = () =>
    (here.data() ?? []).flatMap((l) =>
      l.paths.map((path) => ({ id: path.id, library: l.name, path: readLabel(path) }))
    );
  /** Sends every folder entered by hand; the server keeps those it found itself. */
  async function save(
    change: (byHand: PlexRoot[]) => { remote_root: string; library_path_id: string }[],
  ) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const now = untracked(state.data) ?? [];
      state.set(
        await setPlexRoots(
          id,
          change(now.filter((r) => r.by_hand)).map(({ remote_root, library_path_id }) => ({
            remote_root,
            library_path_id,
          })),
        ),
      );
      adding.set(false);
      remote.set("");
      local.set("");
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      busy.set(false);
    }
  }
  function add() {
    const typed = untracked(remote).trim();
    // Plex on Windows names its folders with a drive.
    const root = typed.replace(/(?<=.)[/\\]+$/, "");
    if (!/^(\/|[A-Za-z]:|\\\\)/.test(root)) {
      return error.set(t("Enter the whole folder as Plex names it, such as /data/music."));
    }
    const library_path_id = untracked(local);
    if (!library_path_id) return error.set(t("Choose the same folder in Heya."));
    void save((all) => [
      ...all.filter((r) => r.remote_root !== root),
      { remote_root: root, library_path_id },
    ]);
  }
  const line = (r: () => PlexRoot) => (
    <View
      testID={"plex-root-" + r().remote_root}
      style={[row, {
        gap: 12,
        minHeight: 56,
        paddingVertical: 8,
        flexWrap: "wrap",
        borderBottomWidth: 1,
        borderColor: ink.rule,
      }]}
    >
      <View style={{ flex: 1, minWidth: 220, gap: 3 }}>
        <Text style={type.label}>{r().remote_root}</Text>
        <Text style={type.meta}>
          {t("is {path}  ·  {library}", { path: r().path, library: r().library })}
        </Text>
        {r().example
          ? (
            <Text style={[type.meta, { numberOfLines: 2 }]}>
              {t("For example, {local}", { local: r().example!.local })}
            </Text>
          )
          : null}
      </View>
      <Text style={type.meta}>
        {r().by_hand
          ? t("Entered by hand")
          : plural(r().agreed, "{n} files agree", "{n} files agree")}
      </Text>
      {r().by_hand
        ? (
          <Button
            small
            quiet
            label={t("Remove")}
            id={"plex-root-remove-" + r().remote_root}
            about={r().remote_root}
            disabled={busy()}
            press={() => {
              const gone = untracked(r).remote_root;
              void save((all) => all.filter((x) => x.remote_root !== gone));
            }}
          />
        )
        : null}
    </View>
  );
  const form = () => (
    <View style={{ gap: 14 }}>
      <Field
        id="plex-root-remote"
        label={t("Folder in Plex")}
        placeholder="/data/music"
        autoComplete="off"
        value={remote()}
        change={(v) => remote.set(v)}
      />
      <View style={{ gap: 6 }}>
        <Text style={type.meta}>{t("The same folder in Heya")}</Text>
        <Pending live={here} id="plex-root-paths" what={t("your libraries")} />
        <Each of={paths()} key={(x) => x.id}>
          {(x) => (
            <Tap
              id={"plex-root-path-" + x().id}
              label={x().library + ", " + x().path}
              selected={local() === x().id}
              press={() => local.set(untracked(x).id)}
              hover={{ backgroundColor: ink.raised }}
              style={[row, {
                gap: 12,
                minHeight: 44,
                paddingHorizontal: 10,
                ...rounding.button,
              }]}
            >
              <View
                style={[center, {
                  width: 18,
                  height: 18,
                  borderRadius: 9,
                  borderCurve: curve(),
                  borderWidth: 1,
                  borderColor: local() === x().id ? ink.accent : ink.muted,
                }]}
              >
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: local() === x().id ? ink.accent : ink.clear,
                  }}
                />
              </View>
              <Text style={type.label}>{x().library}</Text>
              <Text style={[type.meta, { flex: 1, numberOfLines: 1 }]}>{x().path}</Text>
            </Tap>
          )}
        </Each>
      </View>
    </View>
  );
  return (
    <Modal
      tall
      width={720}
      label={t("Folders of {name}", { name })}
      title={t("Folders")}
      eyebrow={capitals(name)}
      closeId="close-plex-folders"
      close={p.close}
      unsaved={() => untracked(adding) && !!untracked(remote).trim()}
    >
      <Sheet
        actions={adding()
          ? (
            <>
              <Button
                quiet
                id="plex-root-cancel"
                label={t("Cancel")}
                disabled={busy()}
                press={() => {
                  adding.set(false);
                  error.set("");
                }}
              />
              <Button
                primary
                id="plex-root-save"
                label={busy() ? t("Saving…") : t("Save")}
                disabled={busy()}
                press={add}
              />
            </>
          )
          : (
            <Button
              id="plex-root-add"
              label={t("Add a folder")}
              disabled={!state.data()}
              press={() => adding.set(true)}
            />
          )}
      >
        <Text style={type.body}>
          {t(
            "Heya finds a song by its file. For that it must know which folder in Plex is which folder here. It learns this from the first import. Add a folder by hand when songs stay missing.",
          )}
        </Text>
        {error() ? <Notice id="plex-root-error" tone="poor" text={error()} /> : null}
        {adding() ? form() : (
          <View>
            <Pending live={state} id="plex-roots" what={t("the folders")} />
            {none() ? <Text style={type.meta}>{t("No folders are known yet.")}</Text> : null}
            <Each of={state.data() ?? []} key={(r) => r.remote_root}>{(r) => line(r)}</Each>
          </View>
        )}
      </Sheet>
    </Modal>
  );
}

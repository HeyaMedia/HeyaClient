// A playlist that syncs with Plex: when it last did, what is missing, what waits, and writing back.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../i18n";
import {
  confirmWrite,
  decideLink,
  endLink,
  linkCode,
  linkReason,
  linkRows,
  type PlexLink,
  plexWrites,
  previewOriginal,
  previewWrite,
  putOriginalBack,
  readLink,
  runLink,
  stopWriting,
  type WritePlan,
} from "../api/imports";
import { failure } from "../api/client";
import { live } from "../api/live";
import { when } from "../pages/admin/format";
import { Notice, Pending } from "../pages/admin/parts";
import { ImportRows } from "../pages/settings/ImportRows";
import { Sheet } from "./Sheet";
import { type Playlist, playlistSection } from "../api/playlists";
import { row, type } from "../theme";
import { Button } from "./Controls";
import { Modal } from "./Modal";
import { PlexChanges, unchanged } from "./PlexWriting";
import { notify } from "./Toast";

const songs = (n: number) => plural(n, "{n} song", "{n} songs");
type Kind = "write" | "back";

export function PlexPlaylist(p: { list: Playlist; close: () => void }) {
  const { id, name } = untracked(() => p.list);
  const state = live(() => readLink(id));
  const busy = signal("");
  const error = signal("");
  // A change to Plex that is shown and not confirmed yet.
  const plan = signal<{ kind: Kind; plan: WritePlan } | null>(null);
  const planned = computed(() => plan()?.kind ?? "");
  // The titles of a removal that waits, for the token they belong to.
  const removal = signal<{ token: string; plan?: WritePlan; error?: string }>({ token: "" });
  const link = () => state.data() ?? null;
  const linked = computed(() => !!link());
  const writes = computed(() => link()?.direction === "both");
  const waits = computed(() => link()?.waiting?.token ?? "");
  // A write stopped halfway, and Plex changed since: nobody can finish it.
  const stuck = computed(() => link()?.waiting?.reason === "remote_changed");
  const kept = computed(() => link()?.original_at ?? "");
  const titles = computed(() => removal().token === waits() ? removal().plan : undefined);
  // The question is only answered for exactly the titles that are shown.
  const same = computed(() => stuck() || !writes() || titles()?.token === waits());

  async function readTitles(token: string) {
    let next: ReturnType<typeof removal>;
    try {
      next = { token, plan: await previewWrite(id) };
    } catch (e) {
      next = { token, error: linkReason(e) };
    }
    if (untracked(waits) === token) removal.set(next);
  }
  effect(() => {
    const token = writes() && !stuck() ? waits() : "";
    if (token) void readTitles(token);
  });

  async function run(what: string, work: () => Promise<PlexLink | null>) {
    if (untracked(busy)) return false;
    busy.set(what);
    error.set("");
    try {
      state.set(await work());
      await playlistSection.load();
      return true;
    } catch (e) {
      const reason = linkReason(e);
      // The other side moved on, or the answer got lost: show what it is now.
      await state.refresh();
      error.set(reason);
      return false;
    } finally {
      busy.set("");
    }
  }
  const read = (kind: Kind) => kind === "write" ? previewWrite(id) : previewOriginal(id);
  async function look(kind: Kind) {
    if (untracked(busy)) return;
    busy.set("look-" + kind);
    error.set("");
    try {
      plan.set({ kind, plan: await read(kind) });
    } catch (e) {
      error.set(linkReason(e));
    } finally {
      busy.set("");
    }
  }
  async function confirm() {
    const shown = untracked(plan);
    if (!shown || untracked(busy)) return;
    const { kind } = shown;
    busy.set("confirm");
    error.set("");
    try {
      const { token } = shown.plan;
      state.set(await (kind === "write" ? confirmWrite(id, token) : putOriginalBack(id, token)));
      plan.set(null);
      notify(
        kind === "write"
          ? t("Heya now writes your changes to {name} to Plex.", { name })
          : t("{name} is back in Plex as it was. Heya no longer writes to it.", { name }),
        { tone: "good" },
      );
      await playlistSection.load();
    } catch (e) {
      const changed = failure(e).code === "changed";
      let reason = linkReason(e);
      if (changed) {
        try {
          plan.set({ kind, plan: await read(kind) });
          reason = t("The playlist changed in the meantime. This is what would change now.");
        } catch (again) {
          plan.set(null);
          reason = linkReason(again);
        }
      } else {
        plan.set(null);
        await state.refresh();
      }
      error.set(reason);
    } finally {
      busy.set("");
    }
  }
  async function stop() {
    if (untracked(busy)) return;
    busy.set("stop");
    error.set("");
    try {
      await endLink(id);
      notify(t("{name} no longer syncs with Plex.", { name }), { tone: "good" });
      p.close();
    } catch (e) {
      error.set(linkReason(e));
    } finally {
      busy.set("");
    }
  }
  const question = () => {
    const w = link()?.waiting;
    if (!w) return "";
    if (w.reason === "remote_changed") {
      return t(
        "A write to Plex stopped halfway, and the playlist was changed in Plex since. Plex may have only some of your changes. Heya cannot finish the write.",
      );
    }
    if (w.reason === "empty_answer") {
      return t("The playlist is suddenly empty in Plex. Empty it here too? It has {entries}.", {
        entries: songs(w.entries),
      });
    }
    if (writes()) {
      const item = titles();
      if (!item) {
        return t("{removed} would be removed. Heya waits for your answer.", {
          removed: songs(w.removed),
        });
      }
      const parts = [
        item.remove.length
          ? t("{remove} from the playlist in Plex", { remove: songs(item.remove.length) })
          : "",
        item.here_removed
          ? t("{hereRemoved} from the playlist here", { hereRemoved: songs(item.here_removed) })
          : "",
      ].filter(Boolean).join(" " + t("and") + " ");
      return parts
        ? t("Remove {parts}? If you keep them, Heya stops writing to Plex.", { parts })
        : t("The playlist changed in the meantime.");
    }
    return (w.added
      ? plural(
        w.removed,
        "Plex now has {removed} fewer and {added} more. Remove it here too? The playlist has {entries}.",
        "Plex now has {removed} fewer and {added} more. Remove them here too? The playlist has {entries}.",
        { removed: songs(w.removed), added: songs(w.added), entries: songs(w.entries) },
      )
      : plural(
        w.removed,
        "Plex now has {removed} fewer. Remove it here too? The playlist has {entries}.",
        "Plex now has {removed} fewer. Remove them here too? The playlist has {entries}.",
        { removed: songs(w.removed), entries: songs(w.entries) },
      ));
  };
  async function decide(accept: boolean) {
    const written = untracked(writes);
    const gaveUp = untracked(stuck);
    const done = await run(
      accept ? "accept" : "keep",
      () => decideLink(id, untracked(waits), accept),
    );
    if (done && gaveUp) {
      notify(t("Heya no longer writes {name} to Plex.", { name }), { tone: "good" });
    } else if (done && written && !accept) {
      notify(t("Nothing was removed. Heya no longer writes {name} to Plex.", { name }), {
        tone: "good",
      });
    }
  }
  const actions = () => (
    <>
      <Button
        id="plex-link-stop"
        label={t("Stop syncing")}
        disabled={!!busy()}
        press={() => void stop()}
      />
      <Button
        id="plex-link-run"
        primary={!waits()}
        label={busy() === "run" ? (writes() ? t("Syncing…") : t("Reading…")) : t("Check now")}
        disabled={!!busy()}
        press={() => void run("run", () => runLink(id))}
      />
    </>
  );
  const planActions = () => (
    <>
      <Button
        id="plex-plan-cancel"
        label={t("Cancel")}
        disabled={!!busy()}
        press={() => {
          error.set("");
          plan.set(null);
        }}
      />
      <Button
        primary
        id="plex-plan-confirm"
        label={busy() === "confirm"
          ? t("Writing to Plex…")
          : planned() === "back"
          ? t("Put back")
          : plan() && unchanged(plan()!.plan)
          ? t("Turn on writing")
          : t("Turn on and write")}
        disabled={!!busy()}
        press={() => void confirm()}
      />
    </>
  );
  // One thing the reader can do about Plex, with what it means.
  const choice = (c: { id: string; about: () => string; label: () => string; run: () => void }) => (
    <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
      <Text style={[type.meta, { flex: 1, minWidth: 220, lineHeight: 19 }]}>{c.about()}</Text>
      <Button small id={c.id} label={c.label()} disabled={!!busy()} press={c.run} />
    </View>
  );
  return (
    <Modal
      tall
      width={760}
      label={t("Sync with Plex")}
      title={name}
      eyebrow={capitals(t("Sync with plex"))}
      closeId="close-plex-playlist"
      close={p.close}
    >
      <Sheet actions={planned() ? planActions() : linked() ? actions() : null}>
        {state.at()
          ? null
          : <Pending live={state} id="plex-link" what={t("the connection to Plex")} />}
        {state.at() && !linked()
          ? <Text style={type.body}>{t("This playlist does not sync with Plex.")}</Text>
          : null}
        {error() ? <Notice id="plex-link-error" tone="poor" text={error()} /> : null}
        {planned()
          ? (
            <View style={{ gap: 18 }}>
              <Text style={type.body}>
                {planned() === "back"
                  ? t(
                    "Plex gets the playlist back as it was on {kept}. Heya then stops writing to it. The playlist here stays as it is.",
                    { kept: when(kept()) },
                  )
                  : t(
                    "Songs that you add, remove or move here will change in Plex too, starting with the changes below. Heya first keeps the Plex playlist as it is now, so you can put it back.",
                  )}
              </Text>
              {plan() ? <PlexChanges plan={plan()!.plan} back={planned() === "back"} /> : null}
            </View>
          )
          : null}
        {linked() && !planned()
          ? (
            <View style={{ gap: 14 }}>
              <Text style={type.body}>
                {link()?.generated
                  ? t("This is a copy of a smart playlist as it was when Heya read it.")
                  : writes()
                  ? t(
                    "Changes go both ways: what changes in Plex changes here, and your changes here are written to Plex.",
                  )
                  : t("Songs that change in Plex change here. Nothing is written to Plex.")}
              </Text>
              <Text style={type.meta}>
                {link()?.synced_at
                  ? t("Last synced {syncedAt}", { syncedAt: when(link()!.synced_at) })
                  : t("Not synced yet")}
              </Text>
              {link()?.error && !stuck()
                ? (
                  <Notice
                    id="plex-link-problem"
                    tone="fair"
                    text={linkCode(link()!.error) || t("The last sync stopped. Check again.")}
                  />
                )
                : null}
              {waits()
                ? (
                  <Notice
                    id="plex-link-waits"
                    tone="fair"
                    text={question()}
                    action={
                      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                        <Button
                          small
                          id="plex-link-keep"
                          label={stuck()
                            ? t("Stop writing")
                            : writes()
                            ? t("Keep them, stop writing")
                            : t("Keep mine")}
                          disabled={!!busy()}
                          press={() => void decide(false)}
                        />
                        {stuck() ? null : (
                          <Button
                            small
                            id="plex-link-accept"
                            label={busy() === "accept"
                              ? t("Removing…")
                              : writes()
                              ? t("Remove them")
                              : t("Remove here too")}
                            disabled={!!busy() || !same()}
                            press={() => void decide(true)}
                          />
                        )}
                      </View>
                    }
                  />
                )
                : null}
              {writes() && waits() && !stuck()
                ? titles()
                  ? same() ? <PlexChanges plan={titles()!} /> : (
                    <Text style={type.body}>
                      {t(
                        "The playlist changed since Heya asked. Press Check now to see the new numbers.",
                      )}
                    </Text>
                  )
                  : removal().token === waits() && removal().error
                  ? (
                    <Notice
                      id="plex-titles-error"
                      tone="poor"
                      text={t("Could not read which songs. {error}", { error: removal().error! })}
                      action={
                        <Button
                          small
                          id="plex-titles-retry"
                          label={t("Retry")}
                          press={() => void readTitles(untracked(waits))}
                        />
                      }
                    />
                  )
                  : <Text style={type.meta}>{t("Reading which songs…")}</Text>
                : null}
              {link()?.generated || waits() ? null : writes()
                ? choice({
                  id: "plex-write-stop",
                  about: () =>
                    t("Heya writes your changes here to Plex every hour, and when you press Check now."),
                  label: () => busy() === "write-stop" ? t("Stopping…") : t("Stop writing"),
                  run: () => void run("write-stop", () => stopWriting(id)),
                })
                : !plexWrites()
                ? (
                  <Text style={type.meta}>
                    {t("Writing your changes back to Plex comes later.")}
                  </Text>
                )
                : choice({
                  id: "plex-write-look",
                  about: () =>
                    t("Also write your changes to Plex. You see first what would change there."),
                  label: () => busy() === "look-write" ? t("Reading Plex…") : t("Show changes"),
                  run: () => void look("write"),
                })}
              {kept() && !waits()
                ? choice({
                  id: "plex-back-look",
                  about: () =>
                    t(
                      "Heya keeps the Plex playlist as it was on {kept}, before it first wrote to it.",
                      { kept: when(kept()) },
                    ),
                  label: () => busy() === "look-back" ? t("Reading Plex…") : t("Put back…"),
                  run: () => void look("back"),
                })
                : null}
            </View>
          )
          : null}
        {linked() && !planned()
          ? (
            <ImportRows
              source={linkRows(id)}
              counts={link()!}
              changed={() => {
                void state.refresh();
                void playlistSection.load();
              }}
            />
          )
          : null}
      </Sheet>
    </Modal>
  );
}

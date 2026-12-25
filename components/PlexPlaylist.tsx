// A playlist that takes its songs from Plex: when it last did, what is missing, and what waits.
import { computed, signal, Text, untracked, View } from "nsh";
import {
  decideLink,
  endLink,
  linkRows,
  plexCode,
  type PlexLink,
  plexReason,
  readLink,
  runLink,
} from "../api/imports";
import { failure } from "../api/client";
import { live } from "../api/live";
import { when } from "../pages/admin/format";
import { Notice, Pending } from "../pages/admin/parts";
import { ImportRows } from "../pages/settings/ImportRows";
import { Sheet } from "../pages/settings/Plex";
import { type Playlist, playlistSection } from "../store";
import { type } from "../theme";
import { Button } from "./Controls";
import { Modal } from "./Modal";
import { notify } from "./Toast";

const songs = (n: number) => n.toLocaleString("en") + (n === 1 ? " song" : " songs");

export function PlexPlaylist(p: { list: Playlist; close: () => void }) {
  const { id, name } = untracked(() => p.list);
  const state = live(() => readLink(id));
  const busy = signal("");
  const error = signal("");
  const link = () => state.data() ?? null;
  const linked = computed(() => !!link());
  const waits = computed(() => link()?.waiting?.token ?? "");
  async function run(what: string, work: () => Promise<PlexLink | null>) {
    if (untracked(busy)) return;
    busy.set(what);
    error.set("");
    try {
      state.set(await work());
      await playlistSection.load();
    } catch (e) {
      // The other side moved on: show what it is now, and ask again.
      if (failure(e).code === "changed") await state.refresh();
      error.set(plexReason(e));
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
      notify(name + " no longer takes changes from Plex.", { tone: "good" });
      p.close();
    } catch (e) {
      error.set(plexReason(e));
    } finally {
      busy.set("");
    }
  }
  const question = () => {
    const w = link()?.waiting;
    if (!w) return "";
    return w.reason === "empty_answer"
      ? "The playlist is suddenly empty in Plex. Empty it here too? It has " + songs(w.entries) +
        "."
      : "Plex now has " + songs(w.removed) + " fewer" +
        (w.added ? " and " + songs(w.added) + " more" : "") + ". Remove " +
        (w.removed === 1 ? "it" : "them") + " here too? The playlist has " + songs(w.entries) +
        ".";
  };
  const decide = (accept: boolean) =>
    void run(accept ? "accept" : "keep", () => decideLink(id, untracked(waits), accept));
  return (
    <Modal
      tall
      width={760}
      label="Changes from Plex"
      title={name}
      eyebrow="CHANGES FROM PLEX"
      closeId="close-plex-playlist"
      close={p.close}
    >
      <Sheet
        actions={linked()
          ? (
            <>
              <Button
                id="plex-link-stop"
                label="Stop taking changes"
                disabled={!!busy()}
                press={() => void stop()}
              />
              <Button
                id="plex-link-run"
                primary={!waits()}
                label={busy() === "run" ? "Reading…" : "Check now"}
                disabled={!!busy()}
                press={() => void run("run", () => runLink(id))}
              />
            </>
          )
          : null}
      >
        {state.at() ? null : <Pending live={state} id="plex-link" what="the connection to Plex" />}
        {state.at() && !linked()
          ? <Text style={type.body}>This playlist does not take changes from Plex.</Text>
          : null}
        {linked()
          ? (
            <View style={{ gap: 14 }}>
              <Text style={type.body}>
                {link()?.generated
                  ? "This is a copy of a smart playlist as it was when Heya read it."
                  : "Songs that change in Plex change here. Nothing is written to Plex."}
              </Text>
              <Text style={type.meta}>
                {link()?.synced_at ? "Last read " + when(link()!.synced_at) : "Not read yet"}
              </Text>
              {link()?.error
                ? (
                  <Notice
                    id="plex-link-problem"
                    tone="fair"
                    text={plexCode(link()!.error) || "The last reading stopped. Check again."}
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
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Button
                          small
                          id="plex-link-keep"
                          label="Keep mine"
                          disabled={!!busy()}
                          press={() => decide(false)}
                        />
                        <Button
                          small
                          id="plex-link-accept"
                          label="Remove here too"
                          disabled={!!busy()}
                          press={() => decide(true)}
                        />
                      </View>
                    }
                  />
                )
                : null}
            </View>
          )
          : null}
        {error() ? <Notice id="plex-link-error" tone="poor" text={error()} /> : null}
        {linked()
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

// A playlist's description and tags, and the same playlist on ListenBrainz.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, t } from "../i18n";
import { failure } from "../api/client";
import { live } from "../api/live";
import {
  importRemote,
  type PlaylistSync,
  readSync,
  type RemotePlaylist,
  remotePlaylists,
  startSync,
  stopSync,
  syncNow,
} from "../api/playlistSync";
import { Field, Notice, Pending } from "../pages/admin/parts";
import { when } from "../pages/admin/format";
import { openSection } from "../store";
import { describePlaylist, type Playlist, playlistSection } from "../api/playlists";
import { ink, row, type } from "../theme";
import { Button } from "./Controls";
import { Modal } from "./Modal";
import { notify } from "./Toast";

const words = (text: string) => {
  const seen = new Set<string>();
  return text.split(",").map((item) => item.trim()).filter((item) => {
    const key = item.toLowerCase();
    return !!item && !seen.has(key) && !!seen.add(key);
  });
};

export function DescribePlaylist(p: { list: Playlist; close: () => void }) {
  const before = untracked(() => p.list);
  const description = signal(before.description ?? "");
  const tags = signal((before.tags ?? []).join(", "));
  const busy = signal(false);
  const error = signal("");
  async function save() {
    if (untracked(busy)) return;
    const text = untracked(description).trim();
    const list = words(untracked(tags));
    if (text.length > 2000) return error.set(t("Keep the description under 2,000 characters."));
    if (list.length > 20 || list.some((item) => item.length > 40)) {
      return error.set(t("Use at most 20 tags of up to 40 characters each."));
    }
    busy.set(true);
    error.set("");
    const failed = await describePlaylist(before.id, text, list);
    busy.set(false);
    if (failed) return error.set(failed.text);
    p.close();
  }
  return (
    <Modal
      form
      label={t("Description and tags")}
      title={before.name}
      eyebrow={capitals(t("Description and tags"))}
      closeId="close-playlist-details"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Field
          id="playlist-description"
          label={t("Description")}
          lines={4}
          value={description()}
          change={(v) => description.set(v)}
        />
        <Field
          id="playlist-tags"
          label={t("Tags")}
          placeholder={t("For example, night, driving, 90s")}
          hint={t("Separate tags with commas. Search finds playlists by their tags.")}
          value={tags()}
          change={(v) => tags.set(v)}
          submit={() => void save()}
        />
        {error() ? <Notice id="playlist-details-error" tone="poor" text={error()} /> : null}
        <View style={[row, { justifyContent: "flex-end" }]}>
          <Button
            id="playlist-details-save"
            primary
            label={busy() ? t("Saving…") : t("Save")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

const reasons: Record<string, string> = {
  not_connected: later("Connect ListenBrainz first, in Settings › Import and export."),
  token_refused: later(
    "ListenBrainz refused the connection. Connect it again in Settings › Import and export.",
  ),
  remote_emptied: later(
    "The playlist is suddenly empty on ListenBrainz. Nothing was removed here. Sync again once it has songs, or stop syncing.",
  ),
  service_unavailable: later("ListenBrainz did not answer. Heya tries again later."),
};
const reason = (e: unknown) => {
  const f = failure(e);
  return said(reasons[f.code]) ?? f.message;
};

function Status(p: { sync: PlaylistSync }) {
  const notes = () =>
    [
      p.sync.synced_at
        ? t("Last synced {syncedAt}", { syncedAt: when(p.sync.synced_at) })
        : t("Not synced yet"),
      plural(p.sync.songs, "{n} song on both sides", "{n} songs on both sides"),
      p.sync.not_sent
        ? plural(
          p.sync.not_sent,
          "{n} without a MusicBrainz ID stay only here",
          "{n} without a MusicBrainz ID stay only here",
        )
        : "",
    ].filter(Boolean).join("  ·  ");
  return (
    <View style={{ gap: 14 }}>
      <Text style={type.body}>
        {p.sync.mode === "follow"
          ? t("This playlist follows one that ListenBrainz makes. It changes when theirs does.")
          : t("Changes on either side reach the other within a few minutes.")}
      </Text>
      <Text style={type.meta}>{notes()}</Text>
      {p.sync.error
        ? (
          <Notice
            id="playlist-sync-problem"
            tone="fair"
            text={said(reasons[p.sync.error]) ??
              t("The last sync stopped. Heya tries again later.")}
          />
        )
        : null}
      {p.sync.missing.length
        ? (
          <View style={{ gap: 6 }}>
            <Text style={[type.mono, { color: ink.accent }]}>
              {capitals(t("{missing} not in your library", { missing: p.sync.missing.length }))}
            </Text>
            <Each of={p.sync.missing.slice(0, 8)} key={(s) => s.recording_mbid}>
              {(s) => (
                <Text style={[type.meta, { numberOfLines: 1 }]}>
                  {s().title + "  ·  " + s().artist}
                </Text>
              )}
            </Each>
            {p.sync.missing.length > 8
              ? (
                <Text style={type.meta}>
                  {plural(p.sync.missing.length - 8, "and {n} more", "and {n} more")}
                </Text>
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
}

export function SyncPlaylist(p: { list: Playlist; close: () => void }) {
  const { id, name } = untracked(() => p.list);
  const state = live(() => readSync(id));
  const busy = signal("");
  const error = signal("");
  const linked = computed(() => state.data()?.sync ?? null);
  async function run(what: string, work: () => Promise<unknown>) {
    if (untracked(busy)) return;
    busy.set(what);
    error.set("");
    try {
      await work();
      await Promise.all([state.refresh(), playlistSection.load()]);
    } catch (e) {
      error.set(reason(e));
    } finally {
      busy.set("");
    }
  }
  return (
    <Modal
      label={t("Sync with ListenBrainz")}
      title={name}
      eyebrow={capitals(t("Sync with listenbrainz"))}
      closeId="close-playlist-sync"
      close={p.close}
    >
      <View style={{ gap: 18 }}>
        <Pending live={state} id="playlist-sync" what={t("the sync")} />
        {state.data()
          ? linked() ? <Status sync={linked()!} /> : (
            <Text style={type.body}>
              {t(
                "Makes a private playlist on your ListenBrainz profile and keeps the two the same: songs, order and name.",
              )}
            </Text>
          )
          : null}
        {error() ? <Notice id="playlist-sync-error" tone="poor" text={error()} /> : null}
        {state.data()
          ? (
            <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
              {linked()
                ? (
                  <>
                    <Button
                      quiet
                      label={t("Open on ListenBrainz")}
                      press={() => void openUrl(untracked(linked)!.url)}
                    />
                    <Button
                      id="playlist-sync-stop"
                      label={t("Stop syncing")}
                      disabled={!!busy()}
                      press={() => void run("stop", () => stopSync(id))}
                    />
                    <Button
                      id="playlist-sync-now"
                      primary
                      label={busy() === "now" ? t("Syncing…") : t("Sync now")}
                      disabled={!!busy()}
                      press={() => void run("now", () => syncNow(id))}
                    />
                  </>
                )
                : (
                  <Button
                    id="playlist-sync-start"
                    primary
                    label={busy() ? t("Starting…") : t("Start syncing")}
                    disabled={!!busy()}
                    press={() => void run("start", () => startSync(id))}
                  />
                )}
            </View>
          )
          : null}
      </View>
    </Modal>
  );
}

/** The account's playlists on ListenBrainz, and those it makes, to bring here. */
export function ImportFromListenBrainz(p: { close: () => void }) {
  const state = live(() => remotePlaylists());
  const busy = signal("");
  const error = signal("");
  async function add(list: RemotePlaylist) {
    if (untracked(busy)) return;
    busy.set(list.remote_id);
    error.set("");
    try {
      await importRemote(list.remote_id);
      await Promise.all([state.refresh(), playlistSection.load()]);
      notify(t("Added {name}", { name: list.name }), { tone: "good" });
    } catch (e) {
      error.set(reason(e));
    } finally {
      busy.set("");
    }
  }
  const group = (title: string, about: string, items: RemotePlaylist[], action: string) => (
    <View style={{ gap: 8 }}>
      <Text style={[type.mono, { color: ink.accent }]}>{title}</Text>
      <Text style={type.meta}>{items.length ? about : t("Nothing here yet.")}</Text>
      <Each
        of={items}
        key={(l) =>
          l.remote_id}
      >
        {(l) => (
          <View style={[row, { gap: 12, minHeight: 44 }]}>
            <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>{l().name}</Text>
            {l().playlist_id ? <Text style={type.meta}>{t("Already here")}</Text> : (
              <Button
                small
                id={"remote-" + l().remote_id}
                label={busy() === l().remote_id ? t("Adding…") : action}
                disabled={!!busy()}
                press={() => void add(l())}
              />
            )}
          </View>
        )}
      </Each>
    </View>
  );
  const unconnected = () => failure(state.error()).code === "not_connected";
  return (
    <Modal
      label={t("Playlists on ListenBrainz")}
      title={t("Playlists on ListenBrainz")}
      closeId="close-remote-playlists"
      close={p.close}
    >
      <View style={{ gap: 20 }}>
        {state.error() && unconnected()
          ? (
            <View style={{ gap: 14, alignItems: "flex-start" }}>
              <Text style={type.body}>{t("Connect your ListenBrainz profile first.")}</Text>
              <Button
                label={t("Open settings")}
                press={() => {
                  p.close();
                  openSection("Settings", "Import and export");
                }}
              />
            </View>
          )
          : <Pending live={state} id="remote-playlists" what={t("your ListenBrainz playlists")} />}
        {state.data()
          ? (
            <>
              {group(
                capitals(t("Made for you")),
                t("Follow one, and it changes here when ListenBrainz makes a new edition."),
                state.data()!.generated,
                t("Follow"),
              )}
              {group(
                capitals(t("Your playlists")),
                t("Import one, and both sides stay the same from then on."),
                state.data()!.own,
                t("Import"),
              )}
            </>
          )
          : null}
        {error() ? <Notice id="remote-playlists-error" tone="poor" text={error()} /> : null}
      </View>
    </Modal>
  );
}

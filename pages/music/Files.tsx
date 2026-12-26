import { Clipboard, Picker } from "nsh";
import { plural, t } from "../../i18n";
import { describe, request, requestText, upload } from "../../api/client";
import { opId } from "../../api/profile";
import { saveDownload } from "../../components/download";
import { notify } from "../../components/Toast";
import { openPlaylist } from "../../store";
import { type Playlist, playlistSection } from "../../api/playlists";

const songs = (n: number) => plural(n, "{n} song", "{n} songs");

/** Saves a playlist as M3U8 in Downloads. A browser has no such folder, so it copies the text. */
export async function exportPlaylist(list: Playlist) {
  let text: string;
  try {
    text = await requestText("/v1/music/playlists/" + encodeURIComponent(list.id) + "/m3u8");
  } catch (e) {
    notify(t("Could not export {name}. {describe}", { name: list.name, describe: describe(e) }), {
      tone: "poor",
    });
    return;
  }
  const base = list.name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(0, 80)
    .trim() || t("Playlist");
  try {
    const name = await saveDownload(base, ".m3u8", text);
    notify(t("Saved {name} in Downloads", { name }), { tone: "good" });
  } catch {
    const copied = await Clipboard.writeText(text).catch(() => "failed");
    if (copied === "failed") {
      notify(t("Could not save {name}.", { name: list.name }), { tone: "poor" });
    } else notify(t("Copied {name} as M3U8 text", { name: list.name }));
  }
}

/** Gives a playlist a picture that the listener picks. */
export async function chooseCover(list: Playlist) {
  try {
    const [picked] = await Picker.pickFiles({
      maxSize: 15 * 1024 * 1024,
      filters: [{ name: t("Pictures"), extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (!picked) return;
    if (!picked.file) return notify(t("That picture is larger than 15 MB."), { tone: "fair" });
    await upload("/v1/playlists/" + encodeURIComponent(list.id) + "/cover", picked.file);
    await playlistSection.load();
  } catch (e) {
    notify(t("Could not change the cover. {describe}", { describe: describe(e) }), {
      tone: "poor",
    });
  }
}
export async function removeCover(list: Playlist) {
  try {
    await request("DELETE", "/v1/playlists/{id}/cover", { path: { id: list.id } });
    await playlistSection.load();
  } catch (e) {
    notify(t("Could not remove the cover. {describe}", { describe: describe(e) }), {
      tone: "poor",
    });
  }
}

/** Makes a playlist from an M3U file the listener picks, and opens it. */
export async function importPlaylist() {
  try {
    const [picked] = await Picker.pickFiles({
      maxSize: 1024 * 1024,
      filters: [{ name: t("Playlists"), extensions: ["m3u8", "m3u"] }],
    });
    if (!picked) return;
    if (!picked.file) return notify(t("That file is larger than 1 MB."), { tone: "fair" });
    const made = await request("POST", "/v1/music/playlists/import", {
      body: {
        op_id: opId(),
        name: picked.name.replace(/\.m3u8?$/i, "").trim() ||
          t("Playlist"),
        content: await picked.file.text(),
      },
    });
    const found = made.entries - made.unmatched.length;
    if (!made.playlist_id) {
      return notify(
        t("None of the {entries} is in your library.", { entries: songs(made.entries) }),
        {
          tone: "fair",
        },
      );
    }
    await playlistSection.load();
    openPlaylist(made.playlist_id);
    notify(
      made.unmatched.length
        ? t("Added {found} of {entries}. The rest are not in your library.", {
          found,
          entries: songs(made.entries),
        })
        : t("Added {found}", { found: songs(found) }),
      { tone: "good" },
    );
  } catch (e) {
    notify(t("Could not import the playlist. {describe}", { describe: describe(e) }), {
      tone: "poor",
    });
  }
}

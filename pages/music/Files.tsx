import { Clipboard, Picker, untracked } from "nsh";
import { exists, writeFile } from "fs/promises";
import { homedir } from "os";
import { describe, request, requestText, upload } from "../../api/client";
import { opId } from "../../api/profile";
import { notify } from "../../components/Toast";
import { newPlaylistName, openPlaylist, type Playlist, playlistSection } from "../../store";

const songs = (n: number) => n + (n === 1 ? " song" : " songs");

/** Saves a playlist as M3U8 in Downloads. A browser has no such folder, so it copies the text. */
export async function exportPlaylist(list: Playlist) {
  let text: string;
  try {
    text = await requestText("/v1/music/playlists/" + encodeURIComponent(list.id) + "/m3u8");
  } catch (e) {
    notify("Could not export " + list.name + ". " + describe(e), { tone: "poor" });
    return;
  }
  const base = list.name.replace(/[/\\:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").slice(0, 80)
    .trim() || "Playlist";
  try {
    const folder = homedir() + "/Downloads/";
    let name = base + ".m3u8";
    for (let n = 2; await exists(folder + name); n++) name = base + " " + n + ".m3u8";
    await writeFile(folder + name, text);
    notify("Saved " + name + " in Downloads", { tone: "good" });
  } catch {
    const copied = await Clipboard.writeText(text).catch(() => "failed");
    if (copied === "failed") notify("Could not save " + list.name + ".", { tone: "poor" });
    else notify("Copied " + list.name + " as M3U8 text");
  }
}

/** Gives a playlist a picture that the listener picks. */
export async function chooseCover(list: Playlist) {
  try {
    const [picked] = await Picker.pickFiles({
      maxSize: 15 * 1024 * 1024,
      filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    if (!picked) return;
    if (!picked.file) return notify("That picture is larger than 15 MB.", { tone: "fair" });
    await upload("/v1/playlists/" + encodeURIComponent(list.id) + "/cover", picked.file);
    await playlistSection.load();
  } catch (e) {
    notify("Could not change the cover. " + describe(e), { tone: "poor" });
  }
}
export async function removeCover(list: Playlist) {
  try {
    await request("DELETE", "/v1/playlists/{id}/cover", { path: { id: list.id } });
    await playlistSection.load();
  } catch (e) {
    notify("Could not remove the cover. " + describe(e), { tone: "poor" });
  }
}

/** Makes a playlist from an M3U file the listener picks, and opens it. */
export async function importPlaylist() {
  try {
    const [picked] = await Picker.pickFiles({
      maxSize: 1024 * 1024,
      filters: [{ name: "Playlists", extensions: ["m3u8", "m3u"] }],
    });
    if (!picked) return;
    if (!picked.file) return notify("That file is larger than 1 MB.", { tone: "fair" });
    const made = await request("POST", "/v1/music/playlists/import", {
      body: {
        op_id: opId(),
        name: picked.name.replace(/\.m3u8?$/i, "").trim() || untracked(newPlaylistName) ||
          "Playlist",
        content: await picked.file.text(),
      },
    });
    const found = made.entries - made.unmatched.length;
    if (!made.playlist_id) {
      return notify("None of the " + songs(made.entries) + " is in your library.", {
        tone: "fair",
      });
    }
    await playlistSection.load();
    openPlaylist(made.playlist_id);
    notify(
      made.unmatched.length
        ? "Added " + found + " of " + songs(made.entries) +
          ". The rest are not in your library."
        : "Added " + songs(found),
      { tone: "good" },
    );
  } catch (e) {
    notify("Could not import the playlist. " + describe(e), { tone: "poor" });
  }
}

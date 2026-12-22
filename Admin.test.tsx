import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "./fixtures/server";

type App = Awaited<ReturnType<typeof open>>;
const wide = { width: 1360, height: 890, platform: "macos" as const };
async function settings(app: App, page: string) {
  await app.press("id:settings");
  await app.press("id:side-" + page);
}
async function press(app: App, id: string) {
  await app.waitFor("id:" + id);
  await app.press("id:" + id);
}
const shown = (app: App, part: string) => app.texts().some((line) => line.includes(part));
const sent = (app: App, method: string, path: string) =>
  app.requests().filter((r) => r.method === method && r.url === origin + path).map((r) =>
    JSON.parse(r.body ?? "null")
  );
async function libraries() {
  const state = serverState();
  const app = await open("./App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Libraries");
  const shows = state.libraries.find((library) => library.name === "Shows");
  const local = shows?.paths.find((folder) => folder.storage === "local");
  const smb = shows?.paths.find((folder) => folder.storage === "smb");
  if (!shows || !local || !smb) throw new Error("Missing the mixed-storage Shows library");
  await app.waitFor("id:library-" + shows.id);
  return { app, state, shows, local, smb };
}

const adminLibraries = "/v1/admin/libraries";
const showsShare = { storage: "smb", host: "nas.local", port: 445, share: "media" } as const;

async function enterShare(app: App, field: string, folder: string) {
  await press(app, field + "-storage-smb");
  await app.type("id:" + field + "-host", showsShare.host);
  await app.type("id:" + field + "-share", showsShare.share);
  if (field === "new-library") await app.scroll("id:" + field + "-share", 600);
  await app.type("id:" + field + "-share-folder", folder);
  await press(app, field + "-sign-in-guest");
}

test("library pages and tabs restore in history, including scan options in Settings", async () => {
  const { app, shows } = await libraries();
  await press(app, "open-library-" + shows.id);
  await press(app, "library-tab-history");
  await press(app, "library-tab-history");
  await press(app, "library-tab-issues");
  await press(app, "back");
  expect(app.accessibility("id:library-tab-history")?.selected).toBe(true);
  await press(app, "back");
  expect(app.accessibility("id:library-tab-overview")?.selected).toBe(true);
  await press(app, "back");
  await app.waitFor("id:open-library-" + shows.id);
  await app.keyboard.press("enter");
  await app.waitFor("id:library-tab-overview");
  await press(app, "detail-rescan");
  expect(app.accessibility("id:library-tab-settings")?.selected).toBe(true);
  expect(app.shows("id:scan-reprobe")).toBe(true);
  expect(app.shows("id:library-name")).toBe(true);
  await press(app, "library-back-to-grid");
  await app.waitFor("id:open-library-" + shows.id);
  await press(app, "forward");
  await app.waitFor("id:library-tab-overview");
  await press(app, "forward");
  await app.waitFor("id:scan-start");
  expect(app.accessibility("id:library-tab-settings")?.selected).toBe(true);
});

test("an empty root list allows any absolute local folder", async () => {
  const state = serverState();
  state.roots = [];
  const app = await open("./App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Libraries");
  await press(app, "add-library");
  await app.type("id:new-library-name", "Unrestricted Films");
  await app.type("id:new-library-folder", "/new-media/films");
  await press(app, "add-library-save");
  await app.waitUntil(() =>
    state.libraries.some((library) => library.name === "Unrestricted Films")
  );
  expect(shown(app, "Allowed local folders")).toBe(false);
});

test("administration shows without a session and leads to the server settings", async () => {
  const app = await open("./App.tsx", { ...wide, network: {} });
  await settings(app, "Dashboard");
  expect(app.texts()).toContain("Connect to a server");
  await app.press("id:open-server");
  await app.waitFor("id:server-address");
  expect(app.requests()).toEqual([]);
});

test("settings: Home rows hide and move, and settings last across launches", async () => {
  const app = await open("./App.tsx", { ...wide, storage: { "heya.mode": "fixtures" } });
  await settings(app, "Home");
  await app.press("id:home-show-movies");
  await app.press("id:home-up-books");
  await app.press("id:side-Playback");
  await app.press("id:subtitle-size-Large");
  await app.press("id:Loudness normalization");
  await app.press("id:side-Reading");
  await app.press("id:paper-Sepia");
  await app.press("id:reading-larger");
  await app.press("id:tab-Home");
  expect(app.shows("id:movies")).toBe(false);
  const books = app.layout("id:books")!.y;
  const anime = app.layout("id:anime")!.y;
  expect(books).toBeLessThan(anime);
  // Wait for the debounced write of the last change, not the first snapshot.
  await app.waitUntil(() => JSON.parse(app.storage()["heya.settings"] ?? "{}").textSize === 20);
  const saved = JSON.parse(app.storage()["heya.settings"]);
  expect(saved.subtitleSize).toBe("Large");
  expect(saved.normalize).toBe(false);
  expect(saved.paperName).toBe("sepia");
  expect(saved.textSize).toBe(20);
  const again = await open("./App.tsx", {
    ...wide,
    storage: { "heya.mode": "fixtures", "heya.settings": app.storage()["heya.settings"] },
  });
  await again.waitUntil(() => !again.shows("id:movies"));
  await settings(again, "Reading");
  expect(again.texts()).toContain("20 pt");
  expect(again.accessibility("id:paper-Sepia")?.selected).toBe(true);
  expect(again.requests()).toEqual([]);
});

test("settings: the keyboard reference and this device", async () => {
  const app = await open("./App.tsx", wide);
  await settings(app, "Keyboard");
  // Shortcuts show as keycaps; each row names its keys for assistive technology.
  expect(app.accessibility("id:shortcut-Open the command palette")?.name).toBe(
    "Open the command palette: ⌘ K",
  );
  expect(app.accessibility("id:shortcut-Find")?.name).toContain("⌘ F");
  expect(app.texts()).toContain("⌘");
  expect(app.texts()).toContain("Statistics for nerds");
  await app.press("id:side-This device");
  await app.waitFor("id:reset-settings");
  expect(app.texts()).toContain("No connection");
  await app.press("id:reset-settings");
  await app.press("id:reset-settings-confirm");
  expect(app.shows("id:reset-settings")).toBe(true);
});

test("SMB sign-in belongs to an individual folder and can be kept, replaced, or cleared", async () => {
  const { app, state, shows, smb } = await libraries();
  const route = adminLibraries + "/" + shows.id + "/paths/" + smb.id;
  const storedPath = () =>
    state.libraries.find((library) => library.id === shows.id)?.paths.find(
      (folder) => folder.id === smb.id,
    );
  await press(app, "open-library-" + shows.id);
  await press(app, "library-tab-settings");
  await press(app, "edit-path-" + smb.id);
  expect(app.accessibility("id:library-path-sign-in-keep")?.selected).toBe(true);
  expect(app.value("id:library-path-password")).toBeNull();
  await press(app, "library-path-save");
  await app.waitFor("id:library-path-save", { state: "gone" });
  expect(storedPath()?.has_credentials).toBe(true);

  await press(app, "edit-path-" + smb.id);
  await press(app, "library-path-sign-in-credentials");
  expect(app.value("id:library-path-username")).toBe("");
  expect(app.value("id:library-path-password")).toBe("");
  await app.type("id:library-path-username", "new-user");
  await app.type("id:library-path-password", "new share secret");
  await press(app, "library-path-save");
  await app.waitFor("id:library-path-save", { state: "gone" });
  const updated = storedPath();
  if (!updated) throw new Error("Missing updated SMB path");
  expect(updated.has_credentials).toBe(true);
  expect("username" in updated).toBe(false);
  expect("password" in updated).toBe(false);
  expect(shown(app, "new share secret")).toBe(false);

  await press(app, "edit-path-" + smb.id);
  await press(app, "library-path-sign-in-guest");
  expect(shown(app, "clears this folder's stored sign-in")).toBe(true);
  await press(app, "library-path-save");
  await app.waitFor("id:library-path-save", { state: "gone" });
  await app.waitUntil(() => shown(app, "SMB guest"));
  expect(storedPath()?.has_credentials).toBe(false);
  const target = { ...showsShare, path: "TV Shows" };
  expect(sent(app, "PATCH", route)).toEqual([
    target,
    { ...target, username: "new-user", password: "new share secret" },
    { ...target, guest: true },
  ]);
});

test("library registration accepts local and SMB folders and reports SMB failures", async () => {
  const { app, state } = await libraries();
  await press(app, "add-library");
  await app.type("id:new-library-name", "Concerts");
  await press(app, "new-library-kind-music");
  await press(app, "new-library-storage-local");
  await app.clear("id:new-library-folder");
  await app.type("id:new-library-folder", "/srv/media/Concerts");
  await press(app, "new-library-add-folder");
  await app.scroll("id:new-library-folder", 600);
  const relativeFolder = "\\Music//Live Sets/";
  await enterShare(app, "new-library-path-2", relativeFolder);
  await press(app, "add-library-save");
  await app.waitUntil(() => shown(app, "Concerts"));
  expect(sent(app, "POST", adminLibraries)).toEqual([
    {
      name: "Concerts",
      kind: "music",
      paths: [
        { storage: "local", path: "/srv/media/Concerts" },
        { ...showsShare, path: relativeFolder, guest: true },
      ],
    },
  ]);
  const concerts = state.libraries.find((library) => library.name === "Concerts");
  expect(concerts?.paths.map(({ storage, path }) => ({ storage, path }))).toEqual([
    { storage: "local", path: "/srv/media/Concerts" },
    { storage: "smb", path: "Music/Live Sets" },
  ]);

  await press(app, "add-library");
  await app.type("id:new-library-name", "Lost");
  await enterShare(app, "new-library", "../Other");
  await press(app, "add-library-save");
  expect(shown(app, "Choose a folder inside the share.")).toBe(true);
  expect(sent(app, "POST", adminLibraries).length).toBe(1);
  await app.clear("id:new-library-share-folder");
  await app.type("id:new-library-share-folder", "Missing");
  await press(app, "add-library-save");
  await app.waitUntil(() => shown(app, "The SMB server could not find the share or folder."));
  await app.clear("id:new-library-host");
  await app.type("id:new-library-host", "offline.local");
  await app.clear("id:new-library-port");
  await app.type("id:new-library-port", "4450");
  await app.clear("id:new-library-share");
  await app.type("id:new-library-share", "backup");
  await app.clear("id:new-library-share-folder");
  await app.type("id:new-library-share-folder", "Films");
  await press(app, "add-library-save");
  await app.waitUntil(() => shown(app, "Heya could not reach the SMB server."));
  expect(sent(app, "POST", adminLibraries).length).toBe(3);
  expect(state.libraries.some((library) => library.name === "Lost")).toBe(false);
});

test("empty SMB folders can move or be removed, and an indexed folder keeps its location", async () => {
  const { app, state, shows, smb } = await libraries();
  const paths = adminLibraries + "/" + shows.id + "/paths";
  expect(app.accessibility("id:library-storage-" + shows.id)?.name).toBe("Local and SMB");
  await press(app, "open-library-" + shows.id);
  expect(shown(app, "smb://nas.local/media/TV Shows")).toBe(true);
  await press(app, "library-tab-settings");
  await press(app, "edit-path-" + smb.id);
  expect(app.value("id:library-path-share-folder")).toBe("TV Shows");
  await app.clear("id:library-path-share-folder");
  await app.type("id:library-path-share-folder", "Moved Shows");
  await press(app, "library-path-save");
  await app.waitUntil(() => shown(app, "The folder has indexed files or an unfinished scan."));
  expect(sent(app, "PATCH", paths + "/" + smb.id)).toEqual([
    { ...showsShare, path: "Moved Shows" },
  ]);
  await press(app, "close-library-path");
  await press(app, "remove-path-" + smb.id);
  await press(app, "confirm-action");
  await app.waitUntil(() => shown(app, "The folder has indexed files or an unfinished scan."));
  expect(sent(app, "DELETE", paths + "/" + smb.id)).toEqual([null]);
  expect(shown(app, "smb://nas.local/media/TV Shows")).toBe(true);

  await press(app, "library-add-path");
  await enterShare(app, "library-path", "Bonus Shows");
  await press(app, "library-path-save");
  await app.waitUntil(() => shown(app, "Folder added."));
  expect(sent(app, "POST", paths)).toEqual([{ ...showsShare, path: "Bonus Shows", guest: true }]);
  const currentPaths = () =>
    state.libraries.find((library) => library.id === shows.id)?.paths ?? [];
  const added = currentPaths().find((folder) => folder.path === "Bonus Shows");
  if (!added) throw new Error("Missing added SMB folder");
  const addedRoute = paths + "/" + added.id;
  await press(app, "edit-path-" + added.id);
  await app.clear("id:library-path-host");
  await app.type("id:library-path-host", "nas2.local");
  await press(app, "library-path-save");
  await app.waitUntil(() => shown(app, "smb://nas2.local/media/Bonus Shows"));
  expect(sent(app, "PATCH", addedRoute)).toEqual([
    { ...showsShare, host: "nas2.local", path: "Bonus Shows", guest: true },
  ]);
  expect(shown(app, "smb://nas.local/media/TV Shows")).toBe(true);
  await press(app, "remove-path-" + added.id);
  expect(shown(app, "Media files stay in place")).toBe(true);
  expect(sent(app, "DELETE", addedRoute)).toEqual([]);
  await press(app, "confirm-cancel");
  expect(sent(app, "DELETE", addedRoute)).toEqual([]);
  await press(app, "remove-path-" + added.id);
  await press(app, "confirm-action");
  await app.waitFor("id:remove-path-" + added.id, { state: "gone" });
  expect(sent(app, "DELETE", addedRoute)).toEqual([null]);
  expect(currentPaths().some((folder) => folder.id === smb.id)).toBe(true);
  expect(currentPaths().some((folder) => folder.id === added.id)).toBe(false);
});

test("library issues filter by the selected folder and send its UUID", async () => {
  const { app, shows, smb, local } = await libraries();
  await press(app, "open-library-" + shows.id);
  await press(app, "library-tab-issues");
  await app.waitUntil(() => shown(app, "Pilot.mkv") && shown(app, "Pilot.nfo"));
  await press(app, "issues-folder-" + smb.id);
  await app.waitUntil(() => shown(app, "Pilot.mkv") && !shown(app, "Pilot.nfo"));
  expect(shown(app, "File inspection failed")).toBe(true);
  await press(app, "issues-folder-" + local.id);
  await app.waitUntil(() => shown(app, "Pilot.nfo") && !shown(app, "Pilot.mkv"));
  const route = adminLibraries + "/" + shows.id + "/issues";
  const selected = app.requests().filter((request) => new URL(request.url).pathname === route)
    .map((request) => new URL(request.url).searchParams.get("library_path_id"));
  expect(selected).toEqual([null, smb.id, local.id]);
});

test("scan history renders the outcomes and counts for each attempt UUID", async () => {
  const { app, state } = await libraries();
  const films = state.libraries.find((library) => library.name === "Films");
  if (!films) throw new Error("Missing the Films library");
  const recent = state.scans.filter((scan) => scan.library_id === films.id);
  const active = recent.find((scan) => !scan.finished_at);
  const completed = recent.find((scan) => scan.outcome === "completed");
  const failed = recent.find((scan) => scan.outcome === "failed");
  if (!active || !completed || !failed) throw new Error("Missing seeded scan outcomes");
  await press(app, "open-library-" + films.id);
  await press(app, "library-tab-history");
  await app.waitFor("id:scan-attempt-" + completed.id);
  expect(app.accessibility("id:attempt-stage-" + active.id)?.name).toBe("Scanning");
  expect(app.accessibility("id:attempt-stage-" + completed.id)?.name).toBe("Completed");
  const result = "id:scan-attempt-" + completed.id;
  for (const pair of ["Added: 3", "Changed: 1", "Missing: 3", "Failed: 2"]) {
    expect(app.shows(result + " >> label:" + pair)).toBe(true);
  }
  await app.waitFor("id:attempt-stage-" + failed.id);
  expect(app.accessibility("id:attempt-stage-" + failed.id)?.name).toBe("Failed");
  expect(shown(app, "Library folder offline")).toBe(true);
});

test("a library needs one folder and can be removed after a confirmation", async () => {
  const { app, state } = await libraries();
  const archive = state.libraries.find((library) => library.name === "Archive");
  if (!archive) throw new Error("Missing the Archive library");
  expect(app.accessibility("id:library-storage-" + archive.id)?.name).toBe("SMB");
  await press(app, "open-library-" + archive.id);
  await press(app, "library-tab-settings");
  const route = adminLibraries + "/" + archive.id;
  const removeFolder = "id:remove-path-" + archive.paths[0].id;
  await app.waitFor(removeFolder);
  expect(app.enabled(removeFolder)).toBe(false);
  await app.scroll("id:library-detail-scroll", 1000);
  await press(app, "library-remove");
  expect(shown(app, "Media files stay in place")).toBe(true);
  expect(sent(app, "DELETE", route)).toEqual([]);
  await press(app, "confirm-action");
  await app.waitFor("id:library-" + archive.id, { state: "gone" });
  expect(sent(app, "DELETE", route)).toEqual([null]);
  expect(state.libraries.some((library) => library.id === archive.id)).toBe(false);
});

test("the dashboard names what needs attention and stops a stream after a confirmation", async () => {
  const state = serverState();
  const app = await open("./App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await app.waitFor("id:need-jobs");
  expect(shown(app, "4 jobs failed")).toBe(true);
  expect(shown(app, "/srv/media has only")).toBe(true);
  expect(app.accessibility("id:load-cpu")?.name).toContain("Processor");
  await press(app, "stop-playback-" + state.playback[0].id);
  expect(shown(app, "Stop “The Arrival” for viewer on Living room")).toBe(true);
  await app.press("label:Keep");
  await press(app, "need-disk-/srv/media");
  await app.waitFor("id:storage-disks");
  expect(shown(app, "Films")).toBe(true);
});

test("logs filter by level and text, open a line and page back", async () => {
  const app = await open("./App.tsx", {
    ...wide,
    network: network(serverState()),
    storage: signedInStorage,
  });
  await settings(app, "Logs");
  await app.waitFor("id:log-140");
  await press(app, "log-136");
  expect(shown(app, "heya::library::scan")).toBe(true);
  await press(app, "log-level-error");
  await app.wait(100);
  expect(app.shows("id:log-140")).toBe(false);
  expect(app.shows("id:log-136")).toBe(true);
  await press(app, "log-level-info");
  await app.type("id:log-search", "retried");
  await app.wait(400);
  expect(app.shows("id:log-138")).toBe(true);
  expect(app.shows("id:log-136")).toBe(false);
});

import { expect, open, test } from "nsh/test";
import {
  network,
  origin,
  ownCertificate,
  type ServerState,
  serverState,
  signedInStorage,
} from "../fixtures/server";
import { oneMovie, openSignedIn } from "../fixtures/signedIn";
import { cadence, cron, serverClock, timeOfDay, timing } from "../pages/admin/format";
import { openArea } from "./support/settings";
import { privateAddress } from "../api/network";
import { choose } from "./support/menu";

type App = Awaited<ReturnType<typeof open>>;
const wide = { width: 1360, height: 890, platform: "macos" as const };
async function settings(app: App, page: string) {
  await app.press("id:settings");
  await openArea(app, page);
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
type Shows = ServerState["libraries"][number];
/** `before` sets what the server has when the app starts: a later change it would tell. */
async function libraries(before?: (shows: Shows, smb: Shows["paths"][number]) => void) {
  const state = serverState();
  const shows = state.libraries.find((library) => library.name === "Shows");
  const local = shows?.paths.find((folder) => folder.storage === "local");
  const smb = shows?.paths.find((folder) => folder.storage === "smb");
  if (!shows || !local || !smb) throw new Error("Missing the mixed-storage Shows library");
  before?.(shows, smb);
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Libraries");
  await app.waitFor("id:library-" + shows.id);
  return { app, state, shows, local, smb };
}

const adminLibraries = "/v1/admin/libraries";
const cleanUp = "/v1/admin/clean-up";
const addresses = "/v1/admin/network/addresses";
const showsShare = { storage: "smb", host: "nas.local", port: 445, share: "media" } as const;

async function enterShare(app: App, field: string, folder: string) {
  await press(app, field + "-network");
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

test("the dashboard names the imports that run", async () => {
  const state = serverState();
  state.imports.push({
    source: "listenbrainz",
    username: "viewer",
    started_at: "2026-12-20T12:00:00Z",
    read: 1200,
    total: 5000,
    added: 900,
  }, {
    source: "plex_lists",
    username: "viewer",
    started_at: "2026-12-20T12:00:00Z",
    read: 3,
    total: 12,
    added: 2,
  });
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await app.waitFor("id:import-listenbrainz");
  expect(shown(app, "Import from ListenBrainz · viewer")).toBe(true);
  expect(shown(app, "Read 1,200 of 5,000 plays · 900 added")).toBe(true);
  expect(shown(app, "Read 3 of 12 playlists · 2 added")).toBe(true);
});

test("an empty root list allows any absolute local folder", async () => {
  const state = serverState();
  state.roots = [];
  const app = await open("../App.tsx", {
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
  const app = await open("../App.tsx", { ...wide, network: {} });
  await settings(app, "Dashboard");
  expect(app.texts()).toContain("Connect to a server");
  await app.press("id:open-server");
  await app.waitFor("id:server-address");
  expect(app.requests()).toEqual([]);
});

test("settings: Home rows hide and move, and settings last across launches", async () => {
  const account = oneMovie();
  const more = [["books", "book", "Weather"], ["anime", "anime", "Signals"]] as const;
  for (const [library_id, kind, title] of more) {
    account.libraries.push({ id: library_id, name: title, kind: library_id, roots: 1 });
    account.items.push(
      { ...account.items[0], id: library_id + "-1", library_id, kind, title },
    );
  }
  const app = await openSignedIn("../App.tsx", wide, account);
  await settings(app, "Home");
  await app.press("id:home-show-movies");
  await app.press("id:home-up-books");
  await app.press("id:side-Playback");
  await app.press("id:subtitle-size-Large");
  await app.press("id:settings-loudness-Off");
  await app.press("id:area-Reading");
  await app.press("id:paper-Sepia");
  await app.press("id:reading-larger");
  await app.press("id:tab-Home");
  await app.waitFor("id:books");
  await app.waitUntil(() => !app.shows("id:movies"));
  const books = app.layout("id:books")!.y;
  const anime = app.layout("id:anime")!.y;
  expect(books).toBeLessThan(anime);
  const saved = () => account.profile?.preferences ?? {};
  await app.waitUntil(() => saved().textSize === 20);
  expect(saved().subtitleSize).toBe("Large");
  expect(saved().normalize).toBe(false);
  expect(saved().paperName).toBe("sepia");
  const again = await openSignedIn("../App.tsx", wide, account);
  await again.waitFor("id:books");
  await again.waitUntil(() => !again.shows("id:movies"));
  await settings(again, "Reading");
  expect(again.texts()).toContain("20 pt");
  expect(again.accessibility("id:paper-Sepia")?.selected).toBe(true);
});

test("settings: the keyboard reference and this device", async () => {
  const app = await open("../App.tsx", wide);
  await settings(app, "Keyboard");
  // Shortcuts show as keycaps; each row names its keys for assistive technology.
  expect(app.accessibility("id:shortcut-Open the command palette")?.name).toBe(
    "Open the command palette: ⌘ K",
  );
  expect(app.accessibility("id:shortcut-Find")?.name).toContain("⌘ F");
  expect(app.texts()).toContain("⌘");
  expect(app.texts()).toContain("Statistics for nerds");
  await app.press("id:area-This device");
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
  await app.waitUntil(() => shown(app, "Read over SMB as a guest"));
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
  // Nobody has to know that a new library needs a scan.
  const scans = adminLibraries + "/" + concerts!.id + "/scans";
  await app.waitUntil(() => sent(app, "POST", scans).length === 1);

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

test("a folder on the server leads, its share follows, and it can be watched", async () => {
  const { app, shows, smb } = await libraries((shows, smb) => {
    shows.paths = [smb];
    Object.assign(smb, { local_path: "/srv/shows", local: null });
  });
  const paths = adminLibraries + "/" + shows.id + "/paths/" + smb.id;
  await press(app, "open-library-" + shows.id);
  await app.waitUntil(() => shown(app, "/srv/shows"));
  expect(shown(app, "Also reachable as smb://nas.local/media/TV Shows")).toBe(true);
  expect(app.accessibility("id:detail-storage-" + shows.id)?.name).toBe("Local");
  await press(app, "library-tab-settings");
  expect(app.accessibility("id:library-watch")?.disabled).toBeFalsy();
  await press(app, "edit-path-" + smb.id);
  expect(app.value("id:library-path-folder")).toBe("/srv/shows");
  expect(app.value("id:library-path-share-folder")).toBe("TV Shows");
  await app.clear("id:library-path-folder");
  await app.type("id:library-path-folder", "/srv/tv");
  await press(app, "library-path-save");
  await app.waitUntil(() => sent(app, "PATCH", paths).length === 1);
  expect(sent(app, "PATCH", paths)[0]).toMatchObject({ storage: "smb", local_path: "/srv/tv" });
});

test("a folder that is read on the server says so, and an older server that cannot watch it", async () => {
  const { app, state, shows } = await libraries((shows, smb) => {
    shows.paths = [smb];
    Object.assign(smb, { local_path: "/srv/shows", local: { in_use: true } });
  });
  state.refusesWatch = true;
  await press(app, "open-library-" + shows.id);
  await press(app, "library-tab-settings");
  await app.waitUntil(() => shown(app, "Read directly on the server"));
  expect(shown(app, "Also reachable as smb://nas.local/media/TV Shows (stored sign-in)")).toBe(
    true,
  );
  expect(shown(app, "Read over SMB")).toBe(false);
  await press(app, "library-watch");
  await press(app, "library-save");
  await app.waitUntil(() => shown(app, "It needs version 0.1.8."));
});

test("a folder on the server that cannot be used says why, and that the share is read", async () => {
  const { app, shows } = await libraries((_, smb) =>
    Object.assign(smb, {
      local_path: "/srv/shows",
      local: { in_use: false, checked_at: "2026-12-26T12:00:00Z", reason: "The files differ" },
    })
  );
  await press(app, "open-library-" + shows.id);
  await app.waitUntil(() => shown(app, "Heya can't use this path. The files differ."));
  expect(shown(app, "It reads smb://nas.local/media/TV Shows until then.")).toBe(true);
});

test("empty SMB folders can move or be removed, and an indexed folder keeps its location", async () => {
  const { app, state, shows, smb } = await libraries();
  const paths = adminLibraries + "/" + shows.id + "/paths";
  await press(app, "open-library-" + shows.id);
  expect(app.accessibility("id:detail-storage-" + shows.id)?.name).toBe("Local and SMB");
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
  expect(sent(app, "POST", adminLibraries + "/" + shows.id + "/scans").length).toBe(1);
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
  expect(shown(app, "Your media files stay where they are")).toBe(true);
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

test("a library card scans at once and its settings open over the cards", async () => {
  const { app, state, shows } = await libraries();
  expect(app.shows("id:library-totals")).toBe(true);
  expect(app.shows("id:libraries-summary")).toBe(true);
  await app.waitFor("text:312 shows, 14,870 episodes");
  const ready = state.libraries.find((l) => app.enabled("id:scan-" + l.id));
  if (!ready) throw new Error("Every library is being scanned");
  await press(app, "scan-" + ready.id);
  await app.waitUntil(() =>
    sent(app, "POST", adminLibraries + "/" + ready.id + "/scans").length === 1
  );
  await press(app, "edit-library-" + shows.id);
  await app.waitFor("id:library-name");
  expect(app.shows("id:library-enrich")).toBe(false);
  await app.clear("id:library-name");
  await app.type("id:library-name", "Series");
  await press(app, "library-group-metadata");
  await app.waitFor("id:library-enrich");
  await press(app, "library-save");
  await app.waitUntil(() => state.libraries.some((library) => library.name === "Series"));
  await press(app, "library-group-folders");
  await app.waitFor("id:library-add-path");
});

test("a library needs one folder and can be removed after a confirmation", async () => {
  const { app, state } = await libraries();
  const archive = state.libraries.find((library) => library.name === "Archive");
  if (!archive) throw new Error("Missing the Archive library");
  await press(app, "open-library-" + archive.id);
  expect(app.accessibility("id:detail-storage-" + archive.id)?.name).toBe("SMB");
  await press(app, "library-tab-settings");
  const route = adminLibraries + "/" + archive.id;
  const removeFolder = "id:remove-path-" + archive.paths[0].id;
  await app.waitFor(removeFolder);
  expect(app.enabled(removeFolder)).toBe(false);
  await app.scroll("id:library-detail-scroll", 1000);
  await press(app, "library-remove");
  expect(shown(app, "Your media files stay where they are")).toBe(true);
  expect(sent(app, "DELETE", route)).toEqual([]);
  await press(app, "confirm-action");
  await app.waitFor("id:library-" + archive.id, { state: "gone" });
  expect(sent(app, "DELETE", route)).toEqual([null]);
  expect(state.libraries.some((library) => library.id === archive.id)).toBe(false);
});

test("the dashboard names what needs attention and stops a stream after a confirmation", async () => {
  const state = serverState();
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await app.waitFor("id:need-jobs");
  expect(shown(app, "4 jobs failed")).toBe(true);
  expect(shown(app, "/srv/media has only")).toBe(true);
  expect(app.accessibility("id:load-cpu")?.name).toContain("Processor");
  // The pointer reads the values of a chart, and the arrow keys go on from there.
  const plot = () => app.accessibility("id:load-cpu-plot")?.name ?? "";
  expect(plot()).toBe("Processor");
  await app.scroll("id:page", 500);
  await app.hover("id:load-cpu-plot");
  await app.waitUntil(() => plot().includes("%"));
  await press(app, "stop-playback-" + state.playback[0].id);
  expect(shown(app, "Stop “The Arrival” for viewer on Living room")).toBe(true);
  await app.press("label:Keep");
  await press(app, "need-disk-/srv/media");
  await app.waitFor("id:storage-disks");
  expect(shown(app, "Films")).toBe(true);
});

test("the dashboard warns about an old backup and leads to its date", async () => {
  const state = serverState();
  state.storage.backup = { last_at: "2024-05-02T12:00:00Z", overdue: true };
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await press(app, "need-backup");
  await app.waitFor("id:storage-backup-problem");
  expect(shown(app, "The last good backup is from")).toBe(true);
  expect(shown(app, "Last good backup")).toBe(true);
});

test("the dashboard says that a certificate was not renewed and leads to it", async () => {
  const state = serverState();
  state.certificateEnds = "2024-05-03T12:00:00Z";
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await app.waitFor("id:need-certificate");
  expect(app.accessibility("id:need-certificate")?.name).toContain("ended on");
  await press(app, "need-certificate");
  await app.waitFor("id:certificate");
});

test("logs filter by level and text, open a line and page back", async () => {
  const app = await open("../App.tsx", {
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
  // The same message within a minute is one entry that lists its times.
  expect(shown(app, "2×")).toBe(true);
  expect(app.shows("id:log-124")).toBe(false);
  await press(app, "log-131");
  expect(shown(app, "attempt=2 error=timed out\n")).toBe(true);
});

test("logs show their counts, one part, and the most repeated messages", async () => {
  const { app } = await admin("Logs");
  await app.waitFor("id:log-repeats");
  await press(app, "log-repeats");
  await press(app, "log-repeat-library-scan failed");
  await app.wait(400);
  expect(app.shows("id:log-136")).toBe(true);
  expect(app.shows("id:log-138")).toBe(false);
});

test("a library names the files that its last scan could not open", async () => {
  const { app } = await admin("Libraries");
  await app.waitFor("text:15 files are missing or cannot be read");
  await app.press("text:15 files are missing or cannot be read");
  await press(app, "library-tab-overview");
  await app.waitFor("id:unread-show");
  await press(app, "unread-show");
  expect(shown(app, "/media/films/Broken Arrow (1996)/film.mkv")).toBe(true);
  expect(shown(app, "Alien (1979)  ·  has media, and none of it is in the library")).toBe(true);
  expect(shown(app, "heat (1995)  ·  the share does not keep this name apart")).toBe(true);
});

test("Clean up says what went and asks before it removes missing titles from the library", async () => {
  const { app, state } = await admin("Clean up");
  await app.waitFor("text:Heya cleans up every night. Last time: yesterday, 700 MB freed.");
  expect(shown(app, "1,441 titles are gone from your disks")).toBe(true);
  await press(app, "clean-up-start-unused_data");
  await app.waitFor("text:Delete 18,310 unused files (4.2 GB)?");
  expect(sent(app, "POST", cleanUp)).toEqual([]);
  await press(app, "confirm-action");
  await app.waitFor("text:Nothing is unused");
  await press(app, "clean-up-start-missing_files");
  await app.waitFor("text:Remove 1,441 missing titles from the library?");
  expect(shown(app, "No media file is touched.")).toBe(true);
  expect(sent(app, "POST", cleanUp)).toEqual([{ part: "unused_data" }]);
  await press(app, "confirm-action");
  await app.waitFor("text:Nothing is missing");
  await press(app, "missing-days-0");
  await app.waitFor("text:Saved. A missing file stays in the library until you remove it.");
  expect(sent(app, "PATCH", cleanUp)).toEqual([{ missing_days: 0 }]);
  state.engine.cleanUpRefusal = "playback_active";
  await press(app, "clean-up-start-optimize_database");
  await app.waitFor("text:Somebody is playing something. Try again when nobody does.");
  state.engine.cleanUpRefusal = undefined;
  await press(app, "clean-up-now");
  await app.waitFor("text:Heya is cleaning up now. You can leave this page.");
  expect(app.enabled("id:clean-up-now")).toBe(false);
  expect(sent(app, "POST", cleanUp)).toEqual([
    { part: "unused_data" },
    { part: "missing_files" },
    { part: "optimize_database" },
    { part: "all" },
  ]);
  await press(app, "clean-up-start-trash");
  await app.waitFor("id:libraries");
});

test("a disk that may be away is a question on the Dashboard and under Clean up", async () => {
  const state = serverState();
  const question = {
    library: "Films",
    library_id: state.libraries[0].id,
    folder: "/srv/media/Films",
    titles: 120,
    files: 131,
  };
  state.engine.questions = [
    { ...question, id: "q-1", code: "many_missing" },
    { ...question, id: "q-2", code: "library_folder_unavailable", folder: null },
  ];
  const { app } = await admin("Dashboard", state);
  await press(app, "need-clean-up-q-1");
  await app.waitFor("text:Many titles of Films are gone at once. Is a disk away?");
  expect(shown(app, "120 titles were not found")).toBe(true);
  expect(shown(app, "131 files  ·  /srv/media/Films")).toBe(true);
  // Nobody can say that files are gone while the folder does not answer.
  expect(app.shows("id:gone-q-2")).toBe(false);
  await press(app, "look-again-q-2");
  await app.waitUntil(() => shown(app, "Heya looks again."));
  state.engine.cleanUpRefusal = "list_changed";
  await press(app, "gone-q-1");
  await app.waitUntil(() => shown(app, "Nothing was changed."));
  state.engine.cleanUpRefusal = undefined;
  await press(app, "gone-q-1");
  await app.waitFor("text:1 file is there after all. Heya hides the titles of the others.");
  expect(app.shows("id:question-q-1")).toBe(false);
  expect(sent(app, "POST", cleanUp + "/questions/q-1").at(-1)).toEqual({
    answer: "gone",
    titles: 120,
  });
});

async function admin(page: string, state = serverState()) {
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, page);
  return { app, state };
}

test("traffic orders requests by speed and failures and lists refused sign-ins", async () => {
  const { app } = await admin("Traffic");
  await app.waitFor("id:route-GET /v1/browse");
  await press(app, "traffic-order-failing");
  expect(app.shows("id:route-GET /v1/browse")).toBe(false);
  expect(app.shows("id:route-POST /v1/sonic/mixes")).toBe(true);
  for (const text of ["Unknown name", "203.0.113.9", "Too many attempts", "Living room"]) {
    expect(shown(app, text)).toBe(true);
  }
});

test("Conversions and Hardware say what runs, and change how much and with what", async () => {
  const { app } = await admin("Conversions");
  await app.waitFor("id:conversions-about");
  await press(app, "video-jobs-3");
  await app.waitFor("text:Up to 3 conversions can run at once.");
  await press(app, "video-cache-limit-25000000000");
  await app.waitFor("text:Converted video now takes up to 25 GB.");
  await press(app, "video-cache-limit-");
  await app.waitUntil(() => sent(app, "PUT", "/v1/admin/video-cache").length === 2);
  expect(sent(app, "PUT", "/v1/admin/video-cache")[1]).toEqual({ limit_bytes: null });
  await press(app, "video-cache-clear");
  expect(shown(app, "Delete 3.1 GB of converted video")).toBe(true);
  await press(app, "confirm-action");
  await app.waitUntil(() => shown(app, "Freed 3 GB") || shown(app, "Freed 3.1 GB"));
  await press(app, "side-Hardware");
  await press(app, "video-engine-software");
  await app.waitFor("text:New conversions use the processor only.");
  await app.waitUntil(() => shown(app, "All on the graphics card"));
  expect(sent(app, "PATCH", "/v1/admin/conversions")).toEqual([
    { video_jobs: 3 },
    { engine: "software" },
  ]);
});

test("Trickplay counts where the pictures come from and makes the missing ones", async () => {
  const { app } = await admin("Trickplay");
  await app.waitUntil(() => shown(app, "400 beside your files · 12 made by Heya · 574 missing"));
  expect(shown(app, "2,210 of 2,210 ready · 0 missing")).toBe(true);
  await press(app, "preview-generation-all");
  await app.waitUntil(() => sent(app, "PUT", "/v1/admin/previews").length === 1);
  expect(sent(app, "PUT", "/v1/admin/previews")[0]).toEqual({ generation: "all" });
});

test("Skip intro/credits names its sources, switches the online one and starts a library", async () => {
  const { app, state } = await admin("Skip intro/credits");
  await app.waitUntil(() => shown(app, "210 chapters · 31 found here · 45 from services"));
  await press(app, "online-markers");
  await app.waitFor("text:Heya looks up the times online first.");
  expect(sent(app, "PUT", "/v1/admin/markers")).toEqual([{ online_markers: true }]);
  const films = state.libraries.find((library) => library.kind === "movies")!;
  await press(app, "skip-find-" + films.id);
  await app.waitFor("text:" + films.name + " starts soon. See how far it is in Activity.");
});

test("System, Storage, Traffic and Logs are tabs of Diagnostics", async () => {
  const { app } = await admin("Diagnostics");
  expect(app.shows("id:side-Logs")).toBe(false);
  await press(app, "area-Traffic");
  await app.waitFor("id:traffic-hour");
  expect(app.accessibility("id:area-Traffic")?.selected).toBe(true);
  expect(app.accessibility("id:side-Diagnostics")?.selected).toBe(true);
  await press(app, "area-Logs");
  await app.waitFor("id:log-140");
  await press(app, "area-Storage");
  await app.waitUntil(() => app.accessibility("id:area-Storage")?.selected === true);
  await press(app, "side-Network");
  await press(app, "network-traffic");
  await app.waitFor("id:traffic-hour");
});

test("the two sources of the skip buttons name each other", async () => {
  const { app, shows } = await libraries();
  await press(app, "open-library-" + shows.id);
  expect(shown(app, "Find intros now")).toBe(true);
  await press(app, "library-tab-settings");
  expect(shown(app, "Find intros by comparing episodes")).toBe(true);
  await app.waitUntil(() => shown(app, "Heya does not look online."));
  await press(app, "library-online-markers");
  await app.waitFor("id:online-markers");
  expect(app.accessibility("id:online-markers")?.checked).toBe("false");
  await press(app, "online-markers");
  await app.waitFor("text:Heya looks up the times online first.");
  await press(app, "skip-settings-" + shows.id);
  await app.waitUntil(() => shown(app, "Asks online first"));
});

test("jobs retry and clear in bulk, and scans start and stop together", async () => {
  const { app } = await admin("Activity");
  await press(app, "activity-jobs");
  await press(app, "jobs-retry-failed");
  await app.waitFor("text:4 failed jobs run again soon.");
  await press(app, "jobs-clear-finished");
  expect(shown(app, "Waiting and running jobs stay.")).toBe(true);
  await press(app, "confirm-action");
  await app.waitUntil(() => shown(app, "finished job"));
  await app.press("id:side-Libraries");
  await press(app, "scan-all");
  await app.waitFor("text:4 library scans start soon.");
  await press(app, "cancel-scans");
  await app.waitUntil(() => shown(app, "Stopped 2 scans. The running one ends at the next file."));
});

test("a library watches its folders", async () => {
  const { app, state } = await admin("Libraries");
  const films = state.libraries.find((l) => l.name === "Films")!;
  await press(app, "open-library-" + films.id);
  await press(app, "library-tab-settings");
  await press(app, "library-watch");
  await press(app, "library-save");
  await app.waitUntil(() => shown(app, "Watching. New and changed files"));
  expect(films.watch).toBe(true);
});

test("a schedule takes a local time and models and the database have their upkeep", async () => {
  const { app } = await admin("Activity");
  await press(app, "edit-maintenance");
  await press(app, "schedule-every-week");
  await press(app, "schedule-weekday-3");
  await app.clear("id:schedule-time");
  await app.type("id:schedule-time", "12:30");
  expect(shown(app, "Every Wednesday at 12:30.")).toBe(true);
  await app.clear("id:schedule-time");
  await app.type("id:schedule-time", "25:00");
  await press(app, "work-save");
  await app.waitFor("id:work-error");
  await press(app, "close-work");
  await app.press("id:side-Music analysis");
  await press(app, "tracks-at-once-more");
  await press(app, "speed-save");
  await app.waitUntil(() => shown(app, "Songs that Heya listens to now finish first."));
  await press(app, "models-download");
  await app.waitUntil(() => shown(app, "starts soon. See how far it is in Activity."));
  await app.press("id:side-Diagnostics");
  await press(app, "area-Database");
  await press(app, "database-tidy");
  await app.waitFor("text:Tidying…");
});

test("Music analysis has a limit for songs and one for memory", async () => {
  const { app, state } = await admin("Music analysis");
  const path = "/v1/admin/music-analysis";
  await app.waitFor("id:tracks-at-once-count");
  expect(shown(app, "Default 4 GB.")).toBe(true);
  expect(app.enabled("id:speed-save")).toBe(false);
  await app.clear("id:tracks-at-once-count");
  await app.type("id:tracks-at-once-count", "33");
  expect(shown(app, "Write a number from 1 to 32.")).toBe(true);
  expect(app.enabled("id:speed-save")).toBe(false);
  await app.clear("id:tracks-at-once-count");
  await app.type("id:tracks-at-once-count", "32");
  expect(app.enabled("id:tracks-at-once-more")).toBe(false);
  await press(app, "speed-save");
  await app.waitUntil(() => state.engine.analysis.tracks_at_once === 32);
  await app.waitUntil(() => !app.enabled("id:speed-save"));
  await press(app, "analysis-memory-more");
  await press(app, "speed-save");
  await app.waitUntil(() => state.engine.analysis.memory_gb === 5);
  // Only what changed is sent.
  expect(sent(app, "PUT", path)).toEqual([{ tracks_at_once: 32 }, { memory_gb: 5 }]);
});

test("Music analysis shows how far the beats of songs are", async () => {
  const state = serverState();
  const beats = { tracks: 1000, measured: 400, steady: 300, per_hour: 20, state: "running" };
  Object.assign(state.engine.analysis, { beats });
  const { app } = await admin("Music analysis", state);
  await app.waitFor("id:analysis-beats");
  expect(shown(app, "400 of 1,000 songs · 300 with a steady beat · 20 songs per hour")).toBe(true);
  expect(shown(app, "About 30 hours to go.")).toBe(true);
});

test("Music analysis says why the beats wait, and leaves them out without the server", async () => {
  const state = serverState();
  const beats = { tracks: 1000, measured: 0, steady: 0, per_hour: null, state: "waiting" };
  Object.assign(state.engine.analysis, { beats });
  const { app } = await admin("Music analysis", state);
  await app.waitFor("id:analysis-beats");
  expect(shown(app, "The analysis of songs goes first. The beats follow after it.")).toBe(true);
  expect(shown(app, "to go.")).toBe(false);
  const other = await admin("Music analysis");
  await other.app.waitFor("id:tracks-at-once-count");
  expect(other.app.shows("id:analysis-beats")).toBe(false);
});

test("Music analysis still works with a server that knows eight songs and no memory", async () => {
  const state = serverState();
  const { tracks_at_once, models, libraries } = state.engine.analysis;
  state.engine.analysis = {
    tracks_at_once,
    models,
    libraries,
  } as typeof state.engine.analysis;
  const { app } = await admin("Music analysis", state);
  await app.waitFor("id:tracks-at-once-count");
  expect(app.shows("id:analysis-memory-count")).toBe(false);
  await app.clear("id:tracks-at-once-count");
  await app.type("id:tracks-at-once-count", "9");
  expect(shown(app, "Write a number from 1 to 8.")).toBe(true);
});

test("new songs are analyzed automatically only when the task for them runs too", async () => {
  const { app, state } = await admin("Activity");
  const task = { ...state.schedules[0], name: "sonic_analysis", enabled: false };
  state.schedules.push(task);
  const [music] = state.sonic;
  await app.press("id:side-Music analysis");
  await press(app, "analyze-" + music.library_id);
  await app.waitUntil(() => app.enabled("id:sonic-start"));
  // The library takes part, but nothing looks for its new songs.
  expect(app.accessibility("id:sonic-auto")?.checked).toBe("false");
  await press(app, "sonic-auto");
  await press(app, "sonic-start");
  await app.waitFor("id:sonic-start", { state: "gone" });
  expect([task.enabled, music.scheduled]).toEqual([true, true]);
  // Without this library the task stays, as others may need it.
  await press(app, "analyze-" + music.library_id);
  await app.waitUntil(() => app.accessibility("id:sonic-auto")?.checked === "true");
  await press(app, "sonic-auto");
  await press(app, "sonic-start");
  await app.waitFor("id:sonic-start", { state: "gone" });
  expect([task.enabled, music.scheduled]).toEqual([true, false]);
});

test("resuming heavy work asks first and a pause is no problem on the Dashboard", async () => {
  const { app, state } = await admin("Activity");
  // Work that rests offers Run now on its row, and Pause behind Edit.
  await press(app, "edit-sonic");
  await press(app, "work-toggle");
  await app.waitFor("id:resume-sonic");
  const paused = () => state.queues.find((queue) => queue.name === "sonic")!.paused;
  await press(app, "resume-sonic");
  expect(shown(app, "a lot of processor and graphics power")).toBe(true);
  await press(app, "confirm-cancel");
  expect(paused()).toBe(true);
  await app.press("id:side-Dashboard");
  await app.waitFor("id:need-jobs");
  expect(app.shows("id:need-paused")).toBe(false);
  await app.press("id:side-Activity");
  await press(app, "resume-sonic");
  await press(app, "confirm-action");
  await app.waitUntil(() => !paused());
});

test("Activity pauses everything and gives back only what it paused", async () => {
  const { app, state } = await admin("Activity");
  const paused = () => state.queues.filter((queue) => queue.paused).map((queue) => queue.name);
  const all = state.queues.map((queue) => queue.name).filter((name) => name !== "default");
  await app.waitFor("id:pause-markers");
  await press(app, "pause-markers");
  await app.waitFor("id:resume-markers");
  await press(app, "pause-all");
  await app.waitUntil(() => paused().length === all.length);
  await app.waitFor("id:pause-all", { state: "gone" });
  await press(app, "resume-all");
  expect(shown(app, "PAUSED ON ITS OWN")).toBe(true);
  await press(app, "resume-chosen");
  await app.waitUntil(() => paused().join() === "markers");
  // Heavy work asks on its own row too.
  await press(app, "resume-markers");
  await press(app, "confirm-cancel");
  expect(paused()).toEqual(["markers"]);
});

test("the jobs are there at once on a second visit, while the server still answers", async () => {
  let delay: number | undefined;
  const answers = network(serverState());
  const app = await open("../App.tsx", {
    ...wide,
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const said = answer(r);
        return r.url.includes("/v1/admin/jobs") ? { ...said, delay } : said;
      }]),
    ),
    storage: signedInStorage,
  });
  await settings(app, "Activity");
  await press(app, "activity-jobs");
  await app.waitFor("id:job-table");
  await press(app, "activity-work");
  await app.waitFor("id:job-table", { state: "gone" });
  delay = 60_000;
  await press(app, "activity-jobs");
  await app.wait(50);
  expect(app.shows("id:job-table")).toBe(true);
});

test("the Last.fm account of the server is saved whole, then removed", async () => {
  let configured = false;
  const saved: unknown[] = [];
  const answers = network(serverState());
  const app = await open("../App.tsx", {
    ...wide,
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        if (new URL(r.url).pathname !== "/v1/admin/lastfm") return answer(r);
        if (r.method === "PUT") saved.push(JSON.parse(r.body ?? "null"));
        if (r.method !== "GET") configured = r.method === "PUT";
        return { body: { configured } };
      }]),
    ),
    storage: signedInStorage,
  });
  await settings(app, "Metadata");
  await press(app, "fold-lastfm-fold");
  await app.waitFor("id:lastfm-keys-edit");
  await press(app, "lastfm-keys-edit");
  expect(app.shows("id:lastfm-keys-remove")).toBe(false);
  await app.type("id:lastfm-key", " key ");
  await press(app, "lastfm-keys-save");
  expect(app.texts()).toContain("Fill in both the API key and the shared secret.");
  expect(saved).toEqual([]);
  await app.type("id:lastfm-secret", "secret");
  await press(app, "lastfm-keys-save");
  await app.waitFor("id:lastfm-secret", { state: "gone" });
  expect(saved).toEqual([{ api_key: "key", secret: "secret" }]);
  await app.waitUntil(() => app.texts().includes("Change"));
  await press(app, "lastfm-keys-edit");
  await press(app, "lastfm-keys-remove");
  await app.waitUntil(() => app.texts().includes("Set up"));
});

test("older jobs come a page at a time, and a failure can be tried again", async () => {
  let broken = true;
  const answers = network(serverState());
  const job = (id: number) => ({
    id,
    kind: "library_scan",
    queue: "library",
    state: "completed",
    attempt: 1,
    max_attempts: 3,
    created_at: "2026-12-20T10:00:00Z",
    scheduled_at: "2026-12-20T10:00:00Z",
  });
  const app = await open("../App.tsx", {
    ...wide,
    network: Object.fromEntries(
      Object.entries(answers).map(([key, answer]) => [key, (r: Parameters<typeof answer>[0]) => {
        const url = new URL(r.url);
        if (r.method !== "GET" || url.pathname !== "/v1/admin/jobs") return answer(r);
        const before = Number(url.searchParams.get("before") ?? 61);
        if (before < 61 && broken) return { status: 500, body: { code: "server_error" } };
        const length = Math.min(50, before - 1);
        return { body: Array.from({ length }, (_, i) => job(before - 1 - i)) };
      }]),
    ),
    storage: signedInStorage,
  });
  await settings(app, "Activity");
  await press(app, "activity-jobs");
  await app.waitFor("id:jobs-more");
  expect(app.texts()).toContain("50+");
  await press(app, "jobs-more");
  await app.wait(50);
  expect(app.shows("id:jobs-more")).toBe(true);
  expect(app.texts()).toContain("50+");
  broken = false;
  await press(app, "jobs-more");
  await app.waitUntil(() => app.texts().includes("60"));
  expect(app.shows("id:jobs-more")).toBe(false);
  expect(app.texts()).toContain("END OF LIST");
});

test("Activity edits hours, schedule and jobs at once in one window", async () => {
  const { app, state } = await admin("Activity");
  await press(app, "edit-library");
  await press(app, "work-automatic");
  await press(app, "schedule-every-day");
  await press(app, "work-hours-limited");
  await app.clear("id:work-from");
  await app.type("id:work-from", "late");
  await press(app, "work-more");
  await press(app, "work-save");
  await app.waitFor("id:work-error");
  expect(sent(app, "PATCH", "/v1/admin/workers")).toEqual([]);
  await app.clear("id:work-from");
  await app.type("id:work-from", "23:30");
  await press(app, "work-save");
  await app.waitFor("text:Saved. Library scans uses the new settings.");
  const hours = state.workWindows.kinds.find((kind) => kind.kind === "library_scans")!;
  expect(hours.window).toEqual({ start: "23:30", end: "07:00" });
  expect(sent(app, "PATCH", "/v1/admin/workers")).toEqual([{ queues: { library: 2 } }]);
  expect(state.schedules.find((s) => s.name === "library_scan")!.enabled).toBe(true);
  await press(app, "edit-library");
  await press(app, "work-failed");
  await app.waitUntil(() =>
    app.requests().some((r) => r.url.includes("/v1/admin/jobs?queue=library&state=discarded"))
  );
});

test("an account gets the right to correct titles", async () => {
  const { app, state } = await admin("Accounts");
  await press(app, "edit-user-viewer");
  await press(app, "user-tab-account");
  await press(app, "right-edit");
  await press(app, "right-ai");
  await press(app, "user-save");
  const id = state.users.find((u) => u.username === "viewer")!.id;
  await app.waitUntil(() => sent(app, "PATCH", "/v1/admin/users/" + id).length === 1);
  expect(sent(app, "PATCH", "/v1/admin/users/" + id)).toEqual([{
    permissions: {
      may_download: true,
      may_edit_metadata: true,
      may_see_activity: false,
      may_translate: true,
      may_fetch_subtitles: true,
      may_share_playing: true,
      may_use_ai: true,
      may_use_mcp: true,
      may_request: false,
    },
  }]);
});

test("an age limit takes the right to correct titles", async () => {
  const { app, state } = await admin("Logs");
  const viewer = state.users.find((u) => u.username === "viewer")!;
  viewer.permissions.may_edit_metadata = true;
  await press(app, "side-Accounts");
  await press(app, "edit-user-viewer");
  await app.waitFor("id:limit-age-13");
  expect(app.shows("id:age-unrated")).toBe(false);
  await press(app, "limit-age-13");
  await press(app, "age-unrated");
  await press(app, "user-tab-account");
  expect(app.enabled("id:right-edit")).toBe(false);
  // The server ends sharing with a new limit, so the switch says so at once.
  expect(app.enabled("id:right-share")).toBe(false);
  await press(app, "user-save");
  await app.waitFor("id:user-save", { state: "gone" });
  expect(sent(app, "PATCH", "/v1/admin/users/" + viewer.id)).toEqual([{
    permissions: {
      may_download: true,
      may_edit_metadata: false,
      may_see_activity: false,
      may_translate: true,
      may_fetch_subtitles: true,
      may_share_playing: false,
      may_use_ai: false,
      may_use_mcp: true,
      may_request: false,
    },
    age: { max_age: 13, show_unrated: true },
  }]);
  await app.waitUntil(() => app.texts().some((t) => t.endsWith(", up to age 13")));
});

test("the settings search finds a setting by another word and opens its page", async () => {
  const { app } = await admin("Dashboard");
  await app.waitFor("id:settings-search");
  await app.type("id:settings-search", "caption sizes");
  await app.waitFor("id:find-Playback-Subtitle size");
  expect(app.shows("id:side-Libraries")).toBe(false);
  await press(app, "find-Playback-Subtitle size");
  await app.waitFor("text:Subtitle size");
  expect(app.shows("id:side-Libraries")).toBe(true);
  await app.type("id:settings-search", "zzz");
  await app.waitFor("text:NOTHING FOUND");
});

test("Metadata counts the lookups of the whole server, not of the list below", async () => {
  const { app } = await admin("Metadata");
  await app.waitFor("text:1,180");
  const texts = app.texts();
  const at = (label: string) => texts[texts.indexOf(label) + 1];
  expect(["MATCHED", "NEEDS A CHOICE", "NO MATCH", "FAILED"].map(at))
    .toEqual(["1,180", "1", "0", "1"]);
  app.dispose();
});

test("Metadata chooses the country of the age ratings", async () => {
  const { app } = await admin("Metadata");
  await press(app, "fold-age-ratings-fold");
  await app.waitFor("id:age-rating-country");
  await press(app, "age-rating-country");
  await choose(app, "Denmark");
  await app.waitFor("text:Titles now show the age ratings of Denmark.");
  expect(sent(app, "PUT", "/v1/admin/age-ratings")).toEqual([{ country: "DK" }]);
});

test("an account gets all libraries at once, and the only administrator keeps the role", async () => {
  const { app, state } = await admin("Accounts");
  const viewer = state.users.find((user) => user.username === "viewer")!;
  const books = state.libraries.find((library) => !viewer.library_ids.includes(library.id))!;
  const route = "/v1/admin/users/" + viewer.id;
  await press(app, "edit-user-viewer");
  await app.waitFor("id:grant-" + books.id);
  expect(app.enabled("id:user-save")).toBe(false);
  await press(app, "grant-" + books.id);
  await press(app, "user-save");
  await app.waitFor("id:user-save", { state: "gone" });
  await press(app, "edit-user-viewer");
  await press(app, "user-tab-streaming");
  await press(app, "limit-height-1080");
  await press(app, "limit-streams-2");
  await press(app, "user-save");
  await app.waitFor("id:user-save", { state: "gone" });
  await app.waitUntil(() => shown(app, "1080p, 2 streams"));
  await press(app, "edit-user-viewer");
  await press(app, "grant-all");
  await app.waitFor("id:grant-" + books.id, { state: "gone" });
  await press(app, "user-tab-account");
  await press(app, "user-admin");
  await press(app, "user-save");
  await press(app, "confirm-action");
  await app.waitFor("id:user-save", { state: "gone" });
  expect(sent(app, "PATCH", route)).toEqual([
    { library_ids: [state.libraries.find((l) => l.name === "Films")!.id, books.id] },
    { streaming: { may_convert_video: true, max_video_height: 1080, max_streams: 2 } },
    { all_libraries: true, admin: true, clears_limits: true },
  ]);
  await press(app, "edit-user-owner");
  await press(app, "user-tab-account");
  expect(app.enabled("id:user-admin")).toBe(false);
  expect(app.enabled("id:user-enabled")).toBe(false);
  expect(app.shows("id:user-locked")).toBe(true);
  expect(app.shows("id:user-delete")).toBe(false);
});

test("Network lets new devices find the server on the home network", async () => {
  const { app } = await admin("Network");
  await app.waitFor("id:discovery");
  await press(app, "discovery");
  await app.waitFor("text:New devices on your home network can now find this server.");
  expect(sent(app, "PUT", "/v1/admin/discovery")).toEqual([{ enabled: true }]);
  expect(app.shows("id:discovery-local")).toBe(false);
});

test("Network gets a certificate for a domain, and says what stands in the way", async () => {
  const state = serverState();
  state.engine.domain = { domain: null, left: [] };
  const { app } = await admin("From outside", state);
  await press(app, "domain-add");
  await app.waitFor("id:domain-name");
  await app.type("id:domain-name", "nonsense");
  // Nothing goes out before somebody agrees.
  expect(app.enabled("id:domain-save")).toBe(false);
  await press(app, "domain-terms");
  await press(app, "domain-save");
  await app.waitUntil(() => shown(app, "Enter a domain, such as heya.example.com."));
  await app.clear("id:domain-name");
  await app.type("id:domain-name", "https://Heya.example.com/");
  await press(app, "domain-save");
  await app.waitFor("id:domain-current");
  expect(sent(app, "PUT", "/v1/admin/network/domain").at(-1))
    .toEqual({ name: "heya.example.com", terms_agreed: true });
  expect(shown(app, "Heya gets the certificate now.")).toBe(true);
  // The page looks again by itself until there is an answer.
  state.engine.domain = {
    domain: {
      name: "heya.example.com",
      ready: false,
      problem: "refused",
      detail: "Timeout",
      next_at: "2030-01-01T00:00:00Z",
    },
    left: [],
  };
  await app.waitFor("id:domain-problem", { timeout: 9000 });
  expect(shown(app, "Let's Encrypt says: Timeout")).toBe(true);
  await press(app, "domain-again");
  await app.waitFor("id:domain-problem", { state: "gone" });
  await press(app, "domain-remove");
  await press(app, "confirm-action");
  await app.waitFor("id:domain-add");
});

test("Network lets Heya keep a domain at Cloudflare, and asks before it replaces anything", async () => {
  const state = serverState();
  state.engine.domain = {
    domain: { name: "heya.example.com", ready: true, next_at: "2030-01-01T00:00:00Z" },
    cloudflare: null,
    left: [],
  };
  state.engine.records = "A 198.51.100.4";
  const { app } = await admin("From outside", state);
  const put = () => sent(app, "PUT", "/v1/admin/network/domain/cloudflare").at(-1);
  await press(app, "cloudflare-add");
  await app.type("id:cloudflare-token", "wide");
  await press(app, "cloudflare-save");
  await app.waitUntil(() => shown(app, "This token opens more than one domain."));
  await app.clear("id:cloudflare-token");
  await app.type("id:cloudflare-token", "narrow");
  await press(app, "cloudflare-more");
  await app.type("id:cloudflare-home", "192.168.1.20");
  await press(app, "cloudflare-save");
  await app.waitUntil(() => shown(app, "somewhere else: A 198.51.100.4."));
  expect(put()).toEqual({ token: "narrow", home_address: "192.168.1.20", proxied: false });
  await press(app, "confirm-action");
  await app.waitFor("id:cloudflare-current");
  expect(put()).toEqual({
    token: "narrow",
    home_address: "192.168.1.20",
    proxied: false,
    take_over: true,
  });
  expect(shown(app, "At home, home.heya.example.com leads to 192.168.1.20.")).toBe(true);
  await press(app, "cloudflare-remove");
  await press(app, "confirm-action");
  await app.waitFor("id:cloudflare-add");
  expect(shown(app, "Delete them there: home.heya.example.com.")).toBe(true);
});

test("Network follows the way to a domain, and stops where it breaks", async () => {
  const state = serverState();
  state.engine.domain = {
    domain: { name: "heya.example.com", ready: true, next_at: "2030-01-01T00:00:00Z" },
    cloudflare: null,
    left: [],
  };
  const reach = { address: "203.0.113.7", open: true, same_address: false };
  const answer = (now: object) => void (state.engine.reach = { ...reach, ...now } as never);
  const { app } = await admin("From outside", state);
  answer({ leads_here: false, secure: null });
  await press(app, "domain-check");
  await app.waitUntil(() => shown(app, "heya.example.com does not lead to your home yet."));
  expect(app.shows("id:domain-step-port")).toBe(false);
  expect(sent(app, "POST", "/v1/admin/network/reach").at(-1)).toEqual({ port: 443, domain: true });
  answer({ leads_here: true, secure: false });
  await press(app, "domain-check");
  await app.waitUntil(() => shown(app, "The certificate is not right for heya.example.com yet."));
  answer({ leads_here: true, secure: true });
  await press(app, "domain-check");
  await app.waitUntil(() => shown(app, "Devices outside reach Heya."));
});

test("From outside sets limits for everybody, and an account can have its own", async () => {
  const state = serverState();
  state.engine.limits = { outside: {}, pause_minutes: null };
  const { app } = await admin("From outside", state);
  await press(app, "outside-video-8000");
  await press(app, "pause-60");
  await app.waitUntil(() =>
    sent(app, "PUT", "/v1/admin/stream-limits").at(-1)?.pause_minutes === 60
  );
  expect(state.engine.limits).toEqual({ outside: { max_video_kbps: 8000 }, pause_minutes: 60 });
  await settings(app, "Accounts");
  await press(app, "edit-user-" + state.users[1].username);
  await press(app, "user-tab-outside");
  await press(app, "account-outside-video-0");
  await press(app, "account-outside-streams-2");
  await press(app, "user-save");
  await app.waitUntil(() =>
    sent(app, "PATCH", "/v1/admin/users/" + state.users[1].id).length === 1
  );
  expect(sent(app, "PATCH", "/v1/admin/users/" + state.users[1].id)[0]).toEqual({
    outside: { max_streams: 2, max_video_height: null, max_video_kbps: 0, max_music_kbps: null },
  });
});

test("Network requires https outside, but never without a certificate", async () => {
  const state = serverState();
  state.engine.secure = { secure: "off", possible: false, you: true };
  const { app } = await admin("From outside", state);
  await press(app, "secure-required");
  await app.waitUntil(() => shown(app, "Add a domain or a certificate first."));
  expect(shown(app, "Heya works over http and https from everywhere.")).toBe(true);
  state.engine.secure.possible = true;
  await press(app, "secure-required");
  await app.waitUntil(() => shown(app, "Outside your home, Heya only answers over https."));
  expect(sent(app, "PUT", "/v1/admin/network/secure").at(-1)).toEqual({ secure: "required" });
});

test("Network opens a port at the router once https and passwords are right", async () => {
  const state = serverState();
  state.engine.router = {
    enabled: false,
    outside_port: 443,
    found: "192.168.1.10:3070",
    contained: false,
    missing: ["required", "password"],
  };
  const { app } = await admin("From outside", state);
  await app.waitFor("id:router-missing");
  expect(shown(app, "Set Secure connections to “Required”.")).toBe(true);
  expect(app.enabled("id:router-on")).toBe(false);
  state.engine.router.missing = [];
  await app.waitUntil(() => app.enabled("id:router-on"), { timeout: 6000 });
  await press(app, "router-on");
  await app.waitFor("id:router-status");
  expect(sent(app, "PUT", "/v1/admin/network/router").at(-1)).toEqual({
    enabled: true,
    outside_port: 443,
    inside_address: null,
    inside_port: null,
  });
  // The page looks again by itself until the router has answered.
  state.engine.router!.problem = "no_router";
  await app.waitFor("id:router-problem", { timeout: 6000 });
  expect(shown(app, "send port 443 to 192.168.1.10:3070")).toBe(true);
  await press(app, "router-on");
  await app.waitFor("id:router-problem", { state: "gone" });
  state.engine.router!.open = {
    way: "upnp",
    port: 443,
    address: "203.0.113.7",
    until: "2030-01-01T00:00:00Z",
  };
  await app.waitUntil(() => shown(app, "Your router sends port 443 of 203.0.113.7 to Heya."), {
    timeout: 6000,
  });
  await press(app, "router-off");
  await app.waitUntil(() => shown(app, "A port that was open closes now."));
});

test("Network says why devices do not find the server", async () => {
  const reasons = [
    [{ state: "only_here" }, "listen on its network address"],
    [{ state: "no_address", contained: true }, "Add it to Server addresses"],
    [{ state: "on", contained: true }, "most container networks keep this search inside"],
    [{ state: "off", jellyfin: "failed", enabled: false }, "uses port 7359"],
  ] as const;
  for (const [now, text] of reasons) {
    const state = serverState();
    Object.assign(state.engine.discovery, { enabled: true, ...now });
    const { app } = await admin("Network", state);
    await app.waitFor("id:discovery-local");
    expect(shown(app, text)).toBe(true);
    app.dispose();
  }
  const fine = serverState();
  Object.assign(fine.engine.discovery, { jellyfin: "on" });
  const { app } = await admin("Network", fine);
  await app.waitUntil(() => shown(app, "Jellyfin apps find it as Heya."));
  expect(app.shows("id:discovery-local")).toBe(false);
});

test("Network says where you are, and takes home networks and proxies", async () => {
  const { app, state } = await admin("Network");
  await app.waitFor("text:The server sees you at home, at 192.168.1.5.");
  expect(app.enabled("id:network-save")).toBe(false);
  // The proxy that Heya does not believe yet is one press away.
  await press(app, "network-trust");
  expect(app.shows("id:network-stranger")).toBe(true);
  await press(app, "confirm-action");
  await app.waitUntil(() => !app.shows("id:network-stranger"));
  await app.type("id:network-home", "192.168.1.0/24\nmy house");
  await press(app, "network-save");
  await app.waitUntil(() => sent(app, "PUT", "/v1/admin/network").length === 1);
  await app.waitUntil(() => app.texts().some((t) => t.includes("is not an address or a network.")));
  expect(state.engine.network.revision).toBe(3);

  // Somebody else changed it: the text stays, and counts for the new state.
  await press(app, "network-undo");
  await app.type("id:network-proxies", "10.0.0.7");
  state.engine.network.revision = 9;
  await press(app, "network-save");
  await app.waitUntil(() => sent(app, "PUT", "/v1/admin/network").length === 2);
  await app.waitUntil(() => app.enabled("id:network-save"));
  await press(app, "network-save");
  await app.waitFor("text:Saved. It counts from the next request on.");
  expect(state.engine.network).toMatchObject({ home: [], proxies: ["10.0.0.7/32"], revision: 10 });
  expect(app.enabled("id:network-save")).toBe(false);
});

const certificate = "/v1/admin/network/certificate";
// Plainly no real files.
const chainText = "-----BEGIN CERTIFICATE-----\nMADE UP FOR A TEST\n-----END CERTIFICATE-----";
const keyText = "-----BEGIN PRIVATE KEY-----\nNO REAL KEY\n-----END PRIVATE KEY-----";

test("Certificate takes two files, forgets them, and offers the https address", async () => {
  const state = serverState();
  const { app } = await admin("From outside", state);
  await press(app, "certificate-add");
  await app.waitFor("id:certificate-save");
  expect(app.enabled("id:certificate-save")).toBe(false);
  // Some tools write the key into the file of the certificate too.
  const files: Record<string, string> = {
    Certificates: keyText + "\n" + chainText + "\n",
    Keys: keyText + "\n",
  };
  app.onPick(({ filters }) => [{
    name: "sample.pem",
    type: "application/x-pem-file",
    data: new TextEncoder().encode(files[filters[0].name]),
  }]);
  await press(app, "certificate-chain-file");
  await app.waitUntil(() => !!app.value("id:certificate-chain")?.includes("MADE UP"));
  await press(app, "certificate-key-file");
  await app.waitUntil(() => !!app.value("id:certificate-key")?.includes("NO REAL KEY"));
  await press(app, "certificate-save");
  await app.waitFor("text:Heya uses the certificate now.");
  expect(sent(app, "PUT", certificate)).toEqual([{ chain: chainText, key: keyText }]);
  await app.waitFor("text:heya.example.com");
  expect(shown(app, "Issued by Example Trust")).toBe(true);
  expect(shown(app, "Valid until")).toBe(true);
  expect(app.shows("id:certificate-until")).toBe(false);
  expect(shown(app, "NO REAL KEY")).toBe(false);
  // The server speaks https at the port of its http address.
  await app.waitFor("id:address-new");
  expect(app.value("id:address-new")).toBe("https://heya.example.com:3070");
  await press(app, "address-add");
  await app.waitFor("text:Added https://heya.example.com:3070.");
  expect(state.engine.addresses.own).toEqual([
    { url: "https://heya.example.com:3070", place: "outside" },
  ]);
  expect(app.shows("id:certificate-offer")).toBe(false);
  // The fields for new files are empty, also after Cancel.
  await press(app, "certificate-replace");
  await app.waitFor("id:certificate-key");
  expect([app.value("id:certificate-chain"), app.value("id:certificate-key")]).toEqual(["", ""]);
  await app.type("id:certificate-key", keyText);
  await press(app, "certificate-cancel");
  await press(app, "certificate-replace");
  expect(app.value("id:certificate-key")).toBe("");
  await press(app, "certificate-cancel");
  await press(app, "certificate-remove");
  await app.waitUntil(() => shown(app, "lose the connection"));
  expect(sent(app, "DELETE", certificate).length).toBe(0);
  await press(app, "confirm-action");
  await app.waitFor("text:Removed the certificate.");
  await app.waitFor("id:certificate-add");
});

test("Certificate says what to do about files that do not fit", async () => {
  const state = serverState();
  const { app } = await admin("From outside", state);
  const cases = {
    invalid_certificate: "first line has BEGIN CERTIFICATE",
    invalid_key: "first line has PRIVATE KEY",
    key_encrypted: "This key has a password",
    key_mismatch: "This key belongs to another certificate",
    certificate_expired: "This certificate is too old",
    invalid_input: "This text is too long",
  };
  await press(app, "certificate-add");
  await app.waitFor("id:certificate-chain");
  for (const [code, text] of Object.entries(cases)) {
    state.engine.certificateRefusal = code;
    await app.type("id:certificate-chain", chainText);
    await app.type("id:certificate-key", keyText);
    await press(app, "certificate-save");
    await app.waitUntil(() => shown(app, text));
    expect([app.value("id:certificate-chain"), app.value("id:certificate-key")]).toEqual(["", ""]);
    expect(shown(app, "NO REAL KEY")).toBe(false);
  }
  expect(JSON.stringify(app.storage())).not.toContain("NO REAL KEY");
  // A file that is no text of this kind is not read whole.
  app.onPick(() => [{ name: "film.pem", type: "", data: new Uint8Array(20_001) }]);
  await press(app, "certificate-key-file");
  await app.waitUntil(() => shown(app, "This text is too long"));
  expect(app.value("id:certificate-key")).toBe("");
});

test("Certificate warns 14 days before the end, and types no address for a star", async () => {
  const at = async (days: number, names?: string[]) => {
    const state = serverState();
    state.engine.certificate = { certificate: ownCertificate(days, names), problem: null };
    const { app } = await admin("From outside", state);
    await app.waitFor("id:certificate-current");
    return { app, state };
  };
  expect((await at(15)).app.shows("id:certificate-until")).toBe(false);
  const soon = await at(13, ["*.example.com"]);
  expect(shown(soon.app, "before that day")).toBe(true);
  await soon.app.waitFor("id:address-new");
  expect(soon.app.value("id:address-new")).toBe("");
  expect(shown(soon.app, "The certificate is for *.example.com.")).toBe(true);
  await soon.app.type("id:address-new", "https://*.example.com");
  await press(soon.app, "address-add");
  await soon.app.waitUntil(() => shown(soon.app, "https://*.example.com is not an address."));
  await soon.app.clear("id:address-new");
  await soon.app.type("id:address-new", "https://films.example.com:3070");
  await press(soon.app, "address-add");
  await soon.app.waitFor("text:Added https://films.example.com:3070.");
  expect(soon.app.shows("id:certificate-offer")).toBe(false);
  expect(shown((await at(-1)).app, "devices refuse it")).toBe(true);
});

test("Certificate names a lost key, and does not show for an older server", async () => {
  const state = serverState();
  state.engine.certificate = { certificate: null, problem: "key_lost" };
  const { app } = await admin("From outside", state);
  await app.waitUntil(() => shown(app, "its data folder is another one"));
  await app.waitFor("id:certificate-add");
  await press(app, "certificate-remove");
  await press(app, "confirm-action");
  await app.waitFor("text:Removed the certificate.");
  expect(app.shows("id:certificate-problem")).toBe(false);

  const old = serverState();
  old.engine.certificate = undefined;
  const before = (await admin("From outside", old)).app;
  await before.waitFor("id:outside-about");
  await before.waitUntil(() => before.requests().some((r) => r.url.endsWith(certificate)));
  expect(before.shows("id:certificate")).toBe(false);
  expect(shown(before, "Add a certificate")).toBe(false);
});

test("Chromecasts can get an address of their own, and the server's choice again", async () => {
  const { app } = await admin("Server addresses");
  const casting = "/v1/admin/network/casting";
  await app.waitFor("id:casting-address");
  await app.type("id:casting-address", "192.168.1.2");
  await press(app, "casting-save");
  await app.waitUntil(() => shown(app, "Write it like http://192.168.1.2:3070."));
  expect(sent(app, "PUT", casting)).toEqual([]);
  await app.clear("id:casting-address");
  await app.type("id:casting-address", "http://192.168.1.2:3070");
  await press(app, "casting-save");
  await app.waitUntil(() => shown(app, "Saved."));
  await app.clear("id:casting-address");
  await press(app, "casting-save");
  await app.waitUntil(() => shown(app, "The server chooses the address again."));
  expect(sent(app, "PUT", casting)).toEqual([
    { address: "http://192.168.1.2:3070" },
    { address: null },
  ]);
});

test("Chromecasts are added by address, limited to accounts and removed", async () => {
  const { app } = await admin("Server addresses");
  const devices = "/v1/admin/devices";
  const tv = "ca000000-0000-4000-8000-000000000001";
  const added = "ca000000-0000-4000-8000-000000000002";
  await app.waitFor("id:cast-" + tv);
  expect(shown(app, "Everyone may use it · Chromecast · 192.168.1.30")).toBe(true);
  const add = async (text: string) => {
    await app.clear("id:cast-address");
    await app.type("id:cast-address", text);
    await press(app, "cast-add");
  };
  await add("8.8.8.8");
  await app.waitUntil(() => shown(app, "not in your home network"));
  await add("192.168.1.99");
  await app.waitUntil(() => shown(app, "No Chromecast answers there."));
  await add("192.168.1.31:32187");
  await app.waitFor("id:cast-" + added);
  expect(sent(app, "POST", devices).at(-1)).toEqual({ address: "192.168.1.31", port: 32187 });

  await press(app, "cast-limit-" + tv);
  await app.waitFor("id:cast-access-some");
  await press(app, "cast-access-some");
  await press(app, "cast-user-viewer");
  expect(app.shows("id:cast-user-owner")).toBe(false);
  await press(app, "cast-limit-save");
  await app.waitUntil(() => shown(app, "Administrators and 1 account"));
  const [limit] = sent(app, "PUT", devices + "/" + tv);
  expect([limit.everyone, limit.accounts.length]).toEqual([false, 1]);

  await press(app, "cast-remove-" + tv);
  await app.waitUntil(() => shown(app, "brings it back, open to everyone"));
  await press(app, "confirm-action");
  await app.waitUntil(() => !app.shows("id:cast-" + tv));
  expect(sent(app, "DELETE", devices + "/" + tv).length).toBe(1);
});

test("Server addresses takes the one that somebody types, for home or outside", async () => {
  const state = serverState();
  Object.assign(state.engine.addresses, { found: [], container: true });
  const { app } = await admin("Server addresses", state);
  await app.waitUntil(() => shown(app, "The server runs in a container"));
  await app.type("id:address-new", "heya.example.com");
  await press(app, "address-add");
  await app.waitUntil(() => shown(app, "heya.example.com is not an address."));
  expect(sent(app, "PUT", addresses)).toEqual([]);
  await app.clear("id:address-new");
  await app.type("id:address-new", "https://Heya.Example.com:443/");
  await press(app, "address-add");
  await app.waitFor("text:Added https://heya.example.com.");
  expect(state.engine.addresses.own).toEqual([
    { url: "https://heya.example.com", place: "outside" },
  ]);
  expect(app.shows("id:addresses-container")).toBe(false);
  // An address of the home network is one for home, without a choice.
  await app.type("id:address-new", "http://192.168.1.10:3070");
  await press(app, "address-add");
  await app.waitFor("text:Added http://192.168.1.10:3070.");
  expect(state.engine.addresses.own[1].place).toBe("home");
  await app.type("id:address-new", "https://heya.example.com");
  await press(app, "address-add");
  await app.waitFor("text:https://heya.example.com is in the list already.");
  // Somebody else changed the list: nothing is written over.
  state.engine.addresses.revision = 9;
  await press(app, "remove-https://heya.example.com");
  await app.waitUntil(() => shown(app, "Somebody else changed the addresses."));
  expect(state.engine.addresses.own.length).toBe(2);
  await press(app, "remove-https://heya.example.com");
  await app.waitFor("text:Removed https://heya.example.com.");
  expect(state.engine.addresses.own.length).toBe(1);
});

test("Server addresses says what a try from outside found, and what it cannot know", async () => {
  const state = serverState();
  state.engine.addresses.own = [{ url: "https://heya.example.com", place: "outside" }];
  const { app } = await admin("Server addresses", state);
  await app.waitFor("id:reach-try");
  const answer = async (reach: typeof state.engine.reach, text: string) => {
    state.engine.reach = reach;
    await press(app, "reach-try");
    await app.waitUntil(() => shown(app, text));
  };
  const address = "203.0.113.7";
  await answer(
    { address, open: null, same_address: false },
    "Heya cannot tell from here. Port 443 speaks TLS, which this check does not.",
  );
  await app.clear("id:reach-port");
  await app.type("id:reach-port", "81");
  await press(app, "reach-try");
  await app.waitUntil(() => shown(app, "Only port 80, port 443"));
  await app.clear("id:reach-port");
  await app.type("id:reach-port", "3070");
  await answer(
    { address, open: true, same_address: false },
    "Port 3070 leads to this server from outside.",
  );
  await answer(
    { address, open: true, same_address: true },
    "The router forwards port 3070 to this server.",
  );
  await answer(
    { address, open: false, same_address: false },
    "Nothing answered at port 3070. Your public address is 203.0.113.7.",
  );
  await answer([502, "check_unavailable"], "heya.media does not answer.");
  expect(app.shows("id:reach-result")).toBe(false);
  expect(sent(app, "POST", "/v1/admin/network/reach").map((r) => r.port)).toEqual([
    443,
    3070,
    3070,
    3070,
    3070,
  ]);
});

test("Network never offers to trust a sender from the internet", async () => {
  const state = serverState();
  state.engine.network.ignored_proxy = { address: "203.0.113.9", at: "2026-12-19T20:00:00Z" };
  const { app } = await admin("Network", state);
  await app.waitFor("id:network-stranger");
  expect(app.shows("id:network-trust")).toBe(false);
  for (const address of ["10.1.2.3", "172.31.0.1", "192.168.1.1", "100.64.0.1", "127.0.0.1"]) {
    expect(privateAddress(address)).toBe(true);
  }
  for (const address of ["::1", "fd00::7", "::ffff:10.0.0.7"]) {
    expect(privateAddress(address)).toBe(true);
  }
  for (const address of ["172.32.0.1", "100.128.0.1", "192.169.1.1", "11.0.0.1", "10.0.0.7.evil"]) {
    expect(privateAddress(address)).toBe(false);
  }
  for (const address of ["2001:db8::1", "::ffff:203.0.113.9", "fe80::1", "fc", ""]) {
    expect(privateAddress(address)).toBe(false);
  }
});

test("a library saves beside the media, where the server can", async () => {
  const { app, state } = await admin("Libraries");
  const [films] = state.libraries;
  await press(app, "open-library-" + films.id);
  await press(app, "library-tab-settings");
  await press(app, "library-save-pictures");
  await press(app, "library-save-nfo");
  await press(app, "library-save");
  await app.waitUntil(() => sent(app, "PATCH", adminLibraries + "/" + films.id).length > 0);
  expect(sent(app, "PATCH", adminLibraries + "/" + films.id)).toEqual([
    { save_pictures: true, save_nfo: true },
  ]);
});

test("a library stops reading local files and making collections", async () => {
  const { app, state } = await admin("Libraries");
  const films = state.libraries.find((library) => library.kind === "movies" && library.enrich)!;
  await press(app, "open-library-" + films.id);
  await press(app, "library-tab-settings");
  await press(app, "library-local-data");
  await press(app, "library-collections");
  await press(app, "library-save");
  await app.waitUntil(() => sent(app, "PATCH", adminLibraries + "/" + films.id).length > 0);
  expect(sent(app, "PATCH", adminLibraries + "/" + films.id)).toEqual([
    { use_local_data: false, auto_collections: false },
  ]);
});

test("a library finds out who is on screen, when its server can", async () => {
  const state = serverState();
  const [films, other] = state.libraries.filter((library) => library.enrich);
  Object.assign(films, { kind: "movies", on_screen: false });
  Object.assign(other, { kind: "movies", on_screen: undefined });
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Libraries");
  await press(app, "open-library-" + films.id);
  await press(app, "library-tab-settings");
  await press(app, "library-on-screen");
  await press(app, "library-save");
  await app.waitUntil(() => sent(app, "PATCH", adminLibraries + "/" + films.id).length > 0);
  expect(sent(app, "PATCH", adminLibraries + "/" + films.id)).toEqual([{ on_screen: true }]);
  // The server of the other library does not name the switch.
  await press(app, "library-back-to-grid");
  await press(app, "open-library-" + other.id);
  await press(app, "library-tab-settings");
  await app.waitFor("id:library-save");
  expect(app.shows("id:library-on-screen")).toBe(false);
});

test("Network lets Jellyfin apps in with one switch", async () => {
  const { app } = await admin("Network");
  await press(app, "jellyfin");
  await app.waitFor("text:Apps made for Jellyfin can now sign in.");
  expect(sent(app, "PUT", "/v1/admin/apps/jellyfin")).toEqual([{ enabled: true }]);
});

test("people add a music app, see its password once and remove it", async () => {
  const { app, state } = await admin("Server");
  await app.waitFor("text:SIGNED-IN DEVICES");
  expect(app.shows("text:MUSIC APPS")).toBe(false);
  // Nobody reloads anything: turning the switch on is enough.
  state.subsonic = { enabled: false, sign_ins: 0 };
  await openArea(app, "Network");
  await press(app, "subsonic");
  await app.waitFor("text:Apps made for Subsonic can now sign in.");
  await app.press("id:side-Server");
  const add = async (name: string) => {
    await press(app, "app-password-create");
    await app.waitFor("id:app-password-name");
    await app.type("id:app-password-name", name);
    await press(app, "app-password-save");
  };
  await add("Amperfy, iPhone");
  await app.waitFor("id:app-secret");
  expect(shown(app, "http://heya.test:3070")).toBe(true);
  await press(app, "app-password-done");
  await app.waitUntil(() => !app.shows("id:app-secret"));
  const made = state.sessions.find((s) => s.app === "subsonic")!;
  await app.waitFor("id:app-" + made.id);
  // An app is no device.
  expect(app.shows("id:session-" + made.id)).toBe(false);
  await add("Amperfy, iPhone");
  await app.waitFor("text:Another app has this name. Add the device, such as “iPhone”.");
  await press(app, "close-app-password");
  await press(app, "app-remove-" + made.id);
  await app.press("label:Remove app");
  await app.waitUntil(() => !state.sessions.some((s) => s.app === "subsonic"));
  await app.waitUntil(() => !app.shows("id:app-" + made.id));
});

test("an administrator says what a device can play", async () => {
  const { app, state } = await admin("Accounts");
  await press(app, "users-tab-devices");
  const device = state.sessions[0];
  await press(app, "abilities-" + device.id);
  await app.waitFor("id:ability-av1-no");
  await press(app, "ability-av1-no");
  await press(app, "ability-height-1080");
  if (process.env.SHOT) await app.screenshot(process.env.SHOT);
  await press(app, "save-abilities");
  await app.waitFor("text:Saved what Heya Desktop can play.");
  expect(device.abilities.av1).toBe(false);
  expect(device.abilities.max_height).toBe(1080);
  // A sign-in without a name is no device that comes back.
  expect(app.shows("id:abilities-" + state.sessions[1].id)).toBe(false);
});

test("a movie library offers to find credits", async () => {
  const { app, state } = await admin("Libraries");
  const films = state.libraries.find((library) => library.kind === "movies")!;
  await press(app, "open-library-" + films.id);
  await app.waitFor("id:markers-" + films.id);
  expect(shown(app, "Find credits")).toBe(true);
});

test("Diagnostics shows health, load, disks and faults at a glance, and leads to the details", async () => {
  const { app } = await admin("Diagnostics");
  await app.waitFor("id:health-database");
  expect(app.accessibility("id:health-database")?.name).toContain("Database: Good");
  expect(app.accessibility("id:health-errors")?.name).toContain("Look at this");
  await app.waitFor("id:slow-request-bars");
  await app.waitFor("id:history-cpu");
  await app.waitFor("id:history-jobs");
  await press(app, "history-range-week");
  await app.waitUntil(() =>
    app.requests().some((r) => r.url.endsWith("/v1/admin/history?range=week")) &&
    app.requests().some((r) => r.url.endsWith("/v1/admin/history/jobs?range=week"))
  );
  await app.waitUntil(() => shown(app, "/srv/media"));
  await app.waitFor("id:glance-log-columns");
  await press(app, "glance-Storage");
  await app.waitUntil(() => app.accessibility("id:area-Storage")?.selected === true);
  await press(app, "area-Database");
  await app.waitFor("id:query-bars");
  await press(app, "query-details");
  expect(app.shows("id:query-table")).toBe(true);
  expect(app.shows("id:query-bars")).toBe(false);
});

test("System shows the computer and each process, and restarts the server", async () => {
  const { app } = await admin("System");
  await app.waitFor("id:system-computer");
  await app.waitUntil(() => shown(app, "64 GB"));
  await app.waitFor("text:8, 16 threads");
  await app.waitUntil(() => shown(app, "171%"));
  await press(app, "restart-server");
  expect(shown(app, "Restart the server?")).toBe(true);
});

test("an index is rebuilt and the query statistics are reset from Diagnostics", async () => {
  const { app } = await admin("Database");
  await app.waitFor("text:Needs a rebuild");
  await press(app, "reindex-library_files_pkey");
  await app.waitFor("text:Rebuilding…");
  expect(sent(app, "POST", "/v1/admin/database/reindex")).toEqual([
    { index: "library_files_pkey" },
  ]);
  await press(app, "queries-reset");
  const reset = () =>
    app.requests().filter((r) => r.url.endsWith("/v1/admin/database/statements/reset")).length;
  expect(reset()).toBe(0);
  await press(app, "confirm-action");
  await app.waitUntil(() => reset() === 1);
});

test("Activity changes how many jobs of a queue run at once", async () => {
  const { app } = await admin("Activity");
  for (const step of ["work-more", "work-fewer"]) {
    await press(app, "edit-library");
    await press(app, step);
    await press(app, "work-save");
    await app.waitFor("id:work-save", { state: "gone" });
  }
  expect(sent(app, "PATCH", "/v1/admin/workers")).toEqual([
    { queues: { library: 2 } },
    { queues: { library: null } },
  ]);
});

test("cron expressions read and write in the local time zone", () => {
  // Copenhagen in winter is an hour ahead, New York five hours behind.
  expect(cadence("30 3 * * *", 60)).toBe("Every day at 04:30");
  expect(cadence("30 23 * * 0", 60)).toBe("Every Monday at 00:30");
  expect(cadence("0 2 * * 1", -300)).toBe("Every Sunday at 21:00");
  expect(cadence("37 * * * *", 330)).toBe("Every hour at :07");
  expect(cadence("0 23 5 * *", 60)).toBe("0 23 5 * *");
  expect(cadence("*/15 * * * *", 60)).toBe("Every 15 minutes");
  for (const text of ["30 3 * * *", "30 23 * * 0", "17 */6 * * *", "0 12 5 * *"]) {
    for (const ahead of [0, 60, -300, 330]) {
      expect(cron(timing(text, ahead)!, ahead)).toBe(text);
    }
  }
  const early = { every: "month", step: 1, minute: 15, hour: 0, weekday: 1, day: 5 } as const;
  expect(cron(early, 60)).toBe(undefined);
});

test("people change their own password", async () => {
  const { app, state } = await admin("Server");
  await press(app, "change-password");
  await app.type("id:password-current", "wrong");
  await app.type("id:password-new", "a longer phrase");
  await app.type("id:password-again", "another phrase");
  await press(app, "password-save");
  await app.waitFor("text:The two new passwords differ.");
  await app.clear("id:password-again");
  await app.type("id:password-again", "a longer phrase");
  await press(app, "password-save");
  await app.waitFor("text:The current password is not right.");
  await app.clear("id:password-current");
  await app.type("id:password-current", "owner password");
  await press(app, "password-save");
  await app.waitUntil(() => state.password === "a longer phrase");
  await app.waitUntil(() => !app.shows("id:password-new"));
});

test("people make API tokens, see the secret once and revoke them", async () => {
  const { app, state } = await admin("Server");
  await app.waitFor("text:Home automation");
  await press(app, "token-create");
  await press(app, "token-save");
  await app.waitFor("text:Name the token after the app or script that uses it.");
  await app.type("id:token-name", "Backup script");
  await press(app, "token-lasts-30 days");
  await press(app, "token-save");
  await app.waitFor("id:token-secret");
  await press(app, "token-done");
  await app.waitUntil(() => !app.shows("id:token-secret"));
  expect(app.shows("text:Backup script")).toBe(true);
  expect(state.tokens[0].expires_at).toBeTruthy();
  await press(app, "token-revoke-token-1");
  await app.press("label:Revoke token");
  await app.waitUntil(() => state.tokens.length === 1);
  await app.waitUntil(() => !app.shows("text:Home automation"));

  await press(app, "change-password");
  await app.type("id:password-current", "owner password");
  await app.type("id:password-new", "a longer phrase");
  await app.type("id:password-again", "a longer phrase");
  await press(app, "password-tokens");
  await press(app, "password-save");
  await app.waitUntil(() => state.tokens.length === 0);
});

test("Diagnostics names a paused metadata provider and says who has to act", async () => {
  const { app, state } = await admin("Dashboard");
  state.stoppedProviders = [
    {
      provider: "deezer",
      reason: "requests_refused",
      since: "2026-12-24T07:39:00Z",
      until: "2026-12-24T07:44:00Z",
    },
    { provider: "tmdb", reason: "key_rejected", since: null, until: null },
  ];
  await app.press("id:side-Diagnostics");
  await app.waitFor("id:health-provider-deezer");
  const said = (id: string) => app.accessibility("id:health-provider-" + id)?.name;
  expect(said("deezer")).toContain("Deezer: Look at this. Paused since ");
  expect(said("deezer")).toContain("go on by themselves");
  expect(said("tmdb")).toContain("TMDB: Broken. Paused: it does not accept the key.");
});

test("a folder whose disks hang is named to an administrator, and later as well again", async () => {
  const folder = {
    library_id: "films",
    library: "Films",
    path_id: "one",
    path: "/media/films",
    since: "2026-12-24T07:39:00Z",
  };
  const said = async (until: string | null) => {
    const { app, state } = await admin("Dashboard");
    state.silentDisks = [{ ...folder, until }];
    await app.press("id:side-Diagnostics");
    await app.waitFor("id:health-disks-one");
    return app.accessibility("id:health-disks-one")?.name;
  };
  expect(await said(null)).toContain("Disks of Films: Broken. /media/films does not answer since ");
  expect(await said("2026-12-24T08:02:00Z")).toContain("It is well again.");
});

test("the dashboard opens again in the same visit", async () => {
  const { app } = await admin("Dashboard");
  await app.press("id:side-Diagnostics");
  await app.press("id:side-Dashboard");
  await app.waitFor("Who is playing, what the server is doing and what needs you.");
});

test("each kind of work gets its own hours", async () => {
  expect(timeOfDay("1:30")).toBe("01:30");
  expect(timeOfDay("20.00")).toBe("20:00");
  expect(timeOfDay("0030")).toBe("00:30");
  expect(timeOfDay("24:00")).toBe(undefined);
  // Only a server in another time zone needs its own clock beside the hours.
  const here = -new Date().getTimezoneOffset();
  const now = "2026-12-24T10:00:00Z";
  expect(serverClock({ now, utc_offset_minutes: here })).toBe(undefined);
  if (here !== 330) expect(serverClock({ now, utc_offset_minutes: 330 })).toBe("15:30");

  const { app, state } = await admin("Activity");
  const markers = () => state.workWindows.kinds.find((k) => k.kind === "skip_markers")!;
  await press(app, "edit-markers");
  await press(app, "work-hours-limited");
  await app.clear("id:work-from");
  await app.type("id:work-from", "23:30");
  await press(app, "work-save");
  await app.waitUntil(() => markers().window?.start === "23:30");
  expect(markers().window?.end).toBe("07:00");
  await app.waitFor("id:work-save", { state: "gone" });
  await press(app, "edit-markers");
  await press(app, "work-hours-any");
  await press(app, "work-save");
  await app.waitUntil(() => !markers().window);
});

test("a stream can be paused and gets a message", async () => {
  const { app, state } = await admin("Dashboard");
  const [viewer, owner] = state.playback;
  await press(app, "pause-playback-" + viewer.id);
  await app.waitFor("text:Resume");
  // Each stream has the same buttons, so their names say which one they act on.
  expect(app.accessibility("id:pause-playback-" + viewer.id)?.name)
    .toBe("Resume, " + viewer.title + ", " + viewer.username);
  expect(viewer.player?.paused).toBe(true);
  // The second player is not connected: only Stop can work there.
  expect(app.shows("id:pause-playback-" + owner.id)).toBe(false);
  expect(app.shows("id:stop-playback-" + owner.id)).toBe(true);

  await press(app, "message-playback-" + viewer.id);
  await press(app, "message-send");
  await app.waitFor("text:Write a message first.");
  await app.type("id:message-text", "Restarting in ten minutes");
  await press(app, "message-send");
  await app.waitUntil(() => !app.shows("id:message-text"));
  expect(sent(app, "POST", "/v1/admin/playback/" + viewer.id + "/commands")).toEqual([
    { command: "pause" },
    { command: "message", text: "Restarting in ten minutes" },
  ]);
});

test("the Dashboard names a song played from the device", async () => {
  const state = serverState();
  Object.assign(state.playback[1], { entity_kind: "track", delivered_bytes: 0 });
  const { app } = await admin("Dashboard", state);
  await app.waitUntil(() => shown(app, "Plays from this device"));
  expect(shown(app, "0 B sent")).toBe(false);
});

test("ListenBrainz connects with a good token and disconnects", async () => {
  const { app, state } = await admin("Import and export");
  await press(app, "listenbrainz-connect");
  await app.type("id:listenbrainz-token", "wrong");
  await press(app, "listenbrainz-save");
  await app.waitFor("id:listenbrainz-error");
  await app.clear("id:listenbrainz-token");
  await app.type("id:listenbrainz-token", "listen token");
  await press(app, "listenbrainz-save");
  await app.waitUntil(() => shown(app, "Connected as owner_lb"));
  await press(app, "listenbrainz-disconnect");
  await press(app, "confirm-action");
  await app.waitUntil(() => state.scrobbling.listenbrainz === null);
  await app.waitFor("id:listenbrainz-connect");
});

test("a song found by its sound shows why it needs a choice, and a refused key is reported", async () => {
  const state = serverState();
  state.fingerprints = { status: "refused", tried: 412, matched: 371, waiting: 26 };
  const song = state.lookups[0]!;
  const choice = "e0000000-0000-4000-8000-000000000011";
  state.lookups.unshift({
    ...song,
    id: "c0000000-0000-4000-8000-000000000011",
    kind: "track",
    title: "Brutal Method",
    candidates: [{
      candidate: choice,
      kind: "recording",
      title: "Brutal Method (Live)",
      recording: {
        score: 0.97,
        title: "Brutal Method (Live)",
        artists: ["Andy The Core"],
        duration_ms: 214000,
        release_groups: [{
          id: "e0000000-0000-4000-8000-000000000012",
          title: "Live at Dominator",
          primary_type: "Album",
        }],
      },
    }],
    fingerprint_candidates: [{
      choice,
      score: 0.97,
      duration_difference_ms: 400,
      agreed: ["duration", "artist"],
      held: ["version"],
    }],
  });
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await settings(app, "Dashboard");
  await app.waitFor("id:need-fingerprints");
  expect(shown(app, "Key refused")).toBe(true);
  await press(app, "need-fingerprints");
  await press(app, "fold-lookups-fold");
  await press(app, "choose-match-c0000000-0000-4000-8000-000000000011");
  await app.waitFor("id:choose-0");
  expect(shown(app, "97% sound match")).toBe(true);
  expect(shown(app, "Needs a check: version")).toBe(true);
});

test("the subtitle account is stored, checked, shared out and removed, and never shown", async () => {
  const state = serverState();
  const now = { configured: false, downloads_per_account_and_day: 20 };
  const path = origin + "/v1/admin/subtitles";
  const answer = () => ({ body: JSON.stringify(now) });
  const app = await open("../App.tsx", {
    ...wide,
    network: {
      ["GET " + path + "/account"]: () => ({
        body: JSON.stringify({ configured: true, working: true, downloads_left: 7 }),
      }),
      ["GET " + path]: answer,
      ["PUT " + path]: () => {
        now.configured = true;
        return answer();
      },
      ["PATCH " + path]: (request) => {
        Object.assign(now, JSON.parse(request.body ?? "{}"));
        return answer();
      },
      ["DELETE " + path]: () => {
        now.configured = false;
        return { status: 204 };
      },
      // The first route that fits answers.
      ...network(state),
    },
    storage: signedInStorage,
  });
  await settings(app, "Metadata");
  await press(app, "fold-subtitles-fold");
  await app.waitFor("id:subtitle-account-edit");
  expect(app.texts()).toContain("No account");
  expect(app.shows("id:check-subtitle-account")).toBe(false);
  await app.press("id:subtitle-account-edit");
  await app.type("id:subtitle-api-key", " secret-key ");
  await app.type("id:subtitle-username", "viewer");
  await app.press("id:subtitle-account-save");
  expect(app.texts()).toContain("Enter the API key, the user name and the password.");
  await app.type("id:subtitle-password", "secret-word");
  await app.press("id:subtitle-account-save");
  await app.waitUntil(() => app.texts().includes("Set up"));
  expect(sent(app, "PUT", "/v1/admin/subtitles")).toEqual([
    { api_key: "secret-key", username: "viewer", password: "secret-word" },
  ]);
  expect(shown(app, "secret-key")).toBe(false);

  await app.press("id:check-subtitle-account");
  await app.waitUntil(() => app.texts().includes("The account works. 7 downloads left."));
  await app.clear("id:subtitle-day");
  await app.type("id:subtitle-day", "5");
  await app.press("id:subtitle-day-save");
  await app.waitUntil(() => sent(app, "PATCH", "/v1/admin/subtitles").length === 1);
  expect(sent(app, "PATCH", "/v1/admin/subtitles")).toEqual([{ downloads_per_account_and_day: 5 }]);

  await app.press("id:subtitle-account-edit");
  await app.press("id:subtitle-account-remove");
  await app.waitUntil(() => app.texts().includes("No account"));
});

test("the translation of lyrics gets a key, an order and limits, and never shows a key", async () => {
  const state = serverState();
  const settingsNow = {
    order: ["deepl", "google"],
    characters_per_month: 450_000,
    characters_per_account_and_day: 20_000,
    translators: [
      { name: "deepl", label: "DeepL", state: "no_key", characters_this_month: 0 },
      { name: "google", label: "Google Translate", state: "key_refused", characters_this_month: 1 },
    ],
  };
  const path = origin + "/v1/admin/translation";
  const answer = () => ({ body: JSON.stringify(settingsNow) });
  const app = await open("../App.tsx", {
    ...wide,
    network: {
      ["GET " + path]: answer,
      ["PUT " + path]: (request) => {
        Object.assign(settingsNow, JSON.parse(request.body ?? "{}"));
        return answer();
      },
      ["PUT " + path + "/deepl/key"]: () => {
        settingsNow.translators[0].state = "ready";
        return answer();
      },
      // The first route that fits answers.
      ...network(state),
    },
    storage: signedInStorage,
  });
  await settings(app, "Metadata");
  await press(app, "fold-translation-fold");
  await app.waitFor("id:translator-key-deepl");
  expect(app.texts()).toContain("Key refused");
  expect(app.texts()).toContain("1 character this month");
  await app.press("id:translator-key-deepl");
  await app.press("id:translation-key-save");
  expect(app.texts()).toContain("Enter the API key.");
  await app.type("id:translation-key", " secret-key ");
  await app.press("id:translation-key-save");
  await app.waitUntil(() => app.texts().includes("Ready"));
  expect(sent(app, "PUT", "/v1/admin/translation/deepl/key")).toEqual([{ key: "secret-key" }]);
  expect(shown(app, "secret-key")).toBe(false);

  await app.press("id:translation-first-google");
  await app.clear("id:translation-day");
  await app.type("id:translation-day", "many");
  await app.press("id:translation-save");
  expect(app.texts()).toContain("Enter each limit as a whole number.");
  await app.clear("id:translation-day");
  await app.type("id:translation-day", "5000");
  await app.press("id:translation-save");
  await app.waitUntil(() => sent(app, "PUT", "/v1/admin/translation").length === 1);
  expect(sent(app, "PUT", "/v1/admin/translation")[0]).toEqual({
    order: ["google", "deepl"],
    characters_per_month: 450_000,
    characters_per_account_and_day: 5000,
  });
});

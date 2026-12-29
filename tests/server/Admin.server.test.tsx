import { type App, expect } from "nsh/test";
import type {
  AdminLibrary,
  Attempt,
  Issue,
  Job,
  LibraryPath,
  Lookup,
  Playback,
  Schedule,
  SignIn,
  SonicLibrary,
  SupportReport,
  User,
} from "../../api/types";
import type { Schema } from "../../api/client";
import { openArea } from "../support/settings";
import { waitFor } from "../support/library";
import {
  accounts,
  isolatedServerTest,
  openClient,
  seededItem,
  serverAction,
  serverApp,
  serverFixture,
  serverRequest,
  serverTarget,
  serverUrl,
  setFaults,
  waitForJob,
} from "../support/server";
import { choose } from "../support/menu";

const wide = { width: 1360, height: 890, platform: "macos" } as const;
const admin = "/v1/admin/";
const web = () => serverTarget() === "web";
const token = (app: App) => app.storage()["heya.token"];
const shown = (app: App, part: string) => app.texts().some((line) => line.includes(part));
const calls = (app: App, method: string, path: string) =>
  app.requests().filter((request) =>
    request.method === method && new URL(request.url).pathname === path
  );
const params = (app: App, path: string) =>
  calls(app, "GET", path).map((request) => new URL(request.url).searchParams);

async function press(app: App, id: string) {
  await waitFor(app, id);
  await app.press("id:" + id);
}

async function settings(app: App, page: string) {
  await press(app, "settings");
  await openArea(app, page);
}

async function adminApp(page?: string) {
  const app = await serverApp("./App.tsx", { ...wide, account: "admin" });
  if (page) await settings(app, page);
  return app;
}

async function api<T>(app: App, path: string, method = "GET", body?: unknown, expected = 200) {
  const result = await serverRequest<T>(method, path, token(app), body);
  if (result.status !== expected) {
    throw new Error(
      `${method} ${path} answered ${result.status} instead of ${expected}: ` +
        JSON.stringify(result.data),
    );
  }
  return result.data;
}

async function library(app: App, name = "Cinema") {
  const row = (await api<AdminLibrary[]>(app, admin + "libraries")).find((item) =>
    item.name === name
  );
  if (!row) throw new Error(`Missing library ${name}`);
  return row;
}

async function login(username: string, password: string) {
  return serverRequest<{ token: string }>("POST", "/v1/sessions", undefined, {
    username,
    password,
    client_name: "Admin tests",
  });
}

async function latestJob(app: App, kind: string, libraryId?: string) {
  const rows = await api<Job[]>(app, admin + "jobs?kind=" + kind + "&limit=100");
  const job = rows.find((row) => !libraryId || row.library_id === libraryId);
  if (!job) throw new Error(`No ${kind} job for ${libraryId ?? "this case"}`);
  return job;
}

async function user(app: App, username: string) {
  const row = (await api<User[]>(app, admin + "users")).find((item) => item.username === username);
  if (!row) throw new Error(`Missing account ${username}`);
  return row;
}

async function menu(app: App, trigger: string, label: string) {
  await press(app, trigger);
  await choose(app, label);
}

async function reloadAccounts(app: App) {
  await press(app, "side-Libraries");
  await press(app, "side-Accounts");
  await waitFor(app, "user-table");
}

isolatedServerTest(
  "signin",
  "sign in through the real API, display grants, and revoke the session on sign-out",
  async () => {
    const { viewer } = await accounts();
    const app = await openClient("../../App.tsx", { ...wide, network: "live" });
    await settings(app, "Server");
    await app.clear("id:server-address");
    await app.type("id:server-address", serverUrl());
    await app.type("id:server-username", viewer.username);
    await app.type("id:server-password", viewer.password);
    await press(app, "sign-in");
    await waitFor(app, "connection");
    await app.waitUntil(() => shown(app, "Cinema"));
    const session = token(app);
    expect(!!session).toBe(true);
    expect(shown(app, session) || shown(app, viewer.password)).toBe(false);
    expect(app.storage()["heya.server"]).toBe(serverUrl());
    expect(calls(app, "POST", "/v1/sessions").length).toBe(1);
    await press(app, "sign-out");
    await waitFor(app, "sign-in");
    expect((await serverRequest("GET", "/v1/sessions/current", session)).status).toBe(401);
    expect(token(app)).toBeUndefined();
    expect(app.value("id:server-address")).toBe(serverUrl());
    await press(app, "forget-server");
    await app.waitUntil(() => app.storage()["heya.server"] === undefined);
  },
);

isolatedServerTest(
  "login-errors",
  "wrong credentials, a dropped connection, and plain HTTP have separate messages",
  async () => {
    const { viewer } = await accounts();
    const app = await openClient("../../App.tsx", { ...wide, network: "live" });
    await settings(app, "Server");
    await app.clear("id:server-address");
    await app.type("id:server-address", "http://192.0.2.1:8080");
    expect(shown(app, "This address uses HTTP")).toBe(true);
    await app.clear("id:server-address");
    await app.type("id:server-address", serverUrl());
    await app.type("id:server-username", viewer.username);
    await app.type("id:server-password", "incorrect test password");
    await press(app, "sign-in");
    await waitFor(app, "sign-in-error");
    expect(shown(app, "The username or password is wrong")).toBe(true);
    await setFaults({ method: "POST", path: "/v1/sessions", drop: true });
    await press(app, "sign-in");
    await app.waitUntil(() => shown(app, "No Heya server answers"), { timeout: 10000 });
    expect(token(app)).toBeUndefined();
  },
);

isolatedServerTest(
  "dashboard",
  "the dashboard refreshes active scans, pages activity, and recovers stale data",
  async () => {
    const app = await adminApp("Dashboard");
    const scanRoute = admin + "scans";
    const route = admin + "overview";
    await waitFor(app, "load-cpu");
    const active = await api<Attempt[]>(app, scanRoute + "?active=true");
    const cinema = active.find((scan) => scan.library === "Cinema");
    if (!cinema) throw new Error("Missing active Cinema scan");
    await waitFor(app, "scan-" + cinema.id);
    expect(app.accessibility("role:progressbar[Cinema scan in progress]")?.busy).toBe(true);
    await serverAction("advance_scan");
    await app.waitUntil(() => shown(app, "No scan is running."), { timeout: 12000 });
    expect(app.shows("id:scan-" + cinema.id)).toBe(false);
    const pollsBeforeLeaving = params(app, scanRoute);
    expect(pollsBeforeLeaving.length).toBeGreaterThan(1);
    expect(pollsBeforeLeaving.every((query) => query.get("active") === "true")).toBe(true);
    await setFaults({ path: route, status: 500 });
    // The dashboard asks for its figures every half minute.
    await app.waitFor("id:overview-stale", { timeout: 40_000 });
    expect(shown(app, "Showing data from")).toBe(true);
    expect(app.shows("id:load-cpu")).toBe(true);
    await setFaults();
    await press(app, "overview-retry");
    await app.waitFor("id:overview-stale", { state: "gone" });
    await app.scroll("id:page", 4000);
    await press(app, "activity-more");
    await app.waitUntil(() => params(app, admin + "activity").some((query) => query.has("before")));
    expect(params(app, admin + "activity").at(-1)?.get("limit")).toBe("50");
    await press(app, "side-Appearance");
    const playing = admin + "playback";
    const polls = calls(app, "GET", playing).length;
    expect(polls).toBeGreaterThan(1);
    // What plays is asked for every five seconds, and only on the dashboard.
    await app.wait(5500);
    expect(calls(app, "GET", playing).length).toBe(polls);
  },
);

isolatedServerTest(
  "scan",
  "a UI scan queues with its options, runs on a worker, and publishes a report",
  async () => {
    const app = await adminApp("Libraries");
    const { id, last_scan: previous } = await library(app);
    const path = admin + "libraries/" + id + "/scans";
    await press(app, "open-library-" + id);
    await press(app, "detail-rescan");
    await press(app, "scan-reprobe");
    await press(app, "scan-start");
    await app.waitUntil(() => calls(app, "POST", path).length > 0);
    expect(app.accessibility("id:library-tab-settings")?.selected).toBe(true);
    expect(JSON.parse(calls(app, "POST", path)[0].body ?? "null")).toEqual({
      reprobe: true,
      verify: false,
    });
    const job = await latestJob(app, "library_scan", id);
    expect(job.state).toBe("available");
    await waitFor(app, "tracker-stage-" + job.id);
    expect(app.accessibility("id:tracker-stage-" + job.id)?.name).toBe("Waiting");
    await serverAction("start_worker");
    const finished = await waitForJob<Job>(job.id, token(app), 40);
    expect(finished.state).toBe("completed");
    const [scan] = await api<Attempt[]>(app, admin + "scans?library_id=" + id + "&limit=1");
    expect(scan.id).not.toBe(previous?.id);
    expect(scan.library_id).toBe(id);
    expect(scan.outcome).toBe("completed");
    expect(scan.finished_at).toBeTruthy();
    expect(scan.changed_count).toBeGreaterThan(0);
    await app.waitUntil(
      () => app.accessibility("id:tracker-stage-" + job.id)?.name === "Completed",
      { timeout: 12000 },
    );
  },
);

isolatedServerTest(
  "registration",
  "register an approved folder and show the last offline attempt",
  async () => {
    const app = await adminApp("Libraries");
    const cinema = await library(app);
    await waitFor(app, "library-state-" + cinema.id);
    expect(app.accessibility("id:library-state-" + cinema.id)?.name).toBe("Folder offline");
    expect(cinema.last_scan?.outcome).toBe("failed");
    expect(cinema.last_scan?.summary).toBe("root_offline");
    await press(app, "add-library");
    await app.type("id:new-library-name", "Recent Films");
    await press(app, "new-library-kind-movies");
    await app.clear("id:new-library-folder");
    const path = serverFixture("root");
    await app.type("id:new-library-folder", path);
    await press(app, "add-library-save");
    await app.waitUntil(() => shown(app, "Recent Films"));
    const registered = await library(app, "Recent Films");
    expect(registered.paths.map(({ storage, path }) => ({ storage, path }))).toEqual([
      { storage: "local", path },
    ]);
    const body: Schema["NewLibrary"] = {
      name: "Recent Films",
      kind: "movies",
      paths: [{ storage: "local", path }],
    };
    expect(JSON.parse(calls(app, "POST", admin + "libraries")[0].body ?? "null")).toEqual(body);
  },
);

isolatedServerTest(
  "registration-disabled",
  "without a root restriction, register an absolute local folder",
  async () => {
    const app = await adminApp("Libraries");
    expect(await api<string[]>(app, admin + "roots")).toEqual([]);
    expect(shown(app, "Allowed local folders")).toBe(false);
    await press(app, "add-library");
    await waitFor(app, "new-library-folder");
    await app.type("id:new-library-name", "Unrestricted Films");
    const path = serverFixture("root");
    await app.type("id:new-library-folder", path);
    await press(app, "add-library-save");
    await app.waitUntil(() => shown(app, "Unrestricted Films"));
    expect((await library(app, "Unrestricted Films")).paths[0].path).toBe(path);
  },
);

isolatedServerTest(
  "jobs",
  "pause and resume queues and read back a real job cancellation and retry",
  async () => {
    const app = await adminApp("Activity");
    const lib = await library(app);
    for (const work of ["library", "maintenance", "markers", "sonic"]) {
      await waitFor(app, "edit-" + work);
    }
    await serverAction("start_worker");
    // Work that rests offers Run now on its row, and Pause behind Edit.
    await press(app, "edit-sonic");
    await press(app, "work-toggle");
    await press(app, "resume-sonic");
    await press(app, "confirm-action");
    await app.waitFor("id:resume-sonic", { state: "gone" });
    await press(app, "edit-library");
    await press(app, "work-toggle");
    await waitFor(app, "resume-library");
    const { job_id: job } = await api<Schema["Queued"]>(
      app,
      admin + "libraries/" + lib.id + "/scans",
      "POST",
      {},
      202,
    );
    // The worker makes jobs of its own, which push this one down the list.
    await press(app, "activity-jobs");
    if (!web()) {
      await menu(app, "job-queue", "Library scans");
      // The choice draws the list again: wait for that one, not for the row of the old list.
      await app.waitUntil(() =>
        params(app, admin + "jobs").some((query) => query.get("queue") === "library")
      );
    }
    await press(app, "cancel-job-" + job);
    await press(app, "confirm-action");
    await waitFor(app, "activity-outcome");
    expect((await api<Job>(app, admin + "jobs/" + job)).state).toBe("cancelled");
    await press(app, "retry-job-" + job);
    await app.waitUntil(() => shown(app, "runs again ("));
    expect((await api<Job>(app, admin + "jobs/" + job)).state).toBe("available");
  },
);

isolatedServerTest(
  "schedules",
  "run a schedule, refuse a duplicate, and save a paused schedule's expression",
  async () => {
    const app = await adminApp("Activity");
    await press(app, "run-maintenance");
    await app.waitUntil(() => shown(app, "Cleanup starts now."));
    // The row offers Pause while the job waits, so the server is asked directly.
    await api(app, admin + "schedules/cleanup/runs", "POST", {}, 409);
    const job = await latestJob(app, "maintenance");
    await api(app, admin + "schedules/cleanup", "PUT", { enabled: true }, 204);
    await press(app, "side-Accounts");
    await openArea(app, "Activity");
    await press(app, "edit-maintenance");
    await press(app, "schedule-every-cron");
    await app.clear("id:schedule-expression");
    await app.type("id:schedule-expression", "5 4 * * *");
    await press(app, "work-save");
    await app.waitFor("id:work-save", { state: "gone" });
    await press(app, "edit-maintenance");
    // The window says the times in words and in local time.
    await app.waitUntil(() => shown(app, "Every day at"));
    await press(app, "work-automatic");
    await press(app, "work-save");
    await app.waitFor("id:work-save", { state: "gone" });
    const schedule = (await api<Schedule[]>(app, admin + "schedules")).find((row) =>
      row.name === "cleanup"
    );
    expect(schedule?.enabled).toBe(false);
    expect(schedule?.expression).toBe("5 4 * * *");
    await serverAction("start_worker");
    await waitForJob<Job>(job.id, token(app));
  },
);

isolatedServerTest(
  "metadata-choice",
  "a stale metadata choice refreshes and a real catalog UUID queues the lookup",
  async () => {
    const app = await adminApp("Online lookups");
    const item = seededItem("blade-runner");
    const retry = seededItem("blade-runner-2049");
    await press(app, "fold-lookups-fold");
    await press(app, "choose-match-" + item);
    await waitFor(app, "choose-1");
    expect(app.enabled("id:choose-1")).toBe(false);
    await serverAction("advance_metadata");
    await press(app, "choose-0");
    await waitFor(app, "choose-error");
    expect(shown(app, "This choice is out of date (HTTP 409)")).toBe(true);
    await app.waitUntil(() => shown(app, "Blade Runner (updated)"));
    await app.waitUntil(() => app.enabled("id:choose-0"));
    await press(app, "choose-0");
    await waitFor(app, "metadata-outcome");
    expect((await api<Lookup>(app, admin + "metadata/" + item)).state).toBe("queued");
    await press(app, "lookup-state-failed");
    await press(app, "retry-lookup-" + retry);
    await app.waitUntil(() => shown(app, "Heya looks for "));
    expect((await api<Lookup>(app, admin + "metadata/" + retry)).state).toBe("queued");
  },
);

isolatedServerTest(
  "password",
  "password reset uses UTF-8 byte limits and invalidates the old password",
  async () => {
    const { viewer } = await accounts();
    const app = await adminApp("Accounts");
    const account = await user(app, viewer.username);
    const path = admin + "users/" + account.id;
    const prior = await login(viewer.username, viewer.password);
    expect(prior.status).toBe(200);
    const password = "æøåæøå";
    const overlong = "ø".repeat(513);
    if (web()) {
      await waitFor(app, "edit-user-" + viewer.username);
      await api(app, path, "PATCH", { password: overlong }, 400);
      await api(app, path, "PATCH", { password }, 204);
    } else {
      if (serverTarget() === "macos") await api(app, path, "PATCH", { password: overlong }, 400);
      await press(app, "edit-user-" + viewer.username);
      await press(app, "user-tab-account");
      await app.scroll("id:user-scroll", 1200);
      await press(app, "user-password");
      await waitFor(app, "reset-password");
      if (serverTarget() === null) {
        await app.paste("id:reset-password", { text: overlong });
        await press(app, "reset-save");
        expect(shown(app, "Password is too long")).toBe(true);
        expect(calls(app, "PATCH", path).length).toBe(0);
        await app.clear("id:reset-password");
      }
      await app.type("id:reset-password", password);
      await press(app, "reset-save");
      await app.waitFor("id:reset-save", { state: "gone" });
      expect(calls(app, "PATCH", path).length).toBe(1);
    }
    expect((await login(viewer.username, viewer.password)).status).toBe(401);
    expect((await login(viewer.username, password)).status).toBe(200);
    expect((await serverRequest("GET", "/v1/sessions/current", prior.data.token)).status).toBe(401);
  },
);

isolatedServerTest(
  "accounts",
  "create an account, replace its grants, protect the current admin, and revoke a real session",
  async () => {
    const { admin: owner, viewer } = await accounts();
    const app = await adminApp("Accounts");
    await press(app, "create-user");
    await app.type("id:new-username", "test-reader");
    await press(app, "create-user-save");
    expect(shown(app, "Enter a password.")).toBe(true);
    expect(calls(app, "POST", admin + "users").length).toBe(0);
    await app.clear("id:new-password");
    const password = "temporary reader password";
    await app.type("id:new-password", password);
    await press(app, "create-user-save");
    // The new account opens at once, to choose its libraries.
    await waitFor(app, "user-save");
    expect(shown(app, password)).toBe(false);
    const shelf = await library(app, "Shelf");
    const created = await user(app, "test-reader");
    await press(app, "grant-" + shelf.id);
    await press(app, "user-save");
    await app.waitFor("id:user-save", { state: "gone" });
    expect(JSON.parse(calls(app, "PATCH", admin + "users/" + created.id)[0].body ?? "null"))
      .toEqual({ library_ids: [shelf.id] });
    const reader = await user(app, "test-reader");
    expect(reader.library_ids).toEqual([shelf.id]);
    const registered = await login("test-reader", password);
    expect(registered.status).toBe(200);
    const visible = await serverRequest<{ id: string }[]>(
      "GET",
      "/v1/libraries",
      registered.data.token,
    );
    expect(visible.data.map((row) => row.id)).toEqual([shelf.id]);

    const other = await login(viewer.username, viewer.password);
    expect(other.status).toBe(200);
    const sessions = await api<SignIn[]>(app, admin + "sessions");
    const session = sessions.find((row) => row.username === viewer.username)!;
    await reloadAccounts(app);
    await press(app, "users-tab-devices");
    await press(app, "revoke-" + session.id);
    await waitFor(app, "confirm-action");
    expect(shown(app, "What it plays stops, and signing in again there needs the password.")).toBe(
      true,
    );
    await press(app, "confirm-action");
    await app.waitFor("id:revoke-" + session.id, { state: "gone" });
    await press(app, "users-tab-accounts");
    expect((await serverRequest("GET", "/v1/sessions/current", other.data.token)).status).toBe(401);
    await press(app, "edit-user-" + viewer.username);
    await press(app, "user-tab-account");
    expect(app.shows("id:state-" + viewer.username)).toBe(false);
    await press(app, "user-enabled");
    await press(app, "user-save");
    await press(app, "confirm-action");
    await app.waitFor("id:user-save", { state: "gone" });
    await app.waitUntil(() =>
      app.accessibility("id:state-" + viewer.username)?.name === "Disabled"
    );
    expect((await login(viewer.username, viewer.password)).status).toBe(401);
    const self = await user(app, owner.username);
    await api(app, admin + "users/" + self.id, "PATCH", { enabled: false }, 409);
    await press(app, "edit-user-" + owner.username);
    await press(app, "user-tab-account");
    expect(app.enabled("id:user-enabled")).toBe(false);
    expect(app.shows("id:user-delete")).toBe(false);
  },
);

isolatedServerTest(
  "age-limit",
  "an age limit hides unrated titles from an account until it is lifted",
  async () => {
    const { viewer } = await accounts();
    const app = await serverApp("./App.tsx", { ...wide, account: "admin" });
    const session = await login(viewer.username, viewer.password);
    const titles = async () =>
      (await serverRequest<{ roots: number }[]>("GET", "/v1/libraries", session.data.token)).data
        .reduce((n, l) => n + l.roots, 0);
    const before = await titles();
    expect(before).toBeGreaterThan(0);
    await settings(app, "Accounts");
    const choose = async (limit: string) => {
      await press(app, "edit-user-" + viewer.username);
      await press(app, "user-tab-access");
      await press(app, limit);
      await press(app, "user-save");
      await app.waitFor("id:user-save", { state: "gone" });
    };
    await choose("limit-age-13");
    const limited = (await user(app, viewer.username)).age;
    expect(limited.max_age).toBe(13);
    expect(limited.show_unrated).toBe(false);
    // The fixture titles carry no rating.
    expect(await titles()).toBeLessThan(before);
    await choose("limit-age-0");
    expect((await user(app, viewer.username)).age.max_age ?? null).toBe(null);
    expect(await titles()).toBe(before);
  },
);

isolatedServerTest(
  "permissions",
  "a viewer gets the real 403, then a revoked session gets sent to sign-in",
  async () => {
    const app = await serverApp("./App.tsx", { ...wide, account: "viewer" });
    await settings(app, "Appearance");
    // The menu leaves Administration out, and the server refuses it as well.
    await app.waitUntil(() => !shown(app, "Accounts"));
    expect((await serverRequest("GET", "/v1/admin/users", token(app))).status).toBe(403);
    await api(app, "/v1/sessions/current", "DELETE", undefined, 204);
    await settings(app, "Statistics");
    await app.waitUntil(() => shown(app, "Sign in again"));
    expect(token(app)).toBeUndefined();
    expect(app.storage()["heya.server"]).toBe(serverUrl());
  },
);

isolatedServerTest(
  "streaming",
  "stopping an actual playback session asks first and removes it from the server",
  async () => {
    const credentials = (await accounts()).viewer;
    const viewer = await login(credentials.username, credentials.password);
    const stream = await serverRequest<{ id: string }>(
      "POST",
      "/v1/files/" + serverFixture("file") + "/playback",
      viewer.data.token,
      {},
    );
    expect(stream.status).toBe(201);
    const id = stream.data.id;
    const app = await adminApp("Dashboard");
    await press(app, "stop-playback-" + id);
    expect(shown(app, "Admin Film")).toBe(true);
    expect(calls(app, "DELETE", admin + "playback/" + id).length).toBe(0);
    await press(app, "confirm-action");
    await app.waitFor("id:stop-playback-" + id, { state: "gone" });
    expect((await api<Playback[]>(app, admin + "playback")).some((row) => row.id === id)).toBe(
      false,
    );
  },
);

isolatedServerTest("sonic", "both admin entry points queue real music-analysis work", async () => {
  const app = await adminApp("Music settings");
  const records = await library(app, "Records");
  const path = admin + "libraries/" + records.id + "/sonic";
  await press(app, "analyze-" + records.id);
  // On at the first time. Without a failed song there is nothing to try again.
  await app.waitUntil(() => app.enabled("id:sonic-start"));
  expect(app.accessibility("id:sonic-auto")?.checked).toBe("true");
  expect(app.shows("id:sonic-retry")).toBe(false);
  await press(app, "sonic-auto");
  await press(app, "sonic-start");
  await app.waitUntil(() => shown(app, "Heya now listens to the songs of Records"));
  expect(JSON.parse(calls(app, "POST", path)[0].body ?? "null")).toEqual({
    retry: false,
    scheduled: false,
  });
  const record = (await api<SonicLibrary[]>(app, admin + "sonic")).find((row) =>
    row.library_id === records.id
  );
  expect(record?.scheduled).toBe(false);
  expect(record?.queued).toBeGreaterThan(0);
  expect((await latestJob(app, "sonic_analysis", records.id)).state).toBe("available");
  await press(app, "side-Libraries");
  await press(app, "open-library-" + records.id);
  await press(app, "sonic-" + records.id);
  await app.waitUntil(() => app.enabled("id:sonic-start"));
  await press(app, "sonic-start");
  await app.waitUntil(() => calls(app, "POST", path).length === 2);
  expect(JSON.parse(calls(app, "POST", path)[1].body ?? "null")).toEqual({
    retry: false,
    scheduled: false,
  });
  await press(app, "library-back-to-grid");
  const cinema = await library(app);
  await press(app, "open-library-" + cinema.id);
  expect(app.shows("id:sonic-" + cinema.id)).toBe(false);
});

isolatedServerTest(
  "diagnostics",
  "resource tables use real process samples and diagnostics copies the returned report",
  async () => {
    const app = await adminApp("Dashboard");
    await serverAction("start_worker");
    const data = await api<{ instance_id: string }[]>(app, admin + "resources");
    expect(new Set(data.map((row) => row.instance_id)).size).toBeGreaterThan(1);
    const instance = data[0].instance_id;
    await openArea(app, "System");
    await waitFor(app, "resource-table-" + instance);
    await openArea(app, "Support report");
    await waitFor(app, "report-ffmpeg");
    const report = await api<SupportReport>(app, admin + "diagnostics");
    await press(app, "report-copy");
    await waitFor(app, "report-copied");
    const copied = JSON.parse(app.clipboard() ?? "{}");
    expect(copied.version).toBe(report.version);
    expect(copied.model_version).toBe(report.model_version);
  },
);

isolatedServerTest(
  "narrow",
  "the real Jobs table and Libraries cards adapt when the settings index opens on a narrow window",
  async () => {
    const app = await adminApp("Libraries");
    const all = await api<AdminLibrary[]>(app, admin + "libraries");
    const columns = () =>
      new Set(
        all.map((row) => app.layout("id:library-" + row.id)?.x).filter((x) => x !== undefined),
      ).size;
    await waitFor(app, "library-" + all[0].id);
    expect(columns()).toBeGreaterThan(1);
    const cinema = await library(app);
    const { job_id: job } = await api<Schema["Queued"]>(
      app,
      admin + "libraries/" + cinema.id + "/scans",
      "POST",
      {},
      202,
    );
    await app.press("id:tab-Home");
    await app.setViewport(420, 860);
    await press(app, "settings");
    await press(app, "settings-index");
    expect(app.shows("id:settings-Appearance")).toBe(true);
    await press(app, "settings-Dashboard");
    await press(app, "area-Activity");
    await press(app, "activity-jobs");
    // The list draws only the rows in view, and a narrow window has the queues above it.
    await waitFor(app, "job-table");
    if (!app.shows("id:job-table-" + job)) await app.scroll("id:page", 9000);
    await waitFor(app, "job-table-" + job);
    expect(app.layout("id:job-table-" + job)!.width).toBeLessThanOrEqual(420);
    expect(app.shows("id:cancel-job-" + job)).toBe(true);
    await press(app, "settings-index");
    await press(app, "settings-Libraries");
    await waitFor(app, "library-" + all[0].id);
    expect(columns()).toBe(1);
  },
);

isolatedServerTest(
  "relocate",
  "add and move an empty folder, scan it explicitly, and confirm library removal",
  async () => {
    const app = await adminApp("Libraries");
    const lib = await library(app);
    const path = admin + "libraries/" + lib.id;
    const empty = serverFixture("empty_root");
    const root = serverFixture("root");
    await press(app, "open-library-" + lib.id);
    await press(app, "library-tab-settings");
    await press(app, "library-add-path");
    await app.clear("id:library-path-folder");
    await app.type("id:library-path-folder", empty);
    await press(app, "library-path-save");
    await app.waitUntil(() => shown(app, "Folder added."));
    expect(JSON.parse(calls(app, "POST", path + "/paths")[0].body ?? "null")).toEqual({
      storage: "local",
      path: empty,
    });
    const added = (await library(app)).paths.find((folder) => folder.path === empty);
    if (!added) throw new Error("Missing added folder " + empty);
    await app.waitUntil(() => calls(app, "POST", path + "/scans").length === 1);
    const folderRoute = path + "/paths/" + added.id;
    await press(app, "edit-path-" + added.id);
    await app.clear("id:library-path-folder");
    await app.type("id:library-path-folder", root);
    await press(app, "library-path-save");
    await app.waitUntil(() => shown(app, "Folder updated."));
    expect(JSON.parse(calls(app, "PATCH", folderRoute)[0].body ?? "null")).toEqual({
      storage: "local",
      path: root,
    });
    const moved = await api<LibraryPath>(app, folderRoute);
    expect(moved.id).toBe(added.id);
    expect(moved.path).toBe(root);
    // Adding a folder starts one scan. Moving it must not start another.
    expect(calls(app, "POST", path + "/scans").length).toBe(1);

    await press(app, "library-tab-overview");
    await press(app, "detail-scan");
    await app.waitUntil(() => shown(app, "The scan starts soon."));
    expect(calls(app, "POST", path + "/scans").length).toBe(2);
    const job = await latestJob(app, "library_scan", lib.id);
    await serverAction("start_worker");
    expect((await waitForJob<Job>(job.id, token(app), 35)).state).toBe("completed");
    const scanned = await library(app);
    expect(scanned.last_scan?.id).not.toBe(lib.last_scan?.id);
    expect(scanned.last_scan?.outcome).toBe("completed");
    expect(scanned.last_scan?.added_count).toBeGreaterThan(0);

    await press(app, "library-tab-settings");
    await waitFor(app, "library-remove");
    await app.scroll("id:library-detail-scroll", 1000);
    await press(app, "library-remove");
    expect(shown(app, "Your media files stay where they are")).toBe(true);
    expect(calls(app, "DELETE", path).length).toBe(0);
    await press(app, "confirm-action");
    await app.waitUntil(() => shown(app, "Library removed. Your media files are still there."));
    await app.waitFor("id:open-library-" + lib.id, { state: "gone" });
    expect((await api<AdminLibrary[]>(app, admin + "libraries")).some((row) => row.id === lib.id))
      .toBe(false);
  },
);

isolatedServerTest(
  "delete-account",
  "account deletion removes only the chosen account",
  async () => {
    const { admin: owner, viewer } = await accounts();
    const app = await adminApp("Accounts");
    const account = await user(app, viewer.username);
    const path = admin + "users/" + account.id;
    const trigger = "edit-user-" + viewer.username;
    const ask = async () => {
      await press(app, trigger);
      await press(app, "user-tab-account");
      await app.scroll("id:user-scroll", 1200);
      await press(app, "user-delete");
    };
    await ask();
    await waitFor(app, "confirm-cancel");
    expect(shown(app, "watch progress, history and lists")).toBe(true);
    await press(app, "confirm-cancel");
    expect(calls(app, "DELETE", path).length).toBe(0);
    await ask();
    await press(app, "confirm-action");
    await app.waitFor("id:" + trigger, { state: "gone" });
    const users = await api<User[]>(app, admin + "users");
    expect(users.map((row) => row.username)).toEqual([owner.username]);
  },
);

isolatedServerTest(
  "fix-match",
  "an administrator finds another match from the menu of a movie, an ordinary account cannot",
  async () => {
    const menu = async (app: App) => {
      // The administrator also sees the paging library. Open the same title
      // for both accounts, regardless of which shelves Home loads first.
      await press(app, "search");
      await waitFor(app, "query");
      await app.type("id:query", "Blade Runner");
      await press(app, "result-" + seededItem("blade-runner"));
      await press(app, "movie-more");
    };
    const viewer = await serverApp("./App.tsx", wide);
    await menu(viewer);
    // A movie always offers subtitles. Pictures needs more than one backdrop.
    await viewer.waitFor("id:action-Subtitles");
    expect(shown(viewer, "Fix match")).toBe(false);
    const app = await serverApp("./App.tsx", { ...wide, account: "admin" });
    await menu(app);
    await app.waitFor("text:Fix match", { timeout: 10000 });
    await app.press("text:Fix match");
    await waitFor(app, "review-find");
    expect(app.shows("id:review-entity")).toBe(false);
    // The disposable server has no metadata service.
    await press(app, "review-search");
    await app.waitUntil(() => shown(app, "The metadata service does not answer."));
    await press(app, "review-advanced");
    await waitFor(app, "review-entity");
  },
);

isolatedServerTest(
  "metadata-refresh",
  "recheck a matched item and library without making a new lookup",
  async () => {
    const app = await adminApp("Online lookups");
    const item = seededItem("blade-runner");
    await press(app, "fold-lookups-fold");
    await press(app, "lookup-state-ready");
    await press(app, "recheck-" + item);
    await app.waitUntil(() => shown(app, "Heya looks up 1 title again."));
    expect((await api<Lookup>(app, admin + "metadata/" + item)).refresh_pending).toBe(true);
    await app.waitUntil(() => !app.enabled("id:recheck-" + item));
    const cinema = await library(app);
    const matched = () =>
      api<Lookup[]>(app, admin + "metadata?state=ready&library_id=" + cinema.id + "&limit=100");
    const remaining =
      (await matched()).filter((row) => row.entity_id && !row.refresh_pending).length;
    expect(remaining).toBeGreaterThan(0);
    if (web()) {
      const path = admin + "libraries/" + cinema.id + "/metadata/refresh";
      expect((await api<{ queued: number }>(app, path, "POST", undefined, 202)).queued).toBe(
        remaining,
      );
      expect((await api<{ queued: number }>(app, path, "POST", undefined, 202)).queued).toBe(0);
    } else {
      await menu(app, "lookup-library", "Cinema");
      await press(app, "recheck-library");
      await app.waitUntil(() => shown(app, "Heya looks up " + remaining + " title"));
      await press(app, "recheck-library");
      await app.waitUntil(() => shown(app, "Nothing new to look up."));
    }
    expect((await matched()).every((row) => row.refresh_pending)).toBe(true);
    expect(calls(app, "POST", admin + "metadata/" + item + "/retry").length).toBe(0);
  },
);

isolatedServerTest(
  "markers",
  "request intro and credit detection and read the finished job from the API",
  async () => {
    const app = await adminApp("Libraries");
    const lib = serverFixture("library");
    await press(app, "open-library-" + lib);
    await press(app, "markers-" + lib);
    await app.waitUntil(() => shown(app, "See how far it is in Activity."));
    const job = await latestJob(app, "detect_markers", lib);
    await serverAction("start_worker");
    const finished = await waitForJob<Job>(job.id, token(app), 40);
    expect(typeof finished.marker_processed).toBe("number");
    await press(app, "library-back-to-grid");
    const cinema = await library(app);
    await press(app, "open-library-" + cinema.id);
    await waitFor(app, "markers-" + cinema.id);
    await openArea(app, "Activity");
    await press(app, "activity-jobs");
    await waitFor(app, "job-table");
    if (!web()) await menu(app, "job-queue", "Intros and credits");
    await waitFor(app, "job-table-" + job.id);
    await app.waitUntil(() => shown(app, "checked"));
  },
);

isolatedServerTest(
  "library-detail",
  "library detail reads scan history and issues, and sends only changed settings",
  async () => {
    const app = await adminApp("Libraries");
    const lib = serverFixture("library");
    const path = admin + "libraries/" + lib;
    await press(app, "open-library-" + lib);
    await waitFor(app, "library-detail");
    expect(shown(app, serverFixture("root"))).toBe(true);
    await press(app, "library-tab-history");
    const scanRoute = admin + "scans?library_id=" + lib + "&limit=50";
    const scans = await api<Attempt[]>(app, scanRoute);
    const failed = scans.find((scan) =>
      scan.outcome === "failed" && scan.summary === "root_offline"
    );
    if (!failed) throw new Error("Missing the seeded offline scan");
    await waitFor(app, "scan-attempt-" + failed.id);
    expect(app.accessibility("id:attempt-stage-" + failed.id)?.name).toBe("Failed");
    expect(shown(app, "Library folder offline")).toBe(true);
    expect(scans.length).toBe(50);
    const cursor = scans[49].id;
    expect(cursor).toMatch(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
    const [older] = await api<Attempt[]>(app, scanRoute + "&before=" + cursor);
    expect(older.id).not.toBe(cursor);
    const detailScroll = "id:library-detail-scroll";
    await app.scroll(detailScroll, 16000);
    await press(app, "history-more");
    await app.waitUntil(() =>
      params(app, admin + "scans").some((query) =>
        query.get("before") === cursor && query.get("library_id") === lib
      )
    );
    await app.scroll(detailScroll, 16000);
    await waitFor(app, "scan-attempt-" + older.id);
    await app.scroll(detailScroll, -16000);
    await press(app, "library-tab-settings");
    await waitFor(app, "library-name");
    await app.clear("id:library-name");
    await app.type("id:library-name", "Temporary");
    await press(app, "library-reset");
    expect(app.value("id:library-name")).toBe("Admin Films");
    await app.clear("id:library-name");
    await app.type("id:library-name", "Admin Archive");
    const scheduled = !(await library(app, "Admin Films")).scheduled;
    await press(app, "library-scheduled");
    await press(app, "library-save");
    await app.waitUntil(() => shown(app, "Library settings saved."));
    expect(JSON.parse(calls(app, "PATCH", path)[0].body ?? "null")).toEqual({
      name: "Admin Archive",
      scheduled,
    });
    expect((await library(app, "Admin Archive")).scheduled).toBe(scheduled);

    await press(app, "library-tab-issues");
    const issuesRoute = path + "/issues";
    const firstIssues = await api<Issue[]>(app, issuesRoute + "?limit=50");
    const [nextIssue] = await api<Issue[]>(app, issuesRoute + "?offset=50&limit=50");
    expect(firstIssues.length).toBe(50);
    await waitFor(app, "issues-" + firstIssues[0].id);
    await app.scroll(detailScroll, 10000);
    await press(app, "issues-more");
    await app.waitUntil(() =>
      params(app, issuesRoute).some((query) => query.get("offset") === "50")
    );
    await app.scroll(detailScroll, 10000);
    await waitFor(app, "issues-" + nextIssue.id);
    await app.scroll(detailScroll, -10000);
    await app.type("id:issues-search", "Issue 0");
    await press(app, "issues-filter-inspection");
    await app.waitUntil(() => shown(app, "Issue 01.mp4"));
    expect(shown(app, "Not playable media")).toBe(true);
    expect(shown(app, "Issue 02.mp4")).toBe(false);
    await press(app, "issues-clear-filters");
    await app.type("id:issues-search", "Issue 52");
    await press(app, "issues-apply");
    await app.waitUntil(() => shown(app, "Issue 52.mp4"));
    expect(params(app, issuesRoute).at(-1)?.get("q")).toBe("Issue 52");
    await press(app, "library-back-to-grid");
    await waitFor(app, "library-grid");
  },
);

// Port 9 on the loopback address refuses connections, so each test fails fast.
const offlineShare = {
  storage: "smb",
  host: "127.0.0.1",
  port: 9,
  share: "media",
  path: "Films/New Releases",
} as const;

async function enterOfflineShare(app: App, field: string) {
  await press(app, field + "-network");
  await app.type("id:" + field + "-host", offlineShare.host);
  await app.clear("id:" + field + "-port");
  await app.type("id:" + field + "-port", String(offlineShare.port));
  await app.type("id:" + field + "-share", offlineShare.share);
  await app.type("id:" + field + "-share-folder", offlineShare.path);
}

isolatedServerTest(
  "smb-servers",
  "an unreachable SMB folder with credentials leaves the existing library paths intact",
  async () => {
    const app = await adminApp("Libraries");
    const cinema = await library(app);
    const path = admin + "libraries/" + cinema.id + "/paths";
    await press(app, "open-library-" + cinema.id);
    await press(app, "library-tab-settings");
    await press(app, "library-add-path");
    await enterOfflineShare(app, "library-path");
    await press(app, "library-path-sign-in-credentials");
    await app.type("id:library-path-username", "heya");
    await app.type("id:library-path-password", "share secret");
    // The same folder may lie on the server too, but only as a whole path.
    await app.type("id:library-path-folder", "films");
    await press(app, "library-path-save");
    await app.waitUntil(() => shown(app, "Enter the folder on the server as an absolute path."));
    expect(calls(app, "POST", path).length).toBe(0);
    await app.clear("id:library-path-folder");
    await app.type("id:library-path-folder", "/srv/films");
    await press(app, "library-path-save");
    await app.waitUntil(() =>
      shown(app, "The folder on the server must be inside one of the server's approved folders.")
    );
    expect(JSON.parse(calls(app, "POST", path)[0].body ?? "null").local_path).toBe("/srv/films");
    await app.clear("id:library-path-folder");
    await press(app, "library-path-save");
    await app.waitUntil(
      () => shown(app, "Heya could not reach the SMB server. Check the host and port."),
      { timeout: 20000 },
    );
    const body: Schema["LibraryPathInput"] = {
      ...offlineShare,
      username: "heya",
      password: "share secret",
    };
    expect(JSON.parse(calls(app, "POST", path)[1].body ?? "null")).toEqual(body);
    expect(shown(app, "share secret")).toBe(false);
    expect(await api<LibraryPath[]>(app, path)).toEqual(cinema.paths);
  },
);

isolatedServerTest(
  "smb-library",
  "library registration sends structured SMB guest input and rejects an unreachable share",
  async () => {
    const app = await adminApp("Libraries");
    await press(app, "add-library");
    await app.type("id:new-library-name", "Network Films");
    await enterOfflineShare(app, "new-library");
    await press(app, "new-library-sign-in-guest");
    await press(app, "add-library-save");
    await app.waitFor("id:add-library-error", { timeout: 20000 });
    expect(shown(app, "Heya could not reach the SMB server. Check the host and port.")).toBe(true);
    const body: Schema["NewLibrary"] = {
      name: "Network Films",
      kind: "movies",
      paths: [{ ...offlineShare, guest: true }],
    };
    expect(JSON.parse(calls(app, "POST", admin + "libraries")[0].body ?? "null")).toEqual(body);
    const rows = await api<AdminLibrary[]>(app, admin + "libraries");
    expect(rows.some((row) => row.name === "Network Films")).toBe(false);
  },
);

isolatedServerTest(
  "network",
  "https outside and a port at the router work with the real server, and close again",
  async () => {
    const app = await adminApp("From outside");
    await press(app, "secure-required");
    await app.waitUntil(() => shown(app, "Add a domain or a certificate first."));
    await waitFor(app, "router-missing");
    expect(app.enabled("id:router-on")).toBe(false);

    const files: Record<string, string> = {
      Certificates: serverFixture("chain"),
      Keys: serverFixture("key"),
    };
    app.onPick(({ filters }) => [{
      name: "test.pem",
      type: "application/x-pem-file",
      data: new TextEncoder().encode(files[filters[0].name]),
    }]);
    await press(app, "certificate-add");
    await press(app, "certificate-chain-file");
    await app.waitUntil(() => !!app.value("id:certificate-chain")?.includes("BEGIN CERTIFICATE"));
    await press(app, "certificate-key-file");
    await app.waitUntil(() => !!app.value("id:certificate-key")?.includes("PRIVATE KEY"));
    await press(app, "certificate-save");
    await app.waitFor("text:heya.test", { timeout: 10000 });

    await press(app, "secure-required");
    await app.waitUntil(() => shown(app, "Outside your home, Heya only answers over https."));
    await app.waitUntil(() => app.enabled("id:router-on"), { timeout: 10000 });
    // This server listens on this computer only, so somebody has to say where it is.
    await press(app, "router-details");
    await app.type("id:router-address", "192.168.1.10");
    await app.type("id:router-inside", "3070");
    await press(app, "router-on");
    await app.waitUntil(
      () => shown(app, "Your router sends port 443 of 8.8.4.4 to Heya."),
      { timeout: 15000 },
    );

    // Without https for everybody outside, the server closes the port by itself.
    await press(app, "secure-off");
    await app.waitUntil(
      () => shown(app, "Heya closed the port, because something is missing:"),
      { timeout: 15000 },
    );
    const open = async () =>
      (await api<{ open?: unknown }>(app, admin + "network/router")).open ?? null;
    for (let i = 0; i < 20 && await open(); i++) await app.wait(500);
    expect(await open()).toBe(null);

    // A name that is no domain stops here. A right one would ask the real Let's Encrypt.
    await press(app, "domain-add");
    await app.type("id:domain-name", "nodots");
    await press(app, "domain-terms");
    await press(app, "domain-save");
    await app.waitUntil(() => calls(app, "PUT", admin + "network/domain").length === 1);
    expect((await api<Schema["ServerDomain"]>(app, admin + "network/domain")).domain ?? null)
      .toBe(null);

    await press(app, "outside-video-8000");
    await press(app, "pause-60");
    const limits = () => api<Schema["ServerLimits"]>(app, admin + "stream-limits");
    for (let i = 0; i < 20 && (await limits()).pause_minutes !== 60; i++) await app.wait(300);
    expect((await limits()).outside.max_video_kbps).toBe(8000);
    const { viewer } = await accounts();
    await settings(app, "Accounts");
    await press(app, "edit-user-" + viewer.username);
    await press(app, "user-tab-outside");
    await press(app, "account-outside-video-0");
    await press(app, "account-outside-streams-2");
    await press(app, "user-save");
    await app.waitFor("id:user-save", { state: "gone", timeout: 10000 });
    const own = (await user(app, viewer.username)).outside;
    expect([own.max_video_kbps, own.max_streams]).toEqual([0, 2]);
  },
);

isolatedServerTest(
  "known-as",
  "an album with a Japanese title shows the name that people know, from the real server",
  async () => {
    const app = await adminApp();
    await press(app, "tab-Music");
    await press(app, "side-Albums");
    await press(app, "album-" + serverFixture("album"));
    await waitFor(app, "album-known-as");
    expect(shown(app, "ヘビーローテーション")).toBe(true);
    expect(shown(app, "Heavy Rotation")).toBe(true);
  },
);

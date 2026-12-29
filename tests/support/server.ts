import { type App, open, type OpenOptions, test } from "nsh/test";

type Role = "admin" | "viewer";
type Credentials = { username: string; password: string };
type TestAccounts = Record<Role, Credentials>;
type PodcastFeed = { id: string; title: string; feedUrl: string; episodeCount: number };
type Config = {
  url: string;
  control: string;
  items: Record<string, string>;
  target: "web" | "macos" | null;
  case: string | null;
  diagnostics?: boolean;
  fixtures: Record<string, string>;
  podcasts: PodcastFeed[];
};

export type Fault = {
  method?: string;
  path: string;
  query?: Record<string, string>;
  times?: number;
} & ({ status: number } | { delay: number } | { stall: true } | { drop: true } | { lose: true });

let config: Config | undefined;

/** Called by the runner's generated entry before it imports the test file. */
export function configureServerTests(value: Config) {
  config = value;
}

// Keep layout and test IDs, never typed values, storage or screen text.
const clients: App[] = [];

/** Include sign-in screens as well as clients opened with a test session. */
export async function openClient(path: string, options: OpenOptions) {
  const app = await open(path, options);
  if (config?.diagnostics) clients.push(app);
  return app;
}

function reportFailure(name: string, body: () => Promise<void>) {
  if (!config?.diagnostics) return body;
  return async () => {
    try {
      await body();
    } catch (error) {
      const trees = clients.map((app) => {
        try {
          return app.layoutTree();
        } catch {
          return null; // A previous session may already be disposed.
        }
      });
      const reason = String(error).split(/; on screen:|\n/)[0];
      try {
        await control({ action: "failure", name, reason, trees });
      } catch {
        console.log("Could not capture the failed test's layout.");
      }
      throw error;
    } finally {
      clients.length = 0;
    }
  };
}

/** Register only when the runner has provisioned a server for this file. */
export function serverTest(name: string, body: () => Promise<void>, timeout = 30000) {
  if (config) test(name, reportFailure(name, body), timeout);
}

/** Register only the case assigned to this disposable clone. */
export function isolatedServerTest(
  key: string,
  name: string,
  body: () => Promise<void>,
  timeout = 60000,
) {
  if (config?.case === key) test(name, reportFailure(name, body), timeout);
}

function connection() {
  if (!config) throw new Error("Run this file with tests/frontend_server.py");
  return config;
}

async function control<T>(body: unknown, timeout = 8000): Promise<T> {
  const app = await open("../../tests/support/ServerControl.tsx", {
    network: "live",
    platform: "macos",
    storage: {
      command: JSON.stringify({ url: connection().url + connection().control, body, timeout }),
    },
  });
  try {
    await app.waitFor("id:server-control-done", { timeout: timeout + 2000 });
    const reply = JSON.parse(app.storage().reply) as { status?: number; data?: T; error?: string };
    if (reply.status !== 200) {
      throw new Error(`Server harness control failed (${reply.status ?? reply.error})`);
    }
    return reply.data as T;
  } finally {
    app.dispose();
  }
}

/** Send a secondary check to the same API with the test account's token, if supplied. */
export function serverRequest<T>(method: string, path: string, token?: string, body?: unknown) {
  return control<{ status: number; data: T }>({ action: "api", method, path, token, body });
}

export function serverFixture(key: string) {
  const value = connection().fixtures[key];
  if (!value) throw new Error(`Unknown fixture for this test case ${key}`);
  return value;
}

export function serverAction(
  action:
    | "start_worker"
    | "advance_scan"
    | "advance_metadata"
    | "restart_server"
    | "accept_albums"
    | "empty_server",
) {
  return control<void>({ action }, 30_000);
}

export async function waitForJob<T extends { state: string }>(
  id: number,
  token: string,
  timeout = 30,
) {
  const result = await control<{ status: number; data: T }>({
    action: "wait_job",
    id,
    token,
    timeout,
  }, timeout * 1000 + 5000);
  if (result.status !== 200 || result.data.state !== "completed") {
    throw new Error(
      `Job ${id} did not complete (HTTP ${result.status}, state ${
        result.data?.state ?? "unknown"
      })`,
    );
  }
  return result.data;
}

/** Credentials for the two accounts on this file's disposable server. */
export function accounts() {
  return control<TestAccounts>({ action: "accounts" });
}

/** Loopback proxy address for tests that exercise the sign-in form. */
export function serverUrl() {
  return connection().url;
}

/** Platform host selected by the runner, or null for the headless engine. */
export function serverTarget() {
  return connection().target;
}

/** Resolve a fixture name to the ID assigned by the real scanner. */
export function seededItem(name: string) {
  const id = connection().items[name];
  if (!id) throw new Error(`Unknown seeded item ${name}`);
  return id;
}

/** Local RSS feeds that the viewer is already subscribed to. */
export function podcastFeeds(): readonly PodcastFeed[] {
  return connection().podcasts;
}

/** Replace the proxy's fault rules. Call with no rules to clear them. */
export function setFaults(...rules: Fault[]) {
  return control<void>({ action: "faults", rules });
}

/** Takes the server away from the app, or brings it back. Checks from the test still reach it. */
export function setAway(away: boolean) {
  return control<void>({ action: "away", away });
}

/**
 * How films and songs arrive from the server: `rate` in bytes a second, 0 to
 * freeze them, or `gone` when the server cannot reach its files. Call without
 * a value for a good line. Everything else of the server still answers.
 */
export function setMedia(media: { rate?: number; gone?: boolean } = {}) {
  return control<void>({ action: "media", ...media });
}

/** Lets the app's web socket through. Other tests get their events over plain HTTP. */
export function openSockets() {
  return control<void>({ action: "sockets" });
}

/** Connects a second person's app, so that the server counts them as present. */
export function attend(token: string) {
  return control<void>({ action: "attend", token });
}

/** Sends a word to an app of `tests/support/` that listens for it at `controlUrl`. */
export function tell(text: string) {
  return control<void>({ action: "tell", text });
}
export const controlUrl = () => connection().url + connection().control;

/** Headless tests have no sound device. Keep the queue, playback requests and UI live. */
export function musicOutput() {
  return serverTarget() ? {} : {
    modules: { "heya-native": { "Audio.available": true, "Audio.milkdropPresets": [] } },
  };
}

/** Open Heya with a new API session. Paths are relative to the frontend directory. */
export async function serverApp(
  path = "./App.tsx",
  { account = "viewer", storage, ...options }: Omit<OpenOptions, "network"> & { account?: Role } =
    {},
) {
  const { token, username } = await control<{ token: string; username: string }>({
    action: "login",
    account,
  });
  return openClient("../../" + path, {
    width: 1440,
    height: 900,
    platform: "macos",
    ...options,
    network: "live",
    storage: {
      // The tests press the links of Music's Library, which starts closed.
      "heya.sidebar.closed": '{"Library":false}',
      ...storage,
      "heya.server": serverUrl(),
      "heya.token": token,
      "heya.username": username,
    },
  });
}

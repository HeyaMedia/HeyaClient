import type { ServerItem } from "../api/library";
import { waitFor } from "./library";
import { accounts, serverRequest, type serverApp } from "./server";

export type App = Awaited<ReturnType<typeof serverApp>>;

/** Another device signed in to the disposable server. Its writes reach the app only through the server. */
export async function device(account: "viewer" | "admin" = "viewer") {
  const credentials = (await accounts())[account];
  const login = await serverRequest<{ token: string }>("POST", "/v1/sessions", undefined, {
    ...credentials,
    client_name: "Second device",
  });
  const token = login.data.token;
  async function call<T>(method: string, path: string, body?: unknown) {
    const reply = await serverRequest<T>(method, path, token, body);
    if (reply.status >= 400) throw new Error(`${method} ${path} returned HTTP ${reply.status}`);
    return reply.data;
  }
  return {
    token,
    call,
    /** Saves a video position, observed now unless `observed_at` says otherwise. */
    progress: (id: string, position: number, extra: Record<string, unknown> = {}) =>
      call<ServerItem>("PUT", `/v1/items/${id}/progress?return_item=true`, {
        unit: "ms",
        position,
        observed_at: new Date().toISOString(),
        ...extra,
      }),
    watched: (id: string, finished: boolean) =>
      call<ServerItem>("PUT", `/v1/items/${id}/watched?return_item=true`, { finished }),
    item: (id: string) => call<{ item: ServerItem }>("GET", `/v1/items/${id}`).then((r) => r.item),
  };
}

/** Polls a server-side check until it passes. */
export async function eventually(check: () => Promise<boolean>, timeout = 10000) {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("The server did not reach the expected state in time");
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** Whether any text on screen contains `part`. */
export const shown = (app: App, part: string) => app.texts().some((text) => text.includes(part));

/** The app's writes in order: method, path with query, and JSON body. */
export function writes(app: App) {
  return app
    .requests()
    .filter((r) => r.method === "PUT" || r.method === "POST" || r.method === "PATCH")
    .map((r) => {
      const url = new URL(r.url);
      return { method: r.method, path: url.pathname + url.search, body: r.body ? JSON.parse(r.body) : undefined };
    })
    .filter((w) => w.path.startsWith("/v1/items/"));
}

/** Open the Shows library by ID and follow its dashboard to the full list. */
export async function showsLibrary(app: App) {
  const { data } = await serverRequest<{ id: string; name: string }[]>(
    "GET", "/v1/libraries", app.storage()["heya.token"],
  );
  const shows = data.find((l) => l.name === "Shows")!;
  await app.waitFor("id:tab-TV", { timeout: 10000 });
  await app.press("id:tab-TV");
  await waitFor(app, "side-" + shows.id);
  await app.press("id:side-" + shows.id);
  await waitFor(app, "dashboard-library");
  await app.press("id:dashboard-library");
  await waitFor(app, "library-count");
  return data;
}

export async function openSeries(app: App, id: string) {
  await showsLibrary(app);
  await app.waitFor("id:result-" + id, { timeout: 10000 });
  await app.press("id:result-" + id);
  await app.waitFor("id:hero-play", { timeout: 10000 });
}

/** Presses the hero's Play and waits for the player. Returns false, with the reason logged, when
 * this host cannot play: the macOS target runs headless without libmpv, or the server reports the
 * file as changed (HTTP 409) because a clone copied its media. */
export async function startPlayer(app: App) {
  const reasons: [string, string][] = [
    ["libmpv", "this host has no libmpv and ignores the browser platform option"],
    ["HTTP 409", "the cloned media differs from the scanned file"],
  ];
  await app.press("id:hero-play");
  await app.waitUntil(() => app.shows("id:close-player") || reasons.some(([text]) => shown(app, text)), {
    timeout: 15000,
  });
  if (app.shows("id:close-player")) return true;
  console.log("Skipping playback: " + reasons.find(([text]) => shown(app, text))![1] + ".");
  return false;
}

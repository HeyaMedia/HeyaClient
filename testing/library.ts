import type { App, OpenOptions } from "nsh/test";
import { accounts, seededItem, serverApp, serverRequest } from "./server";

export const waitFor = (app: App, id: string) => app.waitFor("id:" + id, { timeout: 10000 });
export const movieRow = (name: string, prefix = "result") => "id:" + prefix + "-" + seededItem(name);

export function browseCalls(app: App, view = "library") {
  return app.requests()
    .map((request) => new URL(request.url))
    .filter((url) => url.pathname === "/v1/browse" && url.searchParams.get("view") === view)
    .map((url) => url.searchParams);
}

/** A seeded library's UUID, as the account's section dashboard lists it. */
export async function libraryId(name: string, account: "viewer" | "admin" = "viewer", group = "movies") {
  const session = await serverRequest<{ token: string }>("POST", "/v1/sessions", undefined, (await accounts())[account]);
  const page = await serverRequest<{ libraries: { id: string; name: string }[] }>(
    "GET",
    "/v1/browse?view=dashboard&group=" + group,
    session.data.token,
  );
  const library = page.data.libraries.find((l) => l.name === name);
  if (!library) throw new Error(`No ${group} library named ${name}`);
  return library.id;
}

/** Movies' whole library ("Library"), or one library: chosen in the sidebar by its UUID, then All titles on its dashboard. */
export async function movieLibrary(
  name = "Library",
  options: Pick<OpenOptions, "width" | "height" | "storage"> = {},
) {
  const account = name === "Paging" ? "admin" : "viewer";
  const id = name === "Library" ? undefined : await libraryId(name, account);
  const app = await serverApp("./App.tsx", { ...options, account });
  await waitFor(app, "tab-Movies");
  await app.press("id:tab-Movies");
  if (id) {
    await waitFor(app, "side-" + id);
    await app.press("id:side-" + id);
    await waitFor(app, "dashboard-library");
    await app.press("id:dashboard-library");
  } else {
    await waitFor(app, "side-Library");
    await app.press("id:side-Library");
  }
  await waitFor(app, "library-count");
  return app;
}

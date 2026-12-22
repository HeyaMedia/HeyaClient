// Playlists in the sample library: rename, delete, and the songs in them.
// Playlists.server.test.tsx covers a real server.
import { expect, open, test } from "nsh/test";
import { songs } from "./library";
import { playlists } from "./store";

const wide = {
  width: 1360,
  height: 890,
  platform: "macos" as const,
  storage: { "heya.mode": "fixtures" },
};
const late = playlists().find((p) => p.id === "late-drive")!.tracks;
const repeat = playlists().find((p) => p.id === "on-repeat")!.tracks;
const title = (id: string) => songs().find((s) => s.id === id)!.title;

test("a rename keeps the page open; a taken name is refused; Undo restores the name", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:playlist/late-drive");
  await app.press("id:playlist-actions");
  await app.press("id:action-Rename");
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "on repeat ");
  // The reason shows while typing, and saving keeps the dialog open.
  expect(app.texts()).toContain("You already have a playlist named on repeat.");
  await app.press("id:playlist-name-save");
  expect(app.shows("id:playlist-name")).toBe(true);
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "Loved songs");
  expect(app.texts()).toContain("You already have a playlist named Loved songs.");
  await app.clear("id:playlist-name");
  await app.type("id:playlist-name", "Night drive");
  await app.submit("id:playlist-name");
  expect(app.shows("id:playlist-name")).toBe(false);
  expect(app.texts()).toContain("Night drive");
  expect(app.texts()).toContain("Renamed Late drive to Night drive");
  expect(app.accessibility("id:playlist/late-drive")?.name).toBe("Night drive");
  await app.press("Undo");
  expect(app.accessibility("id:playlist/late-drive")?.name).toBe("Late drive");
  expect(app.texts()).toContain("Late drive");
});

test("Delete asks first, returns to the previous page, and Undo restores the playlist", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:playlist/on-repeat");
  await app.press("id:playlist-actions");
  await app.press("id:action-Delete playlist");
  expect(app.texts()).toContain(
    "Delete On repeat (" + repeat.length + " songs)? The songs stay in your library.",
  );
  await app.press("id:confirm-cancel");
  expect(app.shows("id:playlist/on-repeat")).toBe(true);
  await app.press("id:playlist-actions");
  await app.press("id:action-Delete playlist");
  await app.press("id:confirm-action");
  expect(app.shows("id:playlist/on-repeat")).toBe(false);
  expect(app.shows("id:shuffle-library")).toBe(true);
  expect(app.texts()).toContain("Deleted On repeat");
  await app.press("Undo");
  expect(app.shows("id:playlist/on-repeat")).toBe(true);
  await app.press("id:playlist/on-repeat");
  expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe(String(repeat.length));
});

test("songs leave a playlist by button or menu, and move by drag or menu", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Music");
  await app.press("id:playlist/late-drive");
  const y = (id: string) => app.layout("id:listed-" + id)!.y;
  const [a, b, c] = late;
  expect(y(a)).toBeLessThan(y(b));
  // The keyboard path: Move down in the row's More menu.
  await app.press("id:track-more-" + a);
  await app.press("id:action-Move down");
  expect(y(b)).toBeLessThan(y(a));
  expect(app.texts()).toContain("Moved " + title(a) + " down");
  // A dragged song takes the place of the one it lands on.
  await app.drag("id:listed-" + c, "id:listed-" + b);
  expect(y(c)).toBeLessThan(y(b));
  expect(y(b)).toBeLessThan(y(a));
  // The button beside the row removes it, and Undo puts it back in place.
  await app.press("id:playlist-remove-" + c);
  expect(app.shows("id:listed-" + c)).toBe(false);
  expect(app.texts()).toContain("Removed " + title(c) + " from Late drive");
  expect(app.texts()[app.texts().indexOf("SONGS") + 1]).toBe(String(late.length - 1));
  await app.press("Undo");
  expect(y(c)).toBeLessThan(y(b));
  // The row menu removes it too.
  await app.press("id:track-more-" + b);
  await app.press("id:action-Remove from playlist");
  expect(app.shows("id:listed-" + b)).toBe(false);
});

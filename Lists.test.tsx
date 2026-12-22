// Named lists ("My lists") in fixture mode: validation, form modal guard,
// create/rename/delete, add/remove from a title page and Undo toasts.
// Lists.server.test.tsx covers a real server.
import { expect, open, test } from "./fixtures/launch";

const wide = { width: 1380, height: 900, platform: "macos" as const };
const shown = (app: Awaited<ReturnType<typeof open>>, part: string) =>
  app.texts().some((text) => text.includes(part));

test("fixture mode: validates, creates, populates, renames, removes with Undo, and deletes lists", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:profile");
  await app.waitFor("id:profile-list-saved");
  expect(shown(app, "2 titles")).toBe(true);
  await app.press("id:all-lists");
  await app.waitFor("id:list-card-saved");
  expect(app.accessibility("id:list-card-saved")?.name).toContain(
    "My list, default list, 2 titles",
  );

  // Form modal ignores backdrop presses, asks before Escape discards edits, and validates names.
  await app.press("id:new-list");
  await app.waitFor("id:list-name-input");
  await app.press("id:close-list-form-backdrop", { position: { x: 8, y: 8 } });
  expect(app.shows("id:list-name-input")).toBe(true);

  await app.press("id:list-form-save");
  expect(shown(app, "Enter a list name.")).toBe(true);

  await app.type("id:list-name-input", "My list");
  await app.press("id:list-form-save");
  expect(shown(app, "reserved for your default list")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:discard-changes")).toBe(true);
  await app.press("id:discard-confirm");
  expect(app.shows("id:list-name-input")).toBe(false);

  // Reject >80 characters, then create "Weekend".
  await app.press("id:new-list");
  await app.type("id:list-name-input", "x".repeat(81));
  await app.press("id:list-form-save");
  expect(shown(app, "Use 80 characters or fewer.")).toBe(true);
  await app.press("id:close-list-form");

  await app.press("id:new-list");
  await app.type("id:list-name-input", "Weekend");
  await app.press("id:list-form-save");
  await app.waitFor("id:list-card-list-weekend");
  expect(shown(app, "Created list “Weekend”")).toBe(true);

  // Duplicate name validation.
  await app.press("id:new-list");
  await app.type("id:list-name-input", "weekend");
  await app.press("id:list-form-save");
  expect(shown(app, "already exists")).toBe(true);
  await app.press("id:close-list-form");

  // Empty list page shows next step ("Browse movies").
  await app.press("id:list-card-list-weekend");
  await app.waitFor("text:This list is empty");
  expect(app.shows("text:Browse movies")).toBe(true);
  await app.press("text:Browse movies");
  expect(app.accessibility("id:tab-Movies")?.selected).toBe(true);

  // Add a title from its page via the Add to list MenuButton, and create another via "New list…".
  await app.press("id:side-Library");
  await app.press("id:result-inception");
  await app.waitFor("id:add-to-list");
  // Add to list sits beside Save in the hero action row.
  const saveBox = app.layout("id:save")!;
  const addBox = app.layout("id:add-to-list")!;
  expect(Math.abs(addBox.y - saveBox.y)).toBeLessThan(12);
  expect(addBox.x).toBeGreaterThan(saveBox.x);
  await app.press("id:add-to-list");
  expect(app.menu()?.map((m) => [m.label, m.checked ?? null])).toEqual([
    ["Weekend", false],
    ["New list…", null],
  ]);
  await app.chooseMenuItem("Weekend");
  await app.waitUntil(() => app.accessibility("id:add-to-list")?.name.includes("1 list") ?? false);
  expect(shown(app, "Added Inception to Weekend")).toBe(true);

  await app.press("id:add-to-list");
  expect(app.menu()?.find((m) => m.label === "Weekend")?.checked).toBe(true);
  await app.chooseMenuItem("New list…");
  await app.waitFor("id:list-name-input");
  await app.waitFor("id:list-name-input");
  await app.type("id:list-name-input", "Sci-Fi");
  await app.press("id:list-form-save");
  await app.waitFor("id:title-list-list-sci-fi");

  // Open Weekend from the title page chip, rename, remove with Undo, delete with Undo.
  await app.press("id:title-list-list-weekend");
  await app.waitFor("id:result-inception");
  await app.press("id:rename-list");
  await app.waitFor("id:list-name-input");
  await app.keyboard.press("mod+a");
  await app.keyboard.press("backspace");
  await app.type("id:list-name-input", "Friday night");
  await app.press("id:list-form-save");
  await app.waitUntil(() => shown(app, "Friday night"));

  await app.press("id:remove-item-inception");
  await app.waitFor("text:This list is empty");
  expect(shown(app, "Removed Inception from Friday night")).toBe(true);
  await app.press("label:Undo");
  await app.waitFor("id:result-inception");

  // Delete with confirmation and Undo.
  await app.press("id:delete-list");
  await app.waitFor("id:confirm-action");
  await app.press("id:confirm-action");
  await app.waitFor("id:list-card-saved");
  expect(app.shows("id:list-card-list-weekend")).toBe(false);
  expect(shown(app, "Deleted list “Friday night”")).toBe(true);
  await app.press("label:Undo");
  await app.waitFor("id:list-card-list-weekend");
  expect(app.shows("id:list-card-list-sci-fi")).toBe(true);

  // Default "My list" remains intact and lists the strip of named lists.
  await app.press("id:list-card-saved");
  await app.waitFor("id:result-interstellar");
  expect(app.shows("id:list-chip-list-weekend")).toBe(true);
});

test("card menus add titles to existing lists or create a new list", async () => {
  const app = await open("./App.tsx", wide);
  await app.press("id:tab-Movies");
  await app.press("id:side-Library");
  await app.waitFor("id:result-inception");

  // Create a new list from the TitleCard context menu submenu.
  await app.rightClick("id:result-inception");
  expect(app.shows("id:action-Add to list…")).toBe(true);
  await app.hover("id:action-Add to list…");
  await app.waitFor("id:action-New list…");
  await app.press("id:action-New list…");
  await app.waitFor("id:card-list-name");
  await app.type("id:card-list-name", "Card picks");
  await app.press("id:card-list-save");
  await app.waitUntil(() => shown(app, "Created “Card picks” and added Inception"));

  // Toggle membership on an existing list from another card menu.
  await app.rightClick("id:result-interstellar");
  await app.hover("id:action-Add to list…");
  await app.waitFor("id:action-Card picks");
  await app.press("id:action-Card picks");
  await app.waitUntil(() => shown(app, "Added Interstellar to Card picks"));

  // Open the list and confirm both titles are present.
  await app.press("id:profile");
  await app.waitFor("id:profile-list-list-card-picks");
  expect(app.accessibility("id:profile-list-list-card-picks")?.name).toContain(
    "Card picks, 2 titles",
  );
  await app.press("id:profile-list-list-card-picks");
  await app.waitFor("id:result-inception");
  await app.waitFor("id:result-interstellar");
});

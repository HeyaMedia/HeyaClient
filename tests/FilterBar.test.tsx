import { expect, open, test } from "nsh/test";

test("chips with the same label and different keys select independently", async () => {
  const app = await open("../fixtures/filterBar.tsx", { width: 800, height: 200 });
  expect(app.accessibility("id:filter-all")?.selected).toBe(true);
  expect(app.accessibility("id:filter-library:7d0c")?.selected).toBe(false);
  await app.press("id:filter-library:7d0c");
  expect(app.texts()).toContain("library:7d0c");
  expect(app.accessibility("id:filter-library:7d0c")?.selected).toBe(true);
  expect(app.accessibility("id:filter-all")?.selected).toBe(false);
  await app.press("id:filter-all");
  expect(app.texts()).toContain("all");
  expect(app.accessibility("id:filter-library:7d0c")?.selected).toBe(false);
});

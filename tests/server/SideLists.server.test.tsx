// The viewer's lists and the collections in the sidebar of Movies and TV.
import { expect } from "nsh/test";
import { eventually } from "../support/progress";
import { serverApp, serverRequest, serverTest } from "../support/server";

type Lists = { entries: Record<string, { name: string }> };
const slow = { timeout: 15000 };

serverTest(
  "Movies and TV show every list at once and lead to all lists and collections",
  async () => {
    const app = await serverApp("./App.tsx", { height: 1000 });
    const selected = (id: string) => app.accessibility(id)?.selected;
    await app.waitFor("id:tab-Movies", slow);
    await app.press("id:tab-Movies");
    await app.waitFor("id:side-list-saved", slow);
    await app.press("id:side-all-lists");
    await app.waitFor("id:lists-hint", slow);
    await app.press("id:back");

    await app.press("id:side-new-list");
    await app.type("id:list-name-input", "Friday picks");
    await app.press("id:list-form-save");
    await app.waitUntil(() => app.texts().includes("Friday picks"), slow);
    let id: string | undefined;
    await eventually(async () => {
      const { data } = await serverRequest<Lists>(
        "GET",
        "/v1/profile/lists?format=operations&limit=50",
        app.storage()["heya.token"],
      );
      id = Object.entries(data.entries).find(([, list]) => list.name === "Friday picks")?.[0];
      return id !== undefined;
    });
    const list = "id:side-list-" + id;
    await app.waitFor(list, slow);

    // A list can mix movies and shows, so TV shows it too.
    await app.press("id:tab-TV");
    await app.waitFor(list, slow);
    await app.press(list);
    await app.waitFor("id:all-lists", slow);
    expect(app.texts()).toContain("Friday picks");
    // The list stays in the section it was opened from, beside the sidebar.
    expect(selected("id:tab-TV")).toBe(true);
    expect(selected(list)).toBe(true);
    await app.press("id:side-all-lists");
    expect(selected("id:side-all-lists")).toBe(true);
    await app.press("id:side-Browse");
    expect(selected("id:side-Browse")).toBe(true);

    await app.press("id:tab-Movies");
    await app.waitFor("id:side-Collections", slow);
    await app.press("id:side-Collections");
    expect(selected("id:side-Collections")).toBe(true);
  },
  60000,
);

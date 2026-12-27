// Coming up on the TV tab: the shelf, the list by day, the month, the
// viewer's own shows and the episodes the server does not have.
import { expect, open, test } from "nsh/test";
import type { Schema } from "../api/client";
import { browseNetwork, type Catalog } from "../fixtures/browse";
import { signedInStorage } from "../fixtures/server";
import { grouped } from "../pages/Upcoming";

const day = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
};
const airing = (
  id: string,
  title: string,
  days: number,
  more: Partial<Schema["Airing"]> = {},
): Schema["Airing"] => ({
  series_id: id,
  title,
  started: false,
  date: day(days),
  season: 2,
  number: 4,
  name: "The Long Way",
  channel: "Channel One",
  ...more,
});

function client(upcoming: Schema["Upcoming"]) {
  const show = (id: string, title: string) => ({
    id,
    title,
    kind: "tv" as const,
    library_id: "tv",
    children: 1,
    playable: true,
  });
  const catalog: Catalog = {
    libraries: [{ id: "tv", name: "Series", kind: "tv", roots: 3 }],
    items: [show("a", "Harbour Lights"), show("b", "Night Shift"), show("c", "Old Friends")],
    upcoming,
  };
  return open("../App.tsx", {
    width: 1440,
    height: 920,
    platform: "macos",
    storage: signedInStorage,
    network: browseNetwork(catalog),
  });
}

test("coming up lists episodes by day, for all shows or the viewer's own", async () => {
  const app = await client({
    coming: [
      airing("a", "Harbour Lights", 0, { started: true }),
      airing("b", "Night Shift", 1, { season: 3, number: 1, name: null }),
      airing("gone", "Hidden Show", 75, { season: null, number: null, name: null }),
    ],
    missing: [airing("c", "Old Friends", -2)],
  });
  await app.waitFor("id:tab-TV");
  await app.press("id:tab-TV");
  await app.waitFor("id:coming-a");
  await app.press("id:see-all-coming-up");
  await app.waitFor("id:airing-a");
  for (const text of ["Today", "Tomorrow", "New season", "S3 E1", "Aired, not on this server"]) {
    expect(app.texts().some((t) => t.toLowerCase().includes(text.toLowerCase()))).toBe(true);
  }
  expect(app.shows("id:missing-c")).toBe(true);
  await app.press("id:upcoming-whose-mine");
  expect(app.shows("id:airing-b")).toBe(false);
  expect(app.shows("id:airing-a")).toBe(true);
  await app.press("id:upcoming-whose-all");
  await app.press("id:upcoming-view-month");
  // The month reads its own days from the server.
  const today = "id:month-" + day(0) + "-a";
  await app.waitFor(today);
  await app.press(today);
  await app.waitUntil(() => app.texts().includes("Harbour Lights") && !app.shows(today));
});

test("what comes later in a month stands after the days of that month", () => {
  const list = grouped([airing("near", "Near", 27), airing("far", "Far", 28)]);
  expect(list.map((g) => g.items[0].series_id)).toEqual(["near", "far"]);
  // On a few days of the year the two fall in different months.
  const same = day(27).slice(0, 7) === day(28).slice(0, 7);
  expect(list[1].title.startsWith("Later in ")).toBe(same);
});

test("without dates the TV page has no shelf and Coming up says so", async () => {
  const app = await client({ coming: [], missing: [] });
  await app.waitFor("id:tab-TV");
  await app.press("id:tab-TV");
  await app.waitFor("id:side-Coming up");
  await app.press("id:side-Coming up");
  await app.waitFor("text:Nothing scheduled");
  expect(app.shows("id:coming-up")).toBe(false);
});

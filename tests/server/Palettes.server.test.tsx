// The colors of many covers in one request, by a real server.
import { expect } from "nsh/test";
import type { BrowsePage } from "../../api/catalog";
import type { Schema } from "../../api/client";
import { seededItem, serverApp, serverRequest, serverTest } from "../support/server";

const slow = { timeout: 15_000 };
const many = "/v1/artwork/palettes";

serverTest("the server gives the colors of many covers at once", async () => {
  const app = await serverApp("./App.tsx", { width: 1440 });
  await app.waitFor("id:top-" + seededItem("zebra"), slow);
  const token = app.storage()["heya.token"];
  const ask = async (items: { id: string; role: string }[]) =>
    (await serverRequest<Schema["Palettes"]>("POST", many, token, { items })).data.palettes;
  const home = JSON.stringify(
    (await serverRequest<BrowsePage>("GET", "/v1/browse?view=home", token)).data,
  );
  const arts = [
    ...new Set(
      [...home.matchAll(/\/v1\/items\/([0-9a-f-]{36})\/artwork\/(poster|cover|backdrop)/g)]
        .map(([, id, role]) => id + " " + role),
    ),
  ].slice(0, 12).map((line) => ({ id: line.split(" ")[0], role: line.split(" ")[1] }));
  expect(arts.length).toBeGreaterThan(1);

  const missing = { id: "00000000-0000-4000-8000-00000000dead", role: "poster" };
  let answer = await ask([missing, ...arts]);
  expect(answer).toHaveLength(arts.length + 1);
  expect(answer[0].colors ?? null).toBe(null);
  expect(!!answer[0].later).toBe(false);
  for (let i = 0; i < 10 && answer.some((entry) => entry.later); i++) {
    await app.wait(1000);
    answer = await ask([missing, ...arts]);
  }
  expect(answer.filter((entry) => entry.later)).toEqual([]);
  expect(answer.some((entry) => entry.colors?.length)).toBe(true);
  // The same as one at a time, in the same order.
  for (const [i, { id, role }] of arts.entries()) {
    const { data } = await serverRequest<Schema["ArtworkPalette"]>(
      "GET",
      `/v1/items/${id}/artwork/${role}/palette`,
      token,
    );
    // An album without a picture: 404 there, null here.
    expect(answer[i + 1].colors ?? null).toEqual(data.colors ?? null);
  }
}, 60000);

serverTest("the app asks for colors in the shared request only", async () => {
  const app = await serverApp("./App.tsx", { width: 1440 });
  await app.waitFor("id:top-" + seededItem("zebra"), slow);
  await app.press("id:search");
  await app.type("id:query", "zebra");
  const paths = () => app.requests().map((r) => new URL(r.url).pathname);
  await app.waitUntil(() => paths().includes(many), slow);
  await app.wait(1000);
  expect(paths().filter((path) => path.endsWith("/palette"))).toEqual([]);
}, 60000);

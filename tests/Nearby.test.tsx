import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

const route = "PUT " + origin + "/v1/players/nearby";
const look = async (status: number) => {
  const app = await open("./support/nearby.tsx", {
    width: 400,
    height: 300,
    storage: signedInStorage,
    network: { [route]: { status, body: status === 204 ? undefined : { code: "not_found" } } },
  });
  const sent = () => app.requests().filter((r) => r.method === "PUT");
  await app.press("id:look");
  await app.waitUntil(() => sent().length === 1);
  await app.wait(100);
  // The same devices again are no news, and an older server is asked once.
  await app.press("id:look");
  await app.wait(200);
  expect(sent().length).toBe(1);
  return sent()[0];
};

test("devices that the app finds are told to the server once", async () => {
  const body = JSON.parse(String((await look(204)).body));
  expect(body.server).toBe(origin);
  expect(body.devices.map((d: { key: string; video: boolean }) => [d.key, d.video]))
    .toEqual([["Den", true], ["Kitchen", false]]);
});

test("an older server without the route is left alone", async () => {
  await look(404);
});

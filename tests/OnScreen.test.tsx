// Who is in the picture at each moment, and what an older server shows instead.
import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";

const person = (id: string, name: string, seen: number[][], scenes: number[][]) => ({
  person_id: id,
  name,
  character: name + " as a role",
  photo: null,
  seen,
  scenes,
});
const film = {
  item: {
    id: "film",
    kind: "movie",
    library_id: "m",
    title: "Alien",
    details: { cast: [{ person: "p9", name: "Billed Person", character: "Cook" }] },
  },
  sources: [],
  images: [],
};
const app = async (answer: object) =>
  await open("./support/OnScreenApp.tsx", {
    width: 900,
    height: 700,
    storage: signedInStorage,
    network: {
      ["GET " + origin + "/v1/items/film/on-screen*"]: answer,
      ["GET " + origin + "/v1/items/film"]: { body: film },
      ["GET " + origin + "/v1/sessions/current"]: {
        body: { admin: false, permissions: { may_edit_metadata: true } },
      },
      ["PUT " + origin + "/v1/items/film/on-screen/name"]: { status: 204 },
    },
  });
const names = (texts: string[]) =>
  texts.filter((text) => /^(Ripley|Ash|Lambert|Billed Person)$/.test(text));

test("the list follows the picture from left to right", async () => {
  const view = await app({
    body: {
      file_id: "f1",
      state: "ready",
      people: [
        person("p1", "Ripley", [[0, 10_000, 800]], [[0, 20_000]]),
        person("p2", "Ash", [[4000, 9000, 100], [12_000, 18_000, 500]], [[0, 20_000]]),
        person("p3", "Lambert", [], [[0, 10_000]]),
      ],
    },
  });
  await view.press("id:at-5");
  await view.waitFor("text:On screen now");
  await view.waitUntil(() => names(view.texts()).join() === "Ash,Ripley,Lambert");
  await view.press("id:at-15");
  await view.waitUntil(() => names(view.texts()).join() === "Ash,Ripley");
  // Nobody is recognized, so the billed cast helps out.
  await view.press("id:at-25");
  await view.waitFor("id:on-screen-nobody");
  await view.waitFor("text:Billed Person");
  expect(view.requests().filter((r) => r.url.includes("/on-screen?file_id=f1")).length).toBe(1);
});

test("a server that has not looked shows the cast", async () => {
  const view = await app({ status: 404, body: { code: "not_found" } });
  await view.waitFor("text:Billed Person");
  expect(view.texts().includes("Cast")).toBe(true);
  expect(view.shows("id:on-screen-nobody")).toBe(false);
});

test("an editor says who somebody really is", async () => {
  const view = await app({
    body: {
      file_id: "f1",
      state: "ready",
      people: [person("p1", "Ripley", [[0, 10_000, 800]], [[0, 20_000]])],
    },
  });
  await view.press("id:at-5");
  await view.press("id:on-screen-wrong-p1");
  await view.press("id:on-screen-is-p9");
  await view.waitUntil(() => view.requests().some((r) => r.method === "PUT"));
  const sent = view.requests().find((r) => r.method === "PUT")!;
  expect(sent.url.endsWith("/v1/items/film/on-screen/name")).toBe(true);
  expect(JSON.parse(String(sent.body))).toEqual({
    file_id: "f1",
    person_id: "p1",
    at_ms: 5000,
    is: "p9",
  });
  await view.waitFor("id:on-screen-wrong-p1");
});

// Administration › Metadata: AcoustID is connected with a link and a code.
import { expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const path = origin + "/v1/admin/metadata/acoustid";
const none = {
  state: "none",
  link: null as string | null,
  code: null as string | null,
  expires_at: null,
  connected_at: null as string | null,
};

test("AcoustID is connected with a code, and the page notices it by itself", async () => {
  let now = { ...none };
  const answer = () => ({ body: JSON.stringify(now) });
  const app = await open("../App.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    storage: signedInStorage,
    clock: {},
    network: {
      ["GET " + path]: answer,
      ["POST " + path]: () => {
        now = { ...none, state: "waiting", link: "https://acoustid.org/link?x=1", code: "AB12CD" };
        return answer();
      },
      ["DELETE " + path]: () => {
        now = { ...none };
        return answer();
      },
      ...network(serverState()),
    },
  });
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await openArea(app, "Metadata");
  await app.waitFor("id:fold-sound-fold");
  await app.press("id:fold-sound-fold");
  await app.waitFor("id:sound-account-connect");
  await app.press("id:sound-account-connect");
  await app.waitFor("text:AB12CD");
  now = { ...none, state: "connected", connected_at: "2026-12-28T10:00:00Z" };
  await app.clock!.runFor(6_000);
  await app.waitFor("text:Songs without a match are recognized by their sound.");
  expect(app.shows("id:sound-account-code")).toBe(false);
  await app.press("id:sound-account-remove");
  await app.waitFor("id:sound-account-connect");
});

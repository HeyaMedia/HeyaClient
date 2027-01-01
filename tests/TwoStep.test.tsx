// Two-step sign-in: turning it on and off, the second question of the sign-in
// form, and another name for an account.
import { type App, expect, open, test } from "nsh/test";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";
import { openArea } from "./support/settings";

const wide = { width: 1360, height: 1100, platform: "macos" as const };

async function security(state = serverState()) {
  const app = await open("../App.tsx", {
    ...wide,
    network: network(state),
    storage: signedInStorage,
  });
  await app.press("id:settings");
  await openArea(app, "Security");
  await app.waitFor("id:change-username");
  return { app, state };
}
async function press(app: App, id: string) {
  await app.waitFor("id:" + id);
  await app.press("id:" + id);
}

test("the setup asks for the password and a first code, and shows the recovery codes once", async () => {
  const { app, state } = await security();
  await press(app, "two-step-setup");
  await app.type("id:two-step-password", "wrong");
  await press(app, "two-step-next");
  await app.waitFor("text:The password is not right.");
  expect(app.shows("id:two-step-qr")).toBe(false);
  await app.clear("id:two-step-password");
  await app.type("id:two-step-password", "owner password");
  await press(app, "two-step-next");
  await app.waitFor("id:two-step-qr");
  expect(app.texts()).toContain("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP");
  await app.type("id:two-step-code", "000000");
  await press(app, "two-step-next");
  await app.waitFor("id:two-step-error");
  expect(state.twoStep.enabled).toBe(false);
  await app.clear("id:two-step-code");
  await app.type("id:two-step-code", "123456");
  await press(app, "two-step-next");
  await app.waitFor("id:recovery-codes");
  expect(app.texts()).toContain("SAMPLE-CODE-0ABC-DEFG");
  expect(app.shows("id:two-step-qr")).toBe(false);
  await press(app, "recovery-done");
  await app.waitFor("id:two-step-on");
  expect(app.shows("id:recovery-codes")).toBe(false);

  await press(app, "two-step-off");
  await app.type("id:prove-password", "owner password");
  await app.type("id:prove-code", "123456");
  await press(app, "prove-save");
  await app.waitFor("id:two-step-setup");
  expect(state.twoStep.enabled).toBe(false);
});

test("the sign-in form asks for a code only when the server does", async () => {
  const sent: Record<string, unknown>[] = [];
  const answers = network(serverState());
  const app = await open("../App.tsx", {
    ...wide,
    network: {
      ["POST " + origin + "/v1/sessions"]: (r: { body?: string | null }) => {
        const body = JSON.parse(r.body ?? "{}");
        sent.push(body);
        if (!body.code) return { status: 401, body: { code: "code_required" } };
        if (body.code !== "123456") return { status: 401, body: { code: "two_step_code_wrong" } };
        return { status: 201, body: { token: signedInStorage["heya.token"] } };
      },
      ...answers,
    },
    storage: { "heya.server": origin, "heya.username": "owner" },
  });
  await app.press("id:settings");
  await openArea(app, "Server");
  await app.waitFor("id:server-password");
  await app.type("id:server-password", "owner password");
  expect(app.shows("id:sign-in-code")).toBe(false);
  await press(app, "sign-in");
  await app.waitFor("id:sign-in-code");
  // Asking is no mistake of the person who signs in.
  expect(app.shows("id:sign-in-error")).toBe(false);
  // The field has the focus, so the digits go there without a press.
  for (const digit of "000000") await app.keyboard.press(digit);
  await press(app, "sign-in");
  await app.waitFor("id:sign-in-error");
  await app.clear("id:sign-in-code");
  await app.type("id:sign-in-code", "123456");
  await press(app, "sign-in");
  await app.waitUntil(() => !!app.storage()["heya.token"]);
  expect(sent.map((body) => body.code)).toEqual([undefined, "000000", "123456"]);
  expect(Object.values(app.storage()).join()).not.toContain("123456");
});

test("people change their name, and the app shows the new one", async () => {
  const { app, state } = await security();
  await press(app, "change-username");
  await app.clear("id:username-new");
  await app.type("id:username-new", "viewer");
  await app.type("id:username-password", "owner password");
  await press(app, "username-save");
  await app.waitFor("text:Another account has this name.");
  await app.clear("id:username-new");
  await app.type("id:username-new", "captain");
  await press(app, "username-save");
  await app.waitUntil(() => !app.shows("id:username-new"));
  expect(state.users[0].username).toBe("captain");
  expect(app.storage()["heya.username"]).toBe("captain");
  expect(app.texts()).toContain("captain");
});

test("an administrator turns two-step sign-in off for somebody, and renames them", async () => {
  const state = serverState();
  const viewer = state.users.find((user) => user.username === "viewer")!;
  viewer.two_step = true;
  const { app } = await security(state);
  await openArea(app, "Accounts");
  const edit = async () => {
    await press(app, "edit-user-viewer");
    await press(app, "user-tab-account");
  };
  await edit();
  await press(app, "user-two-step");
  await press(app, "confirm-action");
  await app.waitUntil(() => !viewer.two_step);
  await app.waitUntil(() => !app.shows("id:user-two-step"));
  await edit();
  expect(app.shows("id:user-two-step")).toBe(false);
  await press(app, "user-rename");
  await app.clear("id:rename-username");
  await app.type("id:rename-username", "guest");
  await press(app, "rename-save");
  await app.waitUntil(() => viewer.username === "guest");
});

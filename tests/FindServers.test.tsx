// The first sign-in shows the servers of the home network by itself.
import { expect, open, test } from "nsh/test";

const start = (servers: () => unknown, storage: Record<string, string> = {}, available = true) =>
  open("../App.tsx", {
    storage,
    // Nothing answers: the form is there without a server too.
    network: { "GET *": { status: 404, body: {} }, "POST *": { status: 404, body: {} } },
    modules: { "heya-native": { "Nearby.available": available, "Nearby.servers": servers } },
  });
type App = Awaited<ReturnType<typeof start>>;
async function form(app: App) {
  if (!app.shows("id:server-address")) {
    await app.waitFor("text:Connect to a server");
    await app.press("text:Connect to a server");
  }
  await app.waitFor("id:server-address");
}
const found = "http://192.168.1.20:3070";

test("a new device shows the servers at home, and fills in the one that you choose", async () => {
  const app = await start(() => [{ name: "Living room", address: found }]);
  await form(app);
  await app.waitFor("id:found-" + found);
  // Only a choice changes the address, since anybody on the network can announce a server.
  expect(app.value("id:server-address")).not.toBe(found);
  await app.press("id:found-" + found);
  expect(app.value("id:server-address")).toBe(found);
  await app.waitFor("text:Chosen");
});

test("nothing found leaves the address to type, and looks again on request", async () => {
  let asked = 0;
  const app = await start(() => (asked++, []));
  await form(app);
  await app.waitFor("id:no-servers");
  expect(asked).toBe(1);
  await app.press("text:Search again");
  await app.waitUntil(() => asked === 2);
});

test("somebody who was signed in before is not searched for", async () => {
  let asked = 0;
  const app = await start(() => (asked++, []), { "heya.server": found, "heya.username": "viewer" });
  await form(app);
  await app.waitFor("text:Find servers on this network");
  expect(asked).toBe(0);
});

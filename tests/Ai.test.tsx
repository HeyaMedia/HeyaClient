// Settings › AI, with the choices of a person, and Administration › AI, with those of the server.
import { expect, open, test } from "nsh/test";
import { openArea } from "./support/settings";
import { network, origin, serverState, signedInStorage } from "../fixtures/server";

const model = (name: string, input: number, output: number) => ({
  model: name,
  makes: "text",
  input_cents: input,
  cached_cents: input / 10,
  output_cents: output,
});
const provider = "https://api.openai.com/v1";

async function launch(
  area: string,
  change: {
    ai?: object;
    mine?: object;
    /** What the provider lists. Without it, the server is an older one. */
    listed?: object;
    state?: ReturnType<typeof serverState>;
    /** Whether the account is an administrator. */
    admin?: boolean;
  } = {},
) {
  const models = [model("small-1", 20, 125), model("large-1", 200, 1250)];
  const ai = {
    on: false,
    address: provider,
    state: "off",
    has_key: false,
    cents_per_month: 500,
    cents_used: 123,
    month_ends_at: "2027-01-01T00:00:00Z",
    models,
    tasks: [
      { name: "assistant", title: "Assistant", needs: "text", ...models[1]! },
      { name: "poems", title: "Write a poem", needs: "text", ...models[0]! },
    ],
    host_voices: [] as { character: string; voice: string | null; suggested: string }[],
    ...change.ai,
  };
  const mine = { on: true, may_use_history: false, state: "ready", tasks: [], ...change.mine };
  const path = origin + "/v1/admin/ai";
  const own = origin + "/v1/account/ai";
  const answer = (body: unknown) => ({ body: JSON.stringify(body) });
  const app = await open("../App.tsx", {
    width: 1380,
    height: 1100,
    platform: "macos",
    network: {
      ["GET " + path]: () => answer(ai),
      ["PUT " + path]: (request) => {
        const { tasks, host_voices, ...rest } = JSON.parse(request.body ?? "{}");
        for (const one of host_voices ?? []) {
          Object.assign(ai.host_voices.find((v) => v.character === one.character)!, one);
        }
        if (rest.address !== ai.address) ai.has_key = false;
        Object.assign(ai, rest);
        for (const task of tasks ?? []) {
          Object.assign(ai.tasks.find((t) => t.name === task.name)!, { model: task.model });
        }
        ai.state = !ai.on ? "off" : ai.has_key ? "ready" : "no_key";
        return answer(ai);
      },
      ["PUT " + path + "/key"]: () => {
        ai.has_key = true;
        return answer(ai);
      },
      ["POST " + path + "/test"]: (request) =>
        answer(request.body ? { result: "ready", cents: 0.2 } : { result: "no_credit" }),
      ...(change.listed ? { ["GET " + path + "/models"]: () => answer(change.listed) } : {}),
      ...(change.listed
        ? { ["GET " + path + "/models?again=true"]: () => answer(change.listed) }
        : {}),
      ["GET " + own]: () => answer(mine),
      ["PUT " + own]: (request) => answer(Object.assign(mine, JSON.parse(request.body ?? "{}"))),
      // The first route that fits answers.
      ...(change.admin === false
        ? {
          ["GET " + origin + "/v1/sessions/current"]: () =>
            answer({ id: "me", username: "guest", admin: false, permissions: {} }),
        }
        : {}),
      ...network(change.state ?? serverState()),
    },
    storage: signedInStorage,
  });
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await openArea(app, area);
  const sent = (method: string, where: string) =>
    app.requests().filter((r) => r.method === method && r.url === origin + where)
      .map((r) => JSON.parse(r.body ?? "null"));
  const shown = (part: string) => app.texts().some((text) => text.includes(part));
  return { app, sent, shown };
}

test("AI is off at first, and gets a key that is never shown", async () => {
  const { app, sent, shown } = await launch("AI provider");
  await app.waitFor("id:ai-on");
  expect(app.accessibility("id:ai-on")?.checked).toBe("false");
  expect(shown("$1.23 of $5.00")).toBe(true);
  await app.press("id:ai-service");
  await app.waitFor("id:ai-key-change");
  await app.press("id:ai-key-change");
  await app.type("id:ai-key-text", "secret-key");
  await app.press("id:ai-key-save");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai/key").length === 1);
  expect(sent("PUT", "/v1/admin/ai/key")).toEqual([{ key: "secret-key" }]);
  expect(shown("secret-key")).toBe(false);
  await openArea(app, "AI provider");
  await app.waitFor("id:ai-on");
  await app.press("id:ai-on");
  await app.waitUntil(() => app.accessibility("id:ai-on")?.checked === "true");
  expect(sent("PUT", "/v1/admin/ai")).toEqual([
    { on: true, address: provider, cents_per_month: 500 },
  ]);
  await app.press("id:ai-service");
  await app.waitFor("id:ai-test");
  await app.press("id:ai-test");
  await app.waitUntil(() => shown("has no credit left"));
});

test("the limit is an amount in dollars, and a new address says that the key goes", async () => {
  const { app, sent, shown } = await launch("AI provider", { ai: { has_key: true } });
  await app.waitFor("id:ai-limit");
  await app.clear("id:ai-limit");
  await app.press("id:ai-save");
  expect(shown("Enter the limit as an amount")).toBe(true);
  expect(sent("PUT", "/v1/admin/ai")).toEqual([]);
  await app.type("id:ai-limit", "7,50");
  expect(app.shows("id:ai-moved")).toBe(false);
  await app.clear("id:ai-address");
  await app.type("id:ai-address", "http://ai.local:1234/v1");
  await app.waitFor("id:ai-moved");
  await app.press("id:ai-save");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 1);
  expect(sent("PUT", "/v1/admin/ai")).toEqual([
    { on: false, address: "http://ai.local:1234/v1", cents_per_month: 750 },
  ]);
});

test("each task has a model, and an unknown model needs its prices", async () => {
  const { app, sent, shown } = await launch("AI provider");
  // A task that this app does not know has the server's name.
  await app.waitFor("text:Write a poem");
  await app.press("id:ai-choose-assistant");
  await app.waitFor("id:ai-price");
  expect(shown("$2.00 to read, $12.50 to write.")).toBe(true);
  // An older server cannot try a model.
  expect(app.shows("id:ai-model-try")).toBe(false);
  await app.press("id:ai-model-another");
  await app.type("id:ai-model-name", "home-1");
  await app.press("id:ai-model-save");
  expect(shown("Enter all three prices")).toBe(true);
  await app.type("id:ai-price-input", "0.05");
  await app.type("id:ai-price-cached", "0.005");
  await app.type("id:ai-price-output", "0.4");
  await app.press("id:ai-model-save");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 1);
  expect(sent("PUT", "/v1/admin/ai")[0].tasks).toEqual([{
    name: "assistant",
    on: true,
    model: "home-1",
    prices: { input_cents: 5, cached_cents: 0.5, output_cents: 40 },
  }]);
});

const prices = { input_cents: 200, cached_cents: 20, output_cents: 1250 };
const listed = (models: object[]) => ({
  asked_at: "2026-12-27T10:00:00Z",
  listed: true,
  tasks: [{ name: "assistant", models }],
});

test("a model comes from the provider's list, and is tried before it is saved", async () => {
  const { app, sent, shown } = await launch("AI provider", {
    listed: listed([
      { model: "large-1", group: "fits", mark: "best", prices, test_cents: 0.4 },
      { model: "small-1", group: "fits", mark: "cheapest", prices, ends_on: "2027-01-31" },
      { model: "odd-1", group: "other" },
    ]),
  });
  await app.waitFor("id:ai-test-assistant");
  await app.press("id:ai-test-assistant");
  await app.waitUntil(() => shown("The model works. It cost $0.002."));
  await app.press("id:ai-choose-assistant");
  await app.waitFor("id:ai-model-small-1");
  expect(app.texts()).toContain("Best");
  expect(shown("The provider ends it on January 31, 2027.")).toBe(true);
  expect(shown("A test costs about $0.004.")).toBe(true);
  expect(app.shows("id:ai-model-odd-1")).toBe(false);
  await app.press("id:ai-models-more");
  await app.press("id:ai-model-odd-1");
  // Without a known price, the limit needs one.
  expect(shown("Price unknown.")).toBe(true);
  await app.press("id:ai-model-save");
  expect(shown("Enter all three prices")).toBe(true);
  expect(sent("PUT", "/v1/admin/ai")).toEqual([]);
  await app.press("id:ai-model-small-1");
  expect(app.shows("id:ai-price-input")).toBe(false);
  await app.press("id:ai-model-try");
  await app.waitFor("id:ai-tried");
  await app.press("id:ai-model-save");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 1);
  expect(sent("PUT", "/v1/admin/ai")[0].tasks).toEqual([
    { name: "assistant", on: true, model: "small-1" },
  ]);
  expect(sent("POST", "/v1/admin/ai/test")).toEqual([
    { task: "assistant" },
    { task: "assistant", model: "small-1" },
  ]);
});

test("each character of the radio host has a voice, which any other name can replace", async () => {
  const { app, sent, shown } = await launch("AI provider", {
    ai: {
      host_voices: [
        { character: "easy_going", voice: null, suggested: "meridian" },
        { character: "cheeky", voice: null, suggested: "halo" },
        { character: "late_night", voice: null, suggested: "stone" },
      ],
    },
    listed: {
      ...listed([]),
      voice_list: ["meridian", "halo", "stone"].map((name) => ({
        name,
        title: null,
        language: "en",
        gender: name === "halo" ? "feminine" : "masculine",
        accent: name === "halo" ? "british" : null,
      })),
    },
  });
  await app.waitFor("id:ai-voice-choose-cheeky");
  expect(shown("Halo (F)")).toBe(true);
  expect(app.texts()).toContain("Late night");
  await app.press("id:ai-voice-choose-cheeky");
  await app.waitFor("id:radio-host-voice-stone");
  await app.press("id:radio-host-voice-stone");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 1);
  expect(sent("PUT", "/v1/admin/ai")[0].host_voices).toEqual([
    { character: "cheeky", voice: "stone" },
  ]);
  await app.type("id:radio-host-voice-name", "voice_7");
  await app.press("id:radio-host-voice-use");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 2);
  expect(sent("PUT", "/v1/admin/ai")[1].host_voices[0].voice).toBe("voice_7");
  await app.waitFor("id:radio-host-voice-voice_7");
  await app.press("id:radio-host-voice-suggested");
  await app.waitUntil(() => sent("PUT", "/v1/admin/ai").length === 3);
  expect(sent("PUT", "/v1/admin/ai")[2].host_voices).toEqual([
    { character: "cheeky", voice: null },
  ]);
});

test("a provider that lists nothing leaves typing, and a model that is gone says so", async () => {
  const { app, sent, shown } = await launch("AI provider", {
    ai: {
      tasks: [{
        name: "assistant",
        title: "Assistant",
        needs: "text",
        ...model("old-1", 5, 40),
      }],
    },
    listed: {
      ...listed([]),
      listed: false,
      tasks: [{ name: "assistant", models: [], gone: true }],
    },
  });
  await app.waitUntil(() => shown("The provider no longer lists this model."));
  await app.press("id:ai-choose-assistant");
  await app.waitFor("id:ai-model-name");
  expect(shown("The provider names no models. You can enter one.")).toBe(true);
  // Its name and prices are there already.
  await app.press("id:ai-model-try");
  await app.waitFor("id:ai-tried");
  expect(sent("POST", "/v1/admin/ai/test")).toEqual([{
    task: "assistant",
    model: "old-1",
    prices: { input_cents: 5, cached_cents: 0.5, output_cents: 40 },
  }]);
});

test("an unknown voice model can have a price for a minute of speech", async () => {
  const { app, sent } = await launch("AI provider", {
    ai: {
      tasks: [{
        name: "host",
        title: "Radio host",
        needs: "speech",
        ...model("live-9", 0, 0),
        minute_cents: 5,
      }],
    },
    listed: {
      ...listed([]),
      tasks: [{ name: "host", models: [{ model: "live-9", group: "fits" }] }],
    },
  });
  await app.waitFor("id:ai-choose-host");
  await app.press("id:ai-choose-host");
  await app.waitFor("id:ai-price-minute");
  await app.press("id:ai-model-try");
  await app.waitUntil(() => sent("POST", "/v1/admin/ai/test").length === 1);
  await app.waitFor("id:ai-tried");
  // Another model starts without prices. The one of a minute may stay empty.
  await app.press("id:ai-model-another");
  await app.type("id:ai-model-name", "live-10");
  await app.type("id:ai-price-input", "1");
  await app.type("id:ai-price-cached", "1");
  await app.type("id:ai-price-output", "1");
  await app.press("id:ai-model-try");
  await app.waitUntil(() => sent("POST", "/v1/admin/ai/test").length === 2);
  expect(sent("POST", "/v1/admin/ai/test").map((r) => r.prices.minute_cents)).toEqual([5, 0]);
});

test("an account turns AI off for itself, and allows its history on its own", async () => {
  const { app, sent } = await launch("AI");
  await app.waitFor("id:my-ai-history");
  await app.press("id:my-ai-history");
  await app.waitUntil(() => app.accessibility("id:my-ai-history")?.checked === "true");
  await app.press("id:my-ai");
  await app.waitUntil(() => !app.shows("id:my-ai-history"));
  expect(sent("PUT", "/v1/account/ai")).toEqual([
    { on: true, may_use_history: true },
    { on: false, may_use_history: true },
  ]);
});

test("an account that may not use AI sees no switch for it", async () => {
  const { app } = await launch("AI", { mine: { state: "not_allowed" } });
  await app.waitFor("text:The administrator does not allow AI for your account.");
  expect(app.shows("id:my-ai")).toBe(false);
  expect(app.shows("id:my-mcp")).toBe(false);
});

test("an AI app gets a token that may only read, and the text to paste", async () => {
  const state = serverState();
  state.mcp.enabled = true;
  const { app, sent, shown } = await launch("AI", { state });
  await app.waitFor("id:mcp-connect");
  expect(shown(origin + "/mcp")).toBe(true);
  await app.press("id:mcp-connect");
  await app.type("id:token-name", "Claude Code");
  await app.press("id:token-save");
  await app.waitFor("id:mcp-setup");
  expect(sent("POST", "/v1/account/tokens")).toEqual([
    { name: "Claude Code", days: 365, read_only: true },
  ]);
  const secret = "5ec7e7".padEnd(64, "0");
  expect(app.texts()).toContain(
    `claude mcp add --transport http heya ${origin}/mcp --header "Authorization: Bearer ${secret}"`,
  );
  await app.press("id:mcp-kind-Other apps");
  const setup = app.texts().find((text) => text.startsWith("{"))!;
  expect(JSON.parse(setup).mcpServers.heya).toEqual({
    type: "http",
    url: origin + "/mcp",
    headers: { Authorization: "Bearer " + secret },
  });
  await app.press("id:token-done");
  await app.waitUntil(() => shown("Read only"));
  await app.press("id:my-mcp");
  await app.waitUntil(() => !app.shows("id:mcp-connect"));
  expect(sent("PUT", "/v1/account/mcp")).toEqual([{ on: false }]);
});

test("AI apps are off for the server until an administrator turns them on", async () => {
  const { app, sent } = await launch("AI");
  await app.waitFor("id:my-ai");
  expect(app.shows("id:my-mcp")).toBe(false);
  await app.press("id:my-ai-server");
  await app.waitFor("id:mcp");
  await app.press("id:mcp");
  await app.waitFor("text:AI apps can now use this server.");
  expect(sent("PUT", "/v1/admin/apps/mcp")).toEqual([{ enabled: true }]);
  await openArea(app, "AI");
  await app.waitFor("id:mcp-connect");
});

test("without AI on the server, a page says so in one sentence and shows no switches", async () => {
  const { app } = await launch("AI", { admin: false, mine: { state: "off" } });
  await app.waitFor("text:AI is off on this server.");
  await app.waitUntil(() => !app.shows("id:side-AI provider"));
  for (const id of ["my-ai", "my-ai-history", "my-mcp", "my-ai-server"]) {
    expect(app.shows("id:" + id)).toBe(false);
  }
});

test("an administrator sets AI up from the own page, also when only the key is missing", async () => {
  const { app } = await launch("AI", { mine: { state: "no_key" } });
  await app.waitFor("text:AI is off on this server.");
  expect(app.shows("id:my-ai")).toBe(false);
  await app.press("id:my-ai-server");
  await app.waitFor("id:ai-users");
  await app.press("id:ai-service");
  await app.waitFor("id:ai-key-change");
});

// The app goes from http to the https address of the same server, and to no other server.
import { expect, open, test } from "nsh/test";
import {
  network,
  origin as typed,
  serverState,
  signedInStorage,
  testToken,
} from "../fixtures/server";
import { openArea } from "./support/settings";

const https = "https://heya.example.com";
const id = "0123456789abcdef0123456789abcdef";
type Body = Record<string, unknown>;
type Pair = { privateKey: never; publicKey: never };
const base64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const newKey = async () => {
  const pair = await crypto.subtle.generateKey("Ed25519" as never, true, [
    "sign",
    "verify",
  ]) as unknown as Pair;
  return { pair, key: base64(await crypto.subtle.exportKey("raw", pair.publicKey) as ArrayBuffer) };
};
const own = await newKey();
const foreign = await newKey();
const known = (more: object = {}) => JSON.stringify({ [typed]: { id, key: own.key, ...more } });

/** What the https address does with the question for a proof. */
type Proof = "right" | "signature" | "key" | "id" | "url" | "old" | "version" | "never" | number;

async function launch(
  { storage = {}, proof = "right", list = [https], fits = true, platform = "macos" }: {
    storage?: Record<string, string>;
    proof?: Proof;
    list?: (string | { url: string; place: "home" | "outside" })[];
    fits?: boolean;
    platform?: "macos" | "web";
  } = {},
) {
  const state = {
    proof: proof as Proof,
    list,
    key: own.key,
    id,
    fits,
    /** Addresses where nothing answers. */
    down: new Set<string>(),
    /** What an address answers to other requests, by method. */
    answers: {} as Record<string, { status: number; body?: unknown }>,
    lines: [] as string[],
  };
  const challenges: string[] = [];
  let reached = 0;
  async function prove(text: string) {
    const { challenge, url } = JSON.parse(text) as { challenge: string; url: string };
    challenges.push(challenge);
    const { proof } = state;
    if (typeof proof === "number") return { status: proof, body: { code: "not_here" } };
    if (proof === "never") return { delay: 1e9, body: {} };
    const words = [
      "heya-server-proof-v1",
      id,
      proof === "old" ? challenges[0] : challenge,
      proof === "url" ? "https://elsewhere.test" : url,
    ].join("\n");
    const { privateKey } = (proof === "key" ? foreign : own).pair;
    const signed = base64(
      await crypto.subtle.sign(
        "Ed25519" as never,
        privateKey,
        new TextEncoder().encode(words),
      ) as ArrayBuffer,
    );
    return {
      body: {
        server_id: proof === "id" ? "f".repeat(32) : id,
        version: proof === "version" ? 2 : 1,
        signature: proof === "signature" ? btoa("x".repeat(64)) : signed,
      },
    };
  }
  const answer = async (r: { method: string; url: string; body?: string | null }) => {
    const at = r.url.split("/").slice(0, 3).join("/");
    if (state.down.has(at)) return { error: "nobody answers" };
    const path = r.url.slice(at.length);
    if (path === "/v1/server/proof") return await prove(r.body!);
    if (path === "/v1/server/addresses") {
      return {
        body: {
          server_id: state.id,
          key: state.key,
          version: 1,
          addresses: state.list.map((one) =>
            typeof one === "string" ? { url: one, place: "outside" } : one
          ),
        } as Body,
      };
    }
    if (path === "/v1/sessions") return { status: 201, body: { token: testToken + "2" } as Body };
    const other = state.answers[r.method + " " + at];
    return other ?? (r.method === "GET" ? { body: {} as Body } : { status: 204 });
  };
  const app = await open("./support/WayApp.tsx", {
    platform,
    clock: {},
    storage: { ...signedInStorage, ...storage },
    network: {
      "GET http://socket.test/lines": () => ({ body: state.lines.join("\n") }),
      "POST http://socket.test/lines": { status: 204 },
      ...Object.fromEntries(
        ["GET", "POST", "PUT", "DELETE"].map((method) => [method + " *", answer]),
      ),
    },
    modules: {
      "heya-native": {
        "ServerProof.reaches": () => {
          reached++;
          return state.fits;
        },
      },
    },
  });
  const pass = async (seconds: number) => {
    for (let i = 0; i < seconds; i++) await app.clock!.runFor(1000);
  };
  const to = (at: string) =>
    app.requests().filter((r) => r.url.startsWith(at + "/")).map((r) => ({
      call: r.method + " " + r.url.slice(at.length),
      signed: JSON.stringify(r).includes(testToken),
    }));
  const calls = (at: string, path: string) => to(at).filter((r) => r.call.endsWith(path)).length;
  const sockets = () =>
    app.texts().find((text) => text.startsWith("sockets "))!.split(" ").slice(1).filter(Boolean);
  /** No request and no connection with the session went anywhere but to the typed address. */
  const safe = () => {
    const away = app.requests().filter((r) =>
      !r.url.startsWith(typed + "/") && !r.url.startsWith("http://socket.test/")
    );
    expect(away.filter((r) => JSON.stringify(r).includes(testToken))).toEqual([]);
    expect(away.filter((r) => !r.url.endsWith("/v1/server/proof"))).toEqual([]);
    // A connection carries the session too.
    expect(sockets().filter((url) => !url.startsWith("ws://heya.test:3070/"))).toEqual([]);
    expect(sockets().length).toBeGreaterThan(0);
  };
  let turn = 0;
  const press = async (name: string, end = "fine") => {
    await app.press("id:" + name);
    await app.waitFor("text:said " + ++turn + " " + end);
  };
  const uses = (at: string) => app.waitFor("text:way " + at);
  await app.waitFor("text:name " + (storage["heya.server"] ?? typed) + " owner");
  return {
    app,
    state,
    sockets,
    challenges,
    pass,
    to,
    calls,
    safe,
    press,
    uses,
    reached: () => reached,
  };
}

test("a right proof changes the way, and the name of the server stays", async () => {
  const { app, to, calls, press, uses, reached, sockets } = await launch();
  await uses(https);
  expect(app.shows("text:name " + typed + " owner")).toBe(true);
  // The first thing that https heard was the question without the session.
  expect(to(https)[0]).toEqual({ call: "POST /v1/server/proof", signed: false });
  await press("get");
  expect(to(https).at(-1)).toEqual({ call: "GET /v1/admin/queues", signed: true });
  await app.waitUntil(() => sockets().at(-1) === "wss://heya.example.com/v1/events/ws");
  expect([calls(typed, "/v1/server/addresses"), reached()]).toEqual([1, 1]);
});

for (
  const proof of [
    "signature",
    "key",
    "id",
    "url",
    "version",
    403,
    429,
    500,
    302,
    "never",
  ] as Proof[]
) {
  test("the session stays at the typed address when the proof is: " + proof, async () => {
    const { app, pass, press, calls, safe } = await launch({ proof });
    await pass(8);
    await press("get");
    expect(calls(https, "/v1/server/proof")).toBe(1);
    expect(app.shows("text:way " + typed)).toBe(true);
    expect(app.shows("text:link online")).toBe(true);
    safe();
  });
}

test("a proof for an earlier question is not taken", async () => {
  const { app, state, pass, challenges, safe } = await launch({ proof: 403 });
  await pass(3);
  state.proof = "old";
  await app.wake();
  await pass(3);
  expect(challenges.length).toBe(2);
  expect(challenges[0]).not.toBe(challenges[1]);
  expect(/^[0-9a-f]{64}$/.test(challenges[1])).toBe(true);
  expect(app.shows("text:way " + typed)).toBe(true);
  safe();
});

test("strange addresses in the list are not asked at all", async () => {
  const { app, pass, safe } = await launch({
    list: [
      "http://heya.example.com",
      "https://heya.example.com/path",
      "https://heya.example.com?x=1",
      "https://name@heya.example.com",
      "https://heya.example.com\\@elsewhere.test",
      "https://heya example.com",
      "https://",
      "javascript:alert(1)",
      "",
    ],
  });
  await pass(5);
  const foreign = app.requests().map((r) => r.url).filter((url) =>
    !url.startsWith(typed + "/") && !url.startsWith("http://socket.test/")
  );
  expect(foreign).toEqual([]);
  safe();
});

test("another key or server at the typed address ends the session", async () => {
  for (const other of [{ key: foreign.key }, { id: "e".repeat(32) }]) {
    const { app, state, pass, safe } = await launch({
      storage: { "heya.server.keys": known() },
      proof: 403,
      list: [],
    });
    await pass(2);
    expect(app.shows("text:link online")).toBe(true);
    Object.assign(state, other);
    await app.wake();
    await app.waitFor("text:link expired");
    safe();
  }
});

test("a new sign-in takes the new key of the server", async () => {
  const { app, state, press, uses } = await launch({
    storage: { "heya.server.keys": known() },
  });
  await uses(https);
  Object.assign(state, { key: foreign.key, proof: "key" });
  await app.wake();
  await app.waitFor("text:link expired");
  await press("sign-in");
  await uses(https);
  expect(app.shows("text:name " + typed + " ada")).toBe(true);
});

test("a start with a known way costs one question and no list", async () => {
  const { state, app, uses, calls, reached, pass } = await launch({
    storage: { "heya.server.keys": known({ way: { url: https, place: "outside" } }) },
  });
  await uses(https);
  await pass(3);
  expect(calls(https, "/v1/server/proof")).toBe(1);
  expect([calls(typed, "/v1/server/addresses"), reached()]).toEqual([0, 0]);
  // It is not there any more: the list names the next one.
  const next = "https://next.example.com";
  state.down.add(https);
  state.list = [https, next];
  await app.wake();
  await uses(next);
  expect(calls(typed, "/v1/server/addresses")).toBe(1);
});

test("an address that the music player cannot use is asked about once", async () => {
  const { app, pass, reached, calls, safe } = await launch({ fits: false });
  await pass(3);
  await app.wake();
  await pass(3);
  expect([reached(), calls(https, "/v1/server/proof")]).toEqual([1, 1]);
  expect(app.shows("text:way " + typed)).toBe(true);
  safe();
});

test("a video goes on, and the change after it reads nothing twice", async () => {
  const { app, state, pass, uses, safe, sockets } = await launch({ proof: 403 });
  await pass(2);
  await app.press("id:video");
  const marks = { catalog: "1", profile: "1" };
  state.lines.push(JSON.stringify({ type: "marks", marks }));
  state.lines.push("connect:" + JSON.stringify({ type: "resync", reason: "connected", marks }));
  await pass(3);
  state.proof = "right";
  await app.wake();
  await pass(5);
  expect(app.shows("text:way " + typed)).toBe(true);
  safe();
  const gaps = app.shows("text:gaps 0");
  await app.press("id:video");
  await uses(https);
  await app.waitUntil(() => sockets().at(-1) === "wss://heya.example.com/v1/events/ws");
  await pass(5);
  expect([gaps, app.shows("text:gaps 0")]).toEqual([true, true]);
});

test("the typed address takes over when the way is gone", async () => {
  const { app, state, press, uses, to, calls } = await launch();
  await uses(https);
  state.down.add(https);
  await press("get");
  await uses(typed);
  expect(to(https).at(-1)?.call).toBe("GET /v1/admin/queues");
  expect(to(typed).at(-1)?.call).toBe("GET /v1/admin/queues");
  expect(app.shows("text:link online")).toBe(true);
  // Nothing asks for the way again until something happens.
  const before = calls(https, "/v1/server/proof");
  await press("get");
  expect(calls(https, "/v1/server/proof")).toBe(before);
  state.down.clear();
  await app.wake();
  await uses(https);
});

test("only a request that may arrive twice is sent again", async () => {
  const { app, state, press, uses, calls } = await launch();
  const lose = async () => {
    state.down.clear();
    await app.wake();
    await uses(https);
    state.down.add(https);
  };
  await lose();
  await press("put");
  expect(calls(typed, "/v1/admin/markers")).toBe(1);
  await lose();
  // The first one did it, and only its answer was lost.
  state.answers["DELETE " + typed] = { status: 404, body: { code: "not_found" } };
  await press("delete");
  await lose();
  await press("post", "offline");
  expect([calls(https, "/v1/admin/scans"), calls(typed, "/v1/admin/scans")]).toEqual([1, 0]);
  await uses(typed);
  expect(app.shows("text:link online")).toBe(true);
  await press("post");
  // A 404 of a first request is an answer like any other.
  await press("delete", "not_found");
});

test("a refusal at the way is an answer and not a lost way", async () => {
  const { app, state, press, uses, calls } = await launch();
  await uses(https);
  state.answers["PUT " + https] = { status: 403, body: { code: "forbidden" } };
  await press("put", "forbidden");
  expect(calls(typed, "/v1/admin/markers")).toBe(0);
  expect(app.shows("text:way " + https)).toBe(true);
  // A proxy without its server.
  state.answers["PUT " + https] = { status: 502 };
  await press("put");
  expect(calls(typed, "/v1/admin/markers")).toBe(1);
  expect(app.shows("text:way " + typed)).toBe(true);
});

test("both addresses are away: the app says so, and finds the way when one answers", async () => {
  const { app, state, press, uses } = await launch();
  await uses(https);
  state.down.add(https).add(typed);
  await press("get", "offline");
  expect(app.shows("text:link offline")).toBe(true);
  state.down.clear();
  await press("get");
  await uses(https);
  expect(app.shows("text:link online")).toBe(true);
});

test("the browser stays at its address", async () => {
  const { pass, calls, safe } = await launch({ platform: "web" });
  await pass(3);
  expect(calls(typed, "/v1/server/addresses")).toBe(0);
  safe();
});

test("from an address at home only one for home is taken", async () => {
  for (
    const home of [
      "http://192.168.1.20:3070",
      "http://100.100.1.2:3070",
      "http://[fd00::1]:3070",
      "http://nas:3070",
      "http://nas.local:3070",
      "http://nas.tail1234.ts.net:3070",
    ]
  ) {
    const { app, state, pass, calls, uses } = await launch({
      storage: {
        "heya.server": home,
        // Also not one that was kept.
        "heya.server.keys": JSON.stringify({
          [home]: { id, key: own.key, way: { url: https, place: "outside" } },
        }),
      },
    });
    await pass(3);
    expect(calls(home, "/v1/server/addresses")).toBe(1);
    expect(app.requests().some((r) => r.url.startsWith(https))).toBe(false);
    expect(app.shows("text:way " + home)).toBe(true);
    const near = "https://nas.example.com";
    state.list = [https, { url: near, place: "home" }];
    await app.wake();
    await uses(near);
    expect(app.requests().some((r) => r.url.startsWith(https))).toBe(false);
  }
});

test("from a public address the ones for outside come first", async () => {
  const near = "https://nas.example.com";
  const { app, state, uses } = await launch({ list: [{ url: near, place: "home" }, https] });
  await uses(https);
  expect(app.requests().some((r) => r.url.startsWith(near))).toBe(false);
  state.down.add(https);
  await app.wake();
  await uses(near);
});

test("a server on this computer keeps its address", async () => {
  const here = "http://127.0.0.1:3070";
  const { pass, calls, uses } = await launch({ storage: { "heya.server": here } });
  await pass(3);
  expect([calls(here, "/v1/server/addresses"), calls(https, "/v1/server/proof")]).toEqual([0, 0]);
  await uses(here);
});

test("an https address that somebody typed asks for nothing", async () => {
  const { app, state, pass, press, calls } = await launch({
    storage: {
      "heya.server": https,
      "heya.server.keys": known({ way: { url: https, place: "outside" } }),
    },
  });
  await pass(3);
  expect([calls(https, "/v1/server/addresses"), calls(https, "/v1/server/proof")]).toEqual([0, 0]);
  state.down.add(https);
  await press("get", "offline");
  // Never from https to http.
  expect(app.requests().some((r) => r.url.startsWith("http://heya"))).toBe(false);
});

test("Settings names the address in use only when it is another one", async () => {
  const state = serverState();
  const shared = network(state);
  let there = false;
  const app = await open("../App.tsx", {
    width: 1200,
    height: 900,
    platform: "macos",
    storage: {
      ...signedInStorage,
      "heya.server.keys": known({ way: { url: https, place: "outside" } }),
    },
    network: {
      ...shared,
      ["GET " + https + "/*"]: shared["GET " + typed + "/*"],
      ["POST " + https + "/v1/server/proof"]: async (r) => {
        const { challenge, url } = JSON.parse(r.body!);
        const text = ["heya-server-proof-v1", id, challenge, url].join("\n");
        const signed = await crypto.subtle.sign(
          "Ed25519" as never,
          own.pair.privateKey,
          new TextEncoder().encode(text),
        );
        return there
          ? { body: { server_id: id, version: 1, signature: base64(signed as ArrayBuffer) } }
          : { status: 403, body: { code: "not_here" } };
      },
    },
  });
  await app.waitFor("id:settings");
  await app.press("id:settings");
  await openArea(app, "Server");
  await app.waitFor("id:connection");
  expect(app.shows("id:connected-through")).toBe(false);
  there = true;
  await app.wake();
  await app.waitFor("text:Connected through " + https);
});

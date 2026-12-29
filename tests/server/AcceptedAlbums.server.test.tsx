import { expect } from "nsh/test";
import type { Schema } from "../../api/client";
import { serverAction, serverApp, serverRequest, serverTest } from "../support/server";
import { openArea } from "../support/settings";
import { choose } from "../support/menu";

const slow = { timeout: 15000 };

serverTest(
  "an album that the server accepted by itself is taken back, then all of them",
  async () => {
    await serverAction("accept_albums");
    const app = await serverApp("./App.tsx", { account: "admin" });
    const token = app.storage()["heya.token"];
    const libraries = await serverRequest<Schema["Library"][]>("GET", "/v1/admin/libraries", token);
    const music = libraries.data.find((l) => l.kind === "music")!;
    const accepted = async () =>
      (await serverRequest<Schema["ReviewPage"]>(
        "GET",
        "/v1/admin/libraries/" + music.id + "/review?accepted=automatic",
        token,
      )).data;
    const before = await accepted();
    expect(before.counts!.total).toBe(2);
    const [first] = before.rows;

    await app.press("id:settings");
    await openArea(app, "Match choices");
    await app.waitFor("id:lookup-library", slow);
    await app.press("id:lookup-library");
    await choose(app, music.name);
    await app.waitFor("text:Accepted automatically  2", slow);
    await app.press("id:accepted-" + music.id + "-fold");
    await app.waitFor("id:accepted-undo-" + first.id, slow);
    await app.press("id:accepted-undo-" + first.id);
    await app.waitFor("text:" + first.title + " waits for your choice again.", slow);
    const after = await accepted();
    expect(after.counts!.total).toBe(1);
    expect(after.rows.some((r) => r.id === first.id)).toBe(false);

    await app.press("id:accepted-undo-all-" + music.id);
    await app.waitFor("text:Undo 1 album?");
    await app.press("id:confirm-action");
    await app.waitFor("text:No album is accepted automatically now.", slow);
    expect((await accepted()).counts!.total).toBe(0);
  },
  60000,
);

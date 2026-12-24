import { expect, open, test } from "nsh/test";
import { albums } from "./library";
import { newPassword } from "./pages/admin/Accounts";

test("a new song is named in a notification only while another app is in front", async () => {
  const shown: { title: string; body?: string; silent?: boolean }[] = [];
  const app = await open("./testing/SongNoticesApp.tsx", {
    platform: "macos",
    clock: {},
    modules: {
      nsh: {
        "Notifications.show": (note: { title: string }) => {
          shown.push(note);
          return true;
        },
      },
    },
  });
  await app.press("id:one");
  await app.clock!.runFor(1500);
  expect(shown).toEqual([]);

  // Skipping on names only the song that stays.
  await app.press("id:away");
  await app.press("id:two");
  await app.clock!.runFor(300);
  await app.press("id:three");
  await app.clock!.runFor(1500);
  expect(shown.map((note) => note.title)).toEqual([albums[0].album.tracks[2].title]);
  expect(shown[0].silent).toBe(true);
});

test("a generated password is long, readable and new each time", () => {
  const password = newPassword();
  expect(/^([a-km-np-z2-9]{5}-){3}[a-km-np-z2-9]{5}$/.test(password)).toBe(true);
  expect(newPassword()).not.toBe(password);
});

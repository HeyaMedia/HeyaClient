import { test } from "nsh/test";
import { openMusic } from "../../testing/music";

const window = { file: "../../App.tsx", width: 1440, height: 900 };

test("Music keeps the order of the albums across navigation", async () => {
  const app = await openMusic(window);
  await app.press("id:tab-Music");
  await app.press("id:side-Albums");
  await app.press("id:sort");
  await app.press("id:sort-artist");
  await app.waitFor("Sort by Artist");
  await app.press("id:side-Artists");
  await app.press("id:side-Albums");
  await app.waitFor("Sort by Artist");
}, 60000);

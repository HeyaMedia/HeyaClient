// The banner on Home follows the account's choice of what it shows.
import { expect } from "nsh/test";
import { device, shown } from "../support/progress";
import { musicOutput, seededItem, serverApp, serverTest } from "../support/server";

const slow = { timeout: 15000 };

async function home(homeBanner: string) {
  const phone = await device();
  const path = "/v1/profile/preferences";
  const { revision } = await phone.call<{ revision: string }>("GET", path);
  await phone.call("PATCH", path, { revision, set: { homeBanner } });
  const app = await serverApp("./App.tsx", musicOutput());
  await app.waitFor("id:home-hero", slow);
  return app;
}

serverTest("the banner shows albums, and Play starts the one that shows", async () => {
  const app = await home("music");
  await app.waitUntil(() => app.texts().some((text) => text.startsWith("MUSIC")), slow);
  await app.press("id:next-feature");
  expect(app.texts().some((text) => text.startsWith("MUSIC"))).toBe(true);
  await app.press("id:hero-play");
  await app.waitFor("label:Pause", slow);
  await app.press("id:hero-info");
  await app.waitFor("id:album-play", slow);
}, 60000);

serverTest(
  "Settings offers a height and trailers only while a banner shows titles",
  async () => {
    // Tonight shows what the account has started.
    const phone = await device();
    await phone.progress(seededItem("blade-runner"), 90_000);
    const app = await home("tonight");
    await app.press("id:settings");
    await app.waitFor("id:area-Home", slow);
    await app.press("id:area-Home");
    await app.waitFor("id:banner-height-Tall", slow);
    expect(shown(app, "Tonight")).toBe(true);
    expect(app.accessibility("id:banner-trailer")?.checked).toBe("true");
    await app.press("id:banner-trailer");
    expect(app.accessibility("id:banner-trailer")?.checked).toBe("false");
    await app.press("id:home-banner-Music");
    expect(app.shows("id:banner-trailer")).toBe(false);
    await app.press("id:home-banner-No banner");
    expect(app.shows("id:banner-height-Tall")).toBe(false);
  },
  60000,
);

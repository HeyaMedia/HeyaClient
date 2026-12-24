import { expect, open, test } from "nsh/test";

const home = (settings: object) =>
  open("./App.tsx", {
    width: 1360,
    height: 890,
    platform: "macos",
    storage: { "heya.mode": "fixtures", "heya.settings": JSON.stringify(settings) },
  });

test("the banner shows albums, and Play starts the one that shows", async () => {
  const app = await home({ homeBanner: "music" });
  await app.waitFor("id:home-hero");
  await app.press("id:next-feature");
  expect(app.texts().some((text) => text.startsWith("MUSIC"))).toBe(true);
  await app.press("id:hero-play");
  await app.waitFor("label:Pause");
  await app.press("id:hero-info");
  await app.waitFor("id:album-play");
});

test("Settings offers a height and trailers only while a banner shows titles", async () => {
  const app = await home({ homeBanner: "tonight" });
  await app.press("id:settings");
  await app.press("id:area-Home");
  expect(app.shows("id:banner-height-Tall")).toBe(true);
  expect(app.accessibility("id:banner-trailer")?.checked).toBe("false");
  await app.press("id:home-banner-Music");
  expect(app.shows("id:banner-trailer")).toBe(false);
  await app.press("id:home-banner-No banner");
  expect(app.shows("id:banner-height-Tall")).toBe(false);
});

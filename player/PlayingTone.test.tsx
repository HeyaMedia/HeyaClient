import { expect, open, test } from "nsh/test";
import { origin, signedInStorage } from "../fixtures/server";
import { buttonTone, channels, surface } from "../theme";
import { colorRamp, ease, toneRamp } from "./coverFade";
import { mixDuration, neighbors } from "./playingArt";

const colors = ["#fd6207", "#1155fa", "#0ab869", "#696969", "#f519e6"];
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map((c) => c / 255).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test("opposite hues keep their color and the controls keep their contrast", () => {
  const arc = colorRamp("#ff6600", "#0055ff");
  expect(arc(0)).toBe("#ff6600");
  expect(arc(1)).toBe("#0055ff");
  const mid = channels(arc(0.5));
  expect(Math.max(...mid) - Math.min(...mid)).toBeGreaterThan(100);
  expect(ease(0.1)).toBeLessThan(0.05);
  expect(ease(0.9)).toBeGreaterThan(0.95);
  for (const a of colors) {
    for (const b of colors) {
      const sample = toneRamp(buttonTone([a]), buttonTone([b]), false);
      for (let i = 0; i <= 40; i++) {
        const tone = sample(i / 40);
        expect(contrast(tone.accent, tone.onPrimary)).toBeGreaterThan(4.5);
        for (const shade of tone.flow) expect(contrast(shade, tone.onPrimary)).toBeGreaterThan(3);
        expect(tone.sheen.includes(tone.flow[0])).toBe(true);
        expect(tone.shadow.includes(tone.flow[0])).toBe(true);
      }
    }
  }
});

test("light surfaces keep dark text and a legible sign on the button", () => {
  const before = surface();
  surface.set("light");
  try {
    for (const a of colors) {
      for (const b of colors) {
        const sample = toneRamp(buttonTone([a]), buttonTone([b]), true);
        for (let i = 0; i <= 20; i++) {
          const tone = sample(i / 20);
          expect(contrast(tone.accent, "#ffffff")).toBeGreaterThan(4.5);
          for (const shade of tone.flow) expect(contrast(shade, tone.onPrimary)).toBeGreaterThan(3);
        }
      }
    }
  } finally {
    surface.set(before);
  }
});

test("art follows the actual queue order and the matching DJ overlap", () => {
  const items = ["a", "b", "c", "d", "e", "f"].map((id) => ({
    id,
    title: "",
    subtitle: "",
    duration: 10,
  }));
  const order = (next?: string) => neighbors(items, 1, next, "a", false).map((item) => item.id);
  expect(order()).toEqual(["b", "c", "d", "e", "a"]);
  expect(order("e")).toEqual(["b", "e", "f", "a"]);
  items.splice(2, 0, { ...items[0], id: "radio" });
  expect(order()).toEqual(["b", "radio", "c", "d", "a"]);
  expect(mixDuration({ way: "dj", next: "f", overlapMs: 6200 }, "f")).toBe(4000);
  expect(mixDuration({ way: "dj", next: "f", overlapMs: 1875 }, "f")).toBe(1875);
  expect(mixDuration({ way: "dj", next: "b", overlapMs: 1875 }, "f")).toBe(900);
});

async function launch(reducedMotion = false, saving = false) {
  const asks: string[][] = [];
  const app = await open("../tests/support/PlayingArtApp.tsx", {
    clock: {},
    storage: signedInStorage,
    reducedMotion,
    modules: { "heya-native": { "Power.saving": saving } },
    network: {
      ["GET " + origin + "/*"]: () => ({ status: 404 }),
      ["POST " + origin + "/*"]: (r) => {
        if (!r.url.endsWith("/artwork/palettes")) return { status: 404 };
        const items: { id: string }[] = JSON.parse(r.body!).items;
        const ids = items.map(({ id }) => id.slice(-1));
        asks.push(ids);
        return { body: { palettes: ids.map((id) => ({ colors: [colors[Number(id) - 1]] })) } };
      },
    },
  });
  const read = (name: string) => app.texts().find((t) => t.startsWith(name + " "))?.split(" ")[1];
  await app.waitFor("id:next");
  await app.waitUntil(() => read("Bar") === buttonTone([colors[0]]).accent);
  app.clock!.pause();
  return { app, read, asks };
}

test("all playback scopes follow the latest skip, hold through gray, and leave AI alone", async () => {
  const { app, read, asks } = await launch();
  expect(asks).toEqual([["1", "2", "3", "4"]]);
  const ai = read("DJ");
  const start = read("Bar");
  await app.press("id:next");
  await app.clock!.runFor(450);
  const half = read("Bar");
  expect(half === start || half === buttonTone([colors[1]]).accent).toBe(false);
  expect(half).toBe(read("Queue"));
  expect(read("Pictures")).toBe("2");
  await app.press("id:next");
  await app.clock!.runFor(950);
  expect(read("Bar")).toBe(buttonTone([colors[2]]).accent);
  expect(read("Pictures")).toBe("1");
  await app.press("id:next");
  await app.clock!.runFor(950);
  expect(read("Queue")).toBe(buttonTone([colors[2]]).accent);
  expect(read("DJ")).toBe(ai);
  expect(asks).toEqual([["1", "2", "3", "4"], ["5"]]);
});

test("an unknown palette holds the visible color of an interrupted fade", async () => {
  const { app, read } = await launch();
  await app.press("id:next");
  await app.clock!.runFor(950);
  await app.press("id:next");
  await app.clock!.runFor(360);
  const visible = read("Bar");
  await app.press("id:next");
  await app.clock!.runFor(950);
  expect(read("Bar")).toBe(visible);
});

test("a DJ transition starts on promotion, and pausing releases the old image", async () => {
  const { app, read } = await launch();
  await app.press("id:mix");
  await app.clock!.runFor(1500);
  expect(read("Pictures")).toBe("2");
  await app.press("id:pause");
  await app.waitFor("text:Pictures 1");
  expect(read("Bar")).toBe(buttonTone([colors[1]]).accent);
});

test("reduced motion, power saving and background skip animation", async () => {
  for (const mode of ["reduced", "power", "background"]) {
    const { app, read } = await launch(mode === "reduced", mode === "power");
    if (mode === "background") await app.setLifecycle("background");
    await app.press("id:next");
    await app.clock!.runFor(60);
    expect(read("Bar")).toBe(buttonTone([colors[1]]).accent);
    expect(read("Pictures")).toBe("1");
  }
});

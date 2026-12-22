import { expect, open, test } from "../fixtures/launch";
import classicManifest from "../ext/heya-presets/presets";

type App = Awaited<ReturnType<typeof open>>;

const desktop = { width: 1360, height: 890, platform: "macos" as const, clock: {} };

async function openVisualizer(app: App) {
  await app.press("id:tab-Music");
  await app.press("id:side-Artists");
  await app.press("id:artist-ado");
  await app.press("id:album-ado-zanmu");
  await app.press("id:album-play");
  await app.press("id:open-now-playing");
  await app.press("id:open-visualizer");
}

async function openMilkdrop(app: App) {
  await openVisualizer(app);
  await app.press("id:visualizer-milkdrop");
  expect(app.accessibility("id:visualizer-milkdrop")?.selected).toBe(true);
  expect(app.shows("label:MilkDrop visualizer")).toBe(true);
}

test(
  "preset browser opens, searches, filters, selects, and shows the preset banner briefly",
  async () => {
    const app = await open("../App.tsx", desktop);
    await openMilkdrop(app);

    await app.press("id:preset-browser-toggle");
    expect(app.shows("id:preset-browser")).toBe(true);
    expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(true);
    expect(app.shows("id:preset-list")).toBe(true);

    await app.type("id:preset-search", "solar");
    expect(app.shows("id:preset-item-bundled-solar-flare")).toBe(true);
    expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(false);

    await app.type("id:preset-search", "nonexistent-preset-name");
    expect(app.texts()).toContain("No matching presets");
    await app.press("id:preset-clear-filters");
    expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(true);

    await app.type("id:preset-search", "solar flare");
    const drawn = await app.screenshot().then(() => true, () => false);
    if (!drawn) app.clock!.pause();
    await app.press("id:preset-item-bundled-solar-flare");
    expect(app.accessibility("id:preset-item-bundled-solar-flare")?.selected).toBe(true);
    if (drawn) {
      console.log(
        "Skipping preset banner timing because AppKit cannot hold the clock during a press.",
      );
      return;
    }
    expect(app.shows("id:preset-banner")).toBe(true);
    expect(app.texts()).toContain("Solar Flare");

    // Banner disappears after 3 seconds on the fake clock.
    await app.clock!.runFor(3100);
    expect(app.shows("id:preset-banner")).toBe(false);
  },
  60000,
);

test(
  "next, previous, and favorite work with buttons and keyboard and persist on device",
  async () => {
    const app = await open("../App.tsx", desktop);
    const drawn = await app.screenshot().then(() => true, () => false);
    await openMilkdrop(app);
    async function expectPreset(id: string, name: string) {
      // AppKit can settle the press after the banner has already expired.
      if (drawn) await app.waitUntil(() => app.storage()["heya.milkdrop.preset"] === id);
      else expect(app.texts()).toContain(name);
    }

    await app.press("id:next-preset");
    if (!drawn) expect(app.shows("id:preset-banner")).toBe(true);
    await expectPreset("bundled-amber-pulse", "Amber Pulse");

    await app.keyboard.press("right");
    await expectPreset("bundled-azure-tunnel", "Azure Tunnel");

    await app.keyboard.press("left");
    await expectPreset("bundled-amber-pulse", "Amber Pulse");

    await app.press("id:prev-preset");
    await expectPreset("bundled-heya-aurora", "Heya Aurora");

    // Favorite via button and via keyboard F.
    expect(app.accessibility("id:favorite-preset")?.selected).toBe(false);
    await app.press("id:favorite-preset");
    expect(app.accessibility("id:favorite-preset")?.selected).toBe(true);

    await app.press("id:next-preset");
    expect(app.accessibility("id:favorite-preset")?.selected).toBe(false);
    await app.keyboard.press("f");
    expect(app.accessibility("id:favorite-preset")?.selected).toBe(true);

    await app.press("id:preset-browser-toggle");
    await app.press("id:preset-filter-favorites");
    expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(true);
    expect(app.shows("id:preset-item-bundled-amber-pulse")).toBe(true);
    expect(app.shows("id:preset-item-bundled-solar-flare")).toBe(false);

    await app.waitUntil(() => !!app.storage()["heya.milkdrop.favorites"]);
    const saved = app.storage();
    expect(JSON.parse(saved["heya.milkdrop.favorites"])).toContain("bundled-heya-aurora");
    expect(JSON.parse(saved["heya.milkdrop.favorites"])).toContain("bundled-amber-pulse");

    // Favorites persist across relaunch.
    const again = await open("../App.tsx", { ...desktop, storage: saved });
    await openMilkdrop(again);
    await again.press("id:preset-browser-toggle");
    await again.press("id:preset-filter-favorites");
    expect(again.shows("id:preset-item-bundled-heya-aurora")).toBe(true);
    expect(again.shows("id:preset-item-bundled-amber-pulse")).toBe(true);
  },
  90000,
);

test("auto-cycle advances presets on the fake clock and stops when off", async () => {
  const app = await open("../App.tsx", desktop);
  if (await app.screenshot().then(() => true, () => false)) {
    console.log("Skipping deterministic preset auto-cycle because AppKit rejects clock.pause().");
    return;
  }
  await openMilkdrop(app);
  app.clock!.pause();

  // Off by default: advancing the clock keeps Heya Aurora.
  await app.clock!.runFor(20_000);
  expect(app.texts()).toContain("Heya Aurora");

  await app.press("id:preset-browser-toggle");
  await app.press("id:cycle-15");
  expect(app.accessibility("id:cycle-15")?.selected).toBe(true);

  await app.clock!.runFor(15_000);
  expect(app.shows("id:preset-banner")).toBe(true);
  expect(app.accessibility("id:preset-item-bundled-amber-pulse")?.selected).toBe(true);

  await app.clock!.runFor(3_100);
  expect(app.shows("id:preset-banner")).toBe(false);

  await app.clock!.runFor(11_900);
  expect(app.accessibility("id:preset-item-bundled-azure-tunnel")?.selected).toBe(true);

  await app.press("id:cycle-0");
  await app.clock!.runFor(30_000);
  expect(app.accessibility("id:preset-item-bundled-azure-tunnel")?.selected).toBe(true);
});

test("classic presets are searchable and browse separately from Heya presets", async () => {
  const app = await open("../App.tsx", desktop);
  await openMilkdrop(app);
  await app.press("id:preset-browser-toggle");
  await app.press("id:preset-filter-classic");
  expect(app.shows("id:preset-list")).toBe(true);
  expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(false);

  const file = classicManifest.repositories[0].assets[0].path;
  const slug = file.slice(file.lastIndexOf("/") + 1, -5).toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const first = "id:preset-item-classic-winamp-" + slug;
  expect(app.shows(first)).toBe(true);
  await app.scroll("id:preset-list", 1600);
  await app.waitUntil(() => !app.shows(first));

  await app.type("id:preset-search", "heya aurora");
  expect(app.texts()).toContain("No matching presets");
  await app.press("id:preset-filter-heya");
  expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(true);

  await app.press("id:prev-preset");
  await app.waitUntil(() => app.storage()["heya.milkdrop.preset"]?.startsWith("classic-cream-"));
  await app.press("id:next-preset");
  await app.waitUntil(() => app.storage()["heya.milkdrop.preset"] === "bundled-heya-aurora");
}, 90000);

test("escape closes the preset browser before the visualizer and now playing", async () => {
  const app = await open("../App.tsx", desktop);
  await openMilkdrop(app);

  await app.press("id:preset-browser-toggle");
  expect(app.shows("id:preset-browser")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:preset-browser")).toBe(false);
  expect(app.shows("id:close-visualizer")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:close-visualizer")).toBe(false);
  expect(app.shows("id:close-now-playing")).toBe(true);
});

test("user preset folder adds local .milk files, persists them, and clears them", async () => {
  const app = await open("../App.tsx", desktop);
  if (await app.screenshot().then(() => true, () => false)) {
    console.log("Skipping preset folder import because app.onPick() requires the headless picker.");
    return;
  }
  app.onPick((req) => {
    if (req.kind !== "folder") return null;
    return [
      {
        name: "My Swirl.milk",
        relativePath: "CustomPacks/My Swirl.milk",
        type: "text/plain",
        data: new TextEncoder().encode("[preset00]\nfDecay=0.95\n"),
      },
      {
        name: "README.txt",
        relativePath: "CustomPacks/README.txt",
        type: "text/plain",
        data: new TextEncoder().encode("not a preset"),
      },
    ];
  });

  await openMilkdrop(app);
  await app.press("id:preset-browser-toggle");
  await app.press("id:milkdrop-add-folder");

  await app.waitFor("id:preset-item-user-custompacks-my-swirl-milk");
  expect(app.shows("id:preset-item-user-custompacks-readme-txt")).toBe(false);
  expect(app.texts()).toContain("CustomPacks · 1");

  expect(app.accessibility("id:preset-filter-user")?.selected).toBe(true);
  expect(app.shows("id:preset-item-user-custompacks-my-swirl-milk")).toBe(true);
  expect(app.shows("id:preset-item-bundled-heya-aurora")).toBe(false);

  await app.waitUntil(() => !!app.storage()["heya.milkdrop.user"]);
  const stored = JSON.parse(app.storage()["heya.milkdrop.user"]);
  expect(stored.folder).toBe("CustomPacks");
  expect(stored.presets).toHaveLength(1);
  expect(stored.presets[0].name).toBe("My Swirl");

  await app.press("id:milkdrop-clear-folder");
  expect(app.shows("id:preset-item-user-custompacks-my-swirl-milk")).toBe(false);
});

test("visualizer chips switch modes and keep the waveform timeline available", async () => {
  const app = await open("../App.tsx", desktop);
  await openVisualizer(app);

  for (
    const [mode, label] of [
      ["bars", "Spectrum visualizer"],
      ["scope", "Oscilloscope visualizer"],
      ["vu", "Stereo VU visualizer"],
      ["starfield", "Starfield visualizer"],
      ["mirror", "Spectrum visualizer"],
      ["milkdrop", "MilkDrop visualizer"],
    ]
  ) {
    await app.press("id:visualizer-" + mode);
    expect(app.accessibility("id:visualizer-" + mode)?.selected).toBe(true);
    expect(app.shows("label:" + label)).toBe(true);
    expect(app.shows("id:waveform-timeline")).toBe(true);
    expect(app.shows("id:starfield-reactivity")).toBe(mode === "starfield");
    expect(app.shows("id:starfield-speed")).toBe(mode === "starfield");
  }
  await app.press("id:close-visualizer");
  expect(app.shows("id:close-visualizer")).toBe(false);
}, 60000);

test("the keyboard mode shortcut saves the selection across launches", async () => {
  const app = await open("../App.tsx", desktop);
  await openVisualizer(app);
  await app.press("id:visualizer-vu");
  await app.keyboard.press("v");
  expect(app.accessibility("id:visualizer-starfield")?.selected).toBe(true);
  await app.waitUntil(() => app.storage()["heya.visualizer.mode"] === "starfield");

  const again = await open("../App.tsx", { ...desktop, storage: app.storage() });
  await openVisualizer(again);
  await again.waitFor("label:Starfield visualizer");
  expect(again.accessibility("id:visualizer-starfield")?.selected).toBe(true);
}, 60000);

test("shuffle deals random presets, previous retraces them, and it persists", async () => {
  const app = await open("../App.tsx", desktop);
  await openMilkdrop(app);
  const current = () => app.storage()["heya.milkdrop.preset"];

  // Turning shuffle on deals a preset straight away.
  await app.press("id:shuffle-presets");
  expect(app.accessibility("id:shuffle-presets")?.selected).toBe(true);
  await app.waitUntil(() => app.storage()["heya.milkdrop.shuffle"] === "1" && !!current());
  const first = current();

  await app.press("id:next-preset");
  await app.waitUntil(() => current() !== first);
  const second = current();
  // R deals one more.
  await app.keyboard.press("r");
  await app.waitUntil(() => current() !== second);

  await app.press("id:prev-preset");
  await app.waitUntil(() => current() === second);
  await app.press("id:prev-preset");
  await app.waitUntil(() => current() === first);

  const again = await open("../App.tsx", { ...desktop, storage: app.storage() });
  await openMilkdrop(again);
  await again.waitUntil(() => again.accessibility("id:shuffle-presets")?.selected === true);
}, 60000);

test("the cycle button steps auto-cycle through 15, 30 and 60 seconds and off", async () => {
  const app = await open("../App.tsx", desktop);
  await openMilkdrop(app);
  expect(app.accessibility("id:cycle-step")?.selected).toBe(false);
  for (const seconds of [15, 30, 60, 0]) {
    await app.press("id:cycle-step");
    await app.waitUntil(() => app.storage()["heya.milkdrop.cycle"] === String(seconds));
    expect(app.accessibility("id:cycle-step")?.selected).toBe(seconds > 0);
  }
  // The browser's chips show the same choice.
  await app.press("id:cycle-step");
  await app.press("id:preset-browser-toggle");
  expect(app.accessibility("id:cycle-15")?.selected).toBe(true);
}, 60000);

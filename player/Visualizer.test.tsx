import { expect, test } from "nsh/test";
import { type App, openMusic, playAlbum } from "../tests/support/music";
import classicManifest from "../ext/heya-presets/presets";

const desktop = { file: "../App.tsx", clock: {} };

async function openVisualizer(app: App) {
  await playAlbum(app);
  await app.press("id:open-now-playing");
  await app.press("id:open-visualizer");
}

async function openMilkdrop(app: App) {
  await openVisualizer(app);
  await app.press("id:visualizer-modes");
  await app.press("id:visualizer-milkdrop");
  expect(app.accessibility("id:visualizer-milkdrop")?.selected).toBe(true);
  expect(app.shows("label:MilkDrop visualizer")).toBe(true);
}

test(
  "preset browser opens, searches, filters, selects, and shows the preset banner briefly",
  async () => {
    const app = await openMusic(desktop);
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
    const app = await openMusic(desktop);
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

    await app.keyboard.press("shift+right");
    await expectPreset("bundled-azure-tunnel", "Azure Tunnel");

    await app.keyboard.press("shift+left");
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
    const again = await openMusic({ ...desktop, storage: saved });
    await openMilkdrop(again);
    await again.press("id:preset-browser-toggle");
    await again.press("id:preset-filter-favorites");
    expect(again.shows("id:preset-item-bundled-heya-aurora")).toBe(true);
    expect(again.shows("id:preset-item-bundled-amber-pulse")).toBe(true);
  },
  90000,
);

test("auto-cycle advances presets on the fake clock and stops when off", async () => {
  const app = await openMusic(desktop);
  if (await app.screenshot().then(() => true, () => false)) {
    console.log("Skipping deterministic preset auto-cycle because AppKit rejects clock.pause().");
    return;
  }
  await openMilkdrop(app);
  app.clock!.pause();

  // Off by default: advancing the clock keeps Heya Aurora.
  await app.clock!.runFor(20_000);
  // The row of visualizers went with the other controls.
  await app.keyboard.press("v");
  await app.press("id:preset-browser-toggle");
  expect(app.accessibility("id:preset-item-bundled-heya-aurora")?.selected).toBe(true);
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
  const app = await openMusic(desktop);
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
  const app = await openMusic(desktop);
  await openMilkdrop(app);

  await app.press("id:preset-browser-toggle");
  expect(app.shows("id:preset-browser")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:preset-browser")).toBe(false);
  expect(app.shows("id:visualizer-strip")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:visualizer-strip")).toBe(false);
  expect(app.shows("id:close-visualizer")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.shows("id:close-visualizer")).toBe(false);
  expect(app.shows("id:close-now-playing")).toBe(true);
});

test("user preset folder adds local .milk files, persists them, and clears them", async () => {
  const app = await openMusic(desktop);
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
  const app = await openMusic(desktop);
  await openVisualizer(app);
  expect(app.shows("id:visualizer-bars")).toBe(false);
  await app.press("id:visualizer-modes");

  for (
    const [mode, label] of [
      ["matsuri", "Matsuri visualizer"],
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

test("the arrow keys change the visualizer, say its name and save it", async () => {
  const app = await openMusic(desktop);
  await openVisualizer(app);
  await app.keyboard.press("v");
  await app.press("id:visualizer-vu");
  // A press lets the clock run on, and the name shows only for a moment.
  const held = await app.screenshot().then(() => false, () => true);
  if (held) app.clock!.pause();
  await app.keyboard.press("right");
  if (held) {
    expect(app.shows("id:preset-banner")).toBe(true);
    await app.clock!.runFor(1300);
    expect(app.shows("id:preset-banner")).toBe(false);
    app.clock!.resume();
  }
  expect(app.accessibility("id:visualizer-starfield")?.selected).toBe(true);
  await app.keyboard.press("v");
  await app.waitUntil(() => !app.shows("id:visualizer-strip"));
  await app.waitUntil(() => app.storage()["heya.visualizer.mode"] === "starfield");

  const again = await openMusic({ ...desktop, storage: app.storage() });
  await openVisualizer(again);
  await again.waitFor("label:Starfield visualizer");
  await again.keyboard.press("v");
  expect(again.accessibility("id:visualizer-starfield")?.selected).toBe(true);
}, 60000);

test(
  "a favorite visualizer comes first in the strip, and the choice to change by itself is kept",
  async () => {
    const app = await openMusic(desktop);
    await openVisualizer(app);
    await app.keyboard.press("v");
    await app.press("id:visualizer-mirror");
    await app.press("id:like-visualizer-mirror");
    await app.press("id:visualizer-changes");
    expect(app.accessibility("id:visualizer-changes")?.selected).toBe(true);
    // Now it stands before the first of the others.
    await app.keyboard.press("right");
    expect(app.accessibility("id:visualizer-matsuri")?.selected).toBe(true);
    await app.waitUntil(() => app.storage()["heya.visualizer.changes"] === "1");
    expect(app.storage()["heya.visualizer.favorites"]).toBe('["mirror"]');
  },
  60000,
);

for (
  const [name, liked, expected] of [
    ["with two favorites", ["mirror", "vu"], "vu"],
    ["with one favorite only", ["mirror"], ""],
  ] as const
) {
  test("another visualizer comes after three songs of a DJ mix, " + name, async () => {
    const app = await openMusic({
      ...desktop,
      storage: {
        "heya.device": JSON.stringify({ djMixing: true }),
        "heya.visualizer.mode": "mirror",
        "heya.visualizer.favorites": JSON.stringify(liked),
        "heya.visualizer.changes": "1",
      },
    });
    await openVisualizer(app);
    await app.keyboard.press("v");
    await app.waitFor("id:visualizer-mirror");
    const chosen = (id: string) => app.accessibility("id:visualizer-" + id)?.selected === true;
    for (const song of ["Harbor Bells", "Paper Boats", "Slow Tide"]) {
      expect(chosen("mirror")).toBe(true);
      await app.keyboard.press("mod+right");
      await app.waitUntil(() => app.texts().includes(song));
    }
    await app.waitUntil(() => !chosen("mirror"));
    if (expected) expect(chosen(expected)).toBe(true);
    // The next one stays for three songs again.
    const now = app.storage()["heya.visualizer.mode"];
    await app.keyboard.press("mod+right");
    await app.waitUntil(() => app.texts().includes("Copper Rain"));
    expect(app.storage()["heya.visualizer.mode"]).toBe(now);
  }, 60000);
}

test("shuffle deals random presets, previous retraces them, and it persists", async () => {
  const app = await openMusic(desktop);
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

  const again = await openMusic({ ...desktop, storage: app.storage() });
  await openMilkdrop(again);
  await again.waitUntil(() => again.accessibility("id:shuffle-presets")?.selected === true);
}, 60000);

test("the cycle button steps auto-cycle through 15, 30 and 60 seconds and off", async () => {
  const app = await openMusic(desktop);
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

test(
  "the controls go after a moment and come back on a move, and a new song shows itself",
  async () => {
    const app = await openMusic(desktop);
    if (await app.screenshot().then(() => true, () => false)) {
      console.log("Skipping the idle controls because AppKit rejects clock.pause().");
      return;
    }
    await openVisualizer(app);
    app.clock!.pause();
    const shown = (id: string) => (app.viewStyle("id:" + id)?.opacity ?? 1) > 0.5;
    await app.hover("id:visualizer");
    expect(shown("visualizer-song")).toBe(true);
    await app.clock!.runFor(2600);
    expect(shown("visualizer-song")).toBe(false);
    // The next song says what it is without the other controls.
    await app.keyboard.press("mod+right");
    await app.clock!.runFor(300);
    expect(shown("visualizer-song")).toBe(true);
    await app.clock!.runFor(6000);
    expect(shown("visualizer-song")).toBe(false);
    await app.hover("id:visualizer-song");
    expect(shown("visualizer-song")).toBe(true);
    // Q opens the queue here, and Escape closes it before the visualizer.
    await app.keyboard.press("q");
    expect(app.shows("id:visualizer-queue-panel")).toBe(true);
    await app.keyboard.press("escape");
    expect(app.shows("id:visualizer-queue-panel")).toBe(false);
    expect(app.shows("id:close-visualizer")).toBe(true);
  },
  60000,
);

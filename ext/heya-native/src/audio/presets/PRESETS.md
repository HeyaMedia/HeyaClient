# Bundled MilkDrop presets

This reference covers the Heya presets and the classic MilkDrop collection embedded in the native client.

## Contract

Heya and Idle use the licenses below. Classic presets and textures remain the work of their authors. The preset names preserve the author credits supplied by upstream. Many classic presets have no stated license.

The 28 `.milk` files in this folder are original presets authored for Heya and dedicated under `CC0-1.0`. The `Idle` preset comes from the `lactea` crate (`lactea::IDLE_PRESET`) under `MIT OR Apache-2.0`.

User-added preset folders selected inside the visualizer stay on the user's device. Heya never bundles user-added presets.

| Display name | File or origin | Author | Source | License |
| --- | --- | --- | --- | --- |
| Heya Aurora | `heya-aurora.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Amber Pulse | `heya-amber-pulse.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Azure Tunnel | `heya-azure-tunnel.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Chromatic Prism | `heya-chromatic-prism.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Crimson Tide | `heya-crimson-tide.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Crystal Lattice | `heya-crystal-lattice.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Cyber Grid | `heya-cyber-grid.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Deep Nebula | `heya-deep-nebula.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Echo Chamber | `heya-echo-chamber.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Electric Bloom | `heya-electric-bloom.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Emerald Vortex | `heya-emerald-vortex.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Event Horizon | `heya-event-horizon.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Fractal Fern | `heya-fractal-fern.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Golden Spiral | `heya-golden-spiral.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Hologram Rings | `heya-hologram-rings.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Indigo Rain | `heya-indigo-rain.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Jade Ripple | `heya-jade-ripple.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Kaleidoscope Bloom | `heya-kaleidoscope-bloom.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Lunar Orbit | `heya-lunar-orbit.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Midnight Silk | `heya-midnight-silk.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Neon Ribbon | `heya-neon-ribbon.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Obsidian Shard | `heya-obsidian-shard.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Plasma Horizon | `heya-plasma-horizon.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Prism Vortex | `heya-prism-vortex.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Rose Nebula | `heya-rose-nebula.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Solar Flare | `heya-solar-flare.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Starfield Drift | `heya-starfield-drift.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Velvet Wave | `heya-velvet-wave.milk` | Heya contributors | Original preset written for Heya | CC0-1.0 |
| Idle | `lactea::IDLE_PRESET` | Gianluca Boiano (M0Rf30) | `lactea` 0.2.3 (`src/idle.rs`) | MIT OR Apache-2.0 |

## Defaults

The client loads `Heya Aurora` first. It cycles through Heya, `Idle`, the classics, and local preset files. `HEYA_MILKDROP_PRESETS` overrides the default folder `fixtures/media/milkdrop`.

## Classic collection

From `frontend`, run `make presets` to download the pinned archives and verify each selected file. The default cache is the workspace's `target/heya-presets`, outside the frontend checkout. Set `HEYA_PRESETS_CACHE` to an absolute path to use another cache.

The native development and package targets fetch the assets before building. Valid cached assets are reused offline. Cargo reads the local cache and embeds the verified presets, textures, and terms in a compressed archive. Without a verified cache, Cargo warns and includes the stock presets.

`make presets-update` checks the current upstream revisions and runs the headless audit. It replaces the manifest only after the new cache is ready. `ARGS='--preferred /path/to/names.json'` adds a list of preferred names.

The audit uses lactea 0.2.3 in projectM mode. It checks loads, shader results, audio response, motion, and exposure. Passing Winamp originals take priority. The Cream selection favors recognizable names and a range of styles. The manifest excludes duplicate names and closely matching source variants.

| Upstream | Pinned commit | Preserved terms |
| --- | --- | --- |
| [Winamp originals](https://github.com/projectM-visualizer/presets-milkdrop-original) | `e03b83e3338d8f1ed6cbcf908c719f249ef24288` | `README.md` |
| [Cream of the Crop](https://github.com/projectM-visualizer/presets-cream-of-the-crop) | `0180df21f5e0bd39b9060cc5de420ed2f1f9e509` | `LICENSE.md` |
| [MilkDrop Texture Pack](https://github.com/projectM-visualizer/presets-milkdrop-texture-pack) | `6368812f27bc747b517218fbf89d21d59afce4d9` | `README.md` |

Jason Fletcher curated Cream of the Crop. Heya uses names from Hibiki's Butterchurn catalog as curation input. The [manifest](../../../../heya-presets/presets.ts) records the current commits, asset paths, and checksums. `heya_presets::licenses()` exposes the upstream terms verbatim.

## Failure modes

If a preset fails to parse or compile, `MilkdropView` logs the error and keeps the active preset. The texture provider resolves the embedded textures for the classics.

## Render captures

On macOS, run this command from the Heya workspace root to capture the stock presets without opening the client.

```sh
HEYA_MILKDROP_CAPTURE="$(mktemp -d)" cargo test \
  --manifest-path frontend/ext/heya-native/Cargo.toml \
  capture_bundled_presets -- --ignored --nocapture
```

Use a new output directory for each run. Each preset directory contains a PNG at 1, 3, and 6 seconds. `load-reports.txt` records the GPU adapter and lactea's shader and texture results. Set `HEYA_MILKDROP_SILENT=1` for a silence comparison at the same timestamps. To capture classics, set `HEYA_MILKDROP_CAPTURE_CLASSICS` to comma-separated indices in the classic catalog.

The native client uses lactea's projectM compatibility mode. Custom warp shaders control feedback decay. Custom composite shaders control final color and exposure. Use consecutive line numbers for shader code and keep audio-driven values bounded.

## Source

- Original Heya presets: `frontend/ext/heya-native/src/audio/presets/*.milk` (`CC0-1.0`: <https://creativecommons.org/publicdomain/zero/1.0/>)
- `Idle` preset: <https://github.com/M0Rf30/lactea> (`MIT OR Apache-2.0`)

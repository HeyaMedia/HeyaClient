# Bundled MilkDrop presets

This reference lists every MilkDrop preset bundled with the Heya native client, along with its author, source, and license.

## Contract

Every bundled preset allows redistribution under a verified permissive license. Classic community preset packs from Winamp and projectM forums lack explicit per-file license grants, so Heya does not bundle them.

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

The client loads `Heya Aurora` first. It cycles through the bundled list, `Idle`, and any `.milk` files in `HEYA_MILKDROP_PRESETS` or `fixtures/media/milkdrop`.

## Failure modes

If a preset fails to parse or compile, `MilkdropView` logs the error and keeps the active preset. None of the bundled presets reference external textures.

## Source

- Original Heya presets: `frontend/ext/heya-native/src/audio/presets/*.milk` (`CC0-1.0`: <https://creativecommons.org/publicdomain/zero/1.0/>)
- `Idle` preset: <https://github.com/M0Rf30/lactea> (`MIT OR Apache-2.0`)

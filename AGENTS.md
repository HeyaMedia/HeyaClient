# Heya client

Use these rules to build the media client in Native Shell (NSH) and TSX.

## Before editing

1. Read the [interface design rules](docs/design.md) and [writing guide](docs/STYLE.md).
2. Identify the user action, the state it changes, and how the user returns.
3. Check existing components, tokens, fixtures, and tests for a pattern you can reuse.
4. Work in the current checkout. Get explicit approval before creating or switching Git worktrees.

Use the [NSH coding guide](https://nsh.dev/docs/coding-guides/) and [performance guide](https://nsh.dev/docs/performance/).
Check features against NSH 0.10.1 and the declarations in `.nsh/types`.
Save a new file before you import it. NSH 0.10.1 remembers a missing import: a running `nsh dev` then fails every build until a restart.
Run `scripts/wake` after a set of saves. After a rebuild, NSH 0.10.1 listens only to the files that changed in it and misses saves in other files. The script touches every source file, which starts one rebuild with all changes.
Use `make frontend` to run the project toolchain. Leave the system installation unchanged.
Use the old Nuxt client as a reference for behavior. Keep the new client independent of its runtime.
For a requested cleanup, follow `REFACTOR-CLEANUP.md` when available.

## Components and state

- Keep `App.tsx` responsible for startup, navigation, and the window. Put screen composition in `pages/`.
- Use shared controls in `components/` for actions, icons, artwork, cards, progress, rails, and dialogs.
- Extend the existing component for a new state. Extract a shared component when a second screen needs the pattern.
- Build general controls on NSH primitives and `nsh/base`. Keep page imports, navigation decisions, and provider logic out of reusable controls.
- Define colors, type, radii, spacing, and interaction states in the shared theme. Use semantic names. Keep raw colors out of screens.
- Map server responses to shared models in `api/catalog.ts`. Hide sections that have no data.
- Keep test data in `fixtures/` and `testing/`, away from the app. Use stable IDs for selection, progress, saved titles, and relationships. Never use titles as keys.
- Keep server credentials and signed URLs out of fixtures and logs. Keep the metadata service independent of the client build.
- Read signals in the bindings that need them. Derive shared results with `computed`. Release timers and subscriptions with `cleanup`.
- Use keyed `Each` for short changing collections. Use `List` with estimated sizes for large collections. Recycled cells cannot own item state.
- Reserve image dimensions. Request artwork near the display size. Keep heavy parsing, image processing, and per-frame work out of TSX.

## Interaction and writing

- Put one clear primary action beside its content. Show the episode and saved position before resuming.
- Preserve the query, filters, scroll position, and focus across detail and player transitions.
- Keep controls accessible with a keyboard and pointer. Give icon buttons accessible names and visible focus. Respect reduced motion.
- Show loading, empty, retry, and unavailable states where they occur. Hide actions that have no implementation.
- Use concise American English for interface text, documentation, and help. Name the action and its result. Follow the writing guide above.
- Wrap each visible or spoken text in `t()` from `i18n`. Write whole sentences with places for values, and use `plural()` for numbers. Never join pieces with `+`. Read [translations](docs/translations.md), and run `scripts/texts check`.
- Update the README guide index when you add or remove a guide.

## Playback

Keep controls and session state separate from the renderer. Use the same transport actions across supported platforms.
See [Playback boundary](README.md#playback-boundary) for the current renderer and transport responsibilities.
Keep libmpv, native handles, and frame ownership in the native extension.
Signal new frames with the GPU wake handle. Keep textures alive until the GPU completes each submission.
Avoid continuous rendering while paused or hidden. Release resources when the player closes.
Keep the browser player independent of platform libraries. Test the actual container and codec before claiming support.

## Capabilities

`nsh.json` lists the app's [capabilities](https://nsh.dev/docs/sandbox-and-capabilities.md). NSH denies each capability-gated API that the list does not grant.

- The list grants `network` to any host, because the user enters the server address.
- It grants `fs` only for `${cacheDir}/artwork`, the artwork disk cache in `api/artworkCache.ts`.
- It also grants `application` (menus), `windows`, `openUrl`, `clipboard`, `picker` and `audio` (`AudioPlayer`).
- Before you use another capability-gated API, add its grant to `nsh.json`. Examples are web views, notifications, share, the status bar, `os.homedir`, `process.run` and other file paths.
- Headless tests apply the list too. Look for `is not granted` and `ERR_ACCESS_DENIED` in test and `make frontend` output.

## Verification

1. Run `make check` and `make test` from the client directory.
2. Test the affected flow from entry to return. Follow the [verification checklist](docs/design.md#verification).
3. Check narrow and wide layouts, keyboard focus, long names, and missing art.
4. For playback changes, check pause, seek, resume, end, close, and reopen on the affected host.
5. Report the commands, platforms, input methods, and untested cases. Separate fixture behavior from live playback.

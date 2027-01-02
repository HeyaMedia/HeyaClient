# Heya client: rules for contributors

These rules apply to people and AI agents who change the client.
If several people share one checkout and your change would break their build, work in a worktree: `scripts/worktree new NAME`.
The client is written in TSX for Native Shell (NSH) 0.10.1, with a Rust extension in `ext/heya-native`.

## Before you edit

1. Read [Develop the client](docs/develop.md) to build and run it.
2. Read the [interface design rules](docs/design.md) before you change a screen.
3. Look for a component, theme value, fixture or test that already does what you need.
4. Check features of NSH in its [coding guide](https://nsh.dev/docs/coding-guides/) and in `.nsh/types`, which the first run writes.

Save a new file before you import it, and run `scripts/wake` after a set of saves. [Two limits of NSH](docs/develop.md#two-limits-of-nsh-0101) explains why.

## Structure

- Keep `App.tsx` to the start, navigation and the window. Put screens in `pages/` and shared controls in `components/`.
- Extend a component for a new state. Extract one when a second screen needs it.
- Keep page imports, navigation and requests out of general controls.
- Take colors, type, radii and spacing from `theme.ts`. Do not write raw colors in screens.
- Convert answers of the server in `api/`. The server owns rules such as order, access and matching.
- Do not edit `api/openapi.d.ts`. [Generate it](docs/develop.md#api-types).
- Put a test in `tests/`, or beside the code when it checks one module. Tests that need a server go in `tests/server/`.
- Keep test data in `fixtures/` and helpers in `tests/support/`.
- Use IDs for selection, progress and lists. Never use titles as keys.
- A library ID names a set of local files. A metadata ID names a work. Do not mix them.

## Performance

- Read a signal in the binding that needs it. Share results with `computed`, and release timers with `cleanup`.
- Use keyed `Each` for short lists and `List` for long ones. A recycled cell cannot own the state of an item.
- Reserve the size of a picture, and ask for it near the size that shows.
- Keep parsing, image work and work for each frame out of TSX.
- Do not poll. The server announces changes. Read again when it does, or when a page opens.

## Interface and texts

- Give each screen one clear main action. Hide actions and sections that have no content.
- Keep the search, filters, place and focus when someone returns.
- Make every action work with a keyboard. Give icon buttons a name.
- Show loading, empty, failed and unavailable states where they occur.
- Wrap each text in `t()`, and numbers in `plural()`. Never join pieces of a sentence. Read [Translations](docs/translations.md).
- Write short American English for texts, guides and help. Follow the [documentation style](docs/STYLE.md).

## Playback

- Keep controls and session state apart from the renderer. See [Playback boundary](docs/playback.md#playback-boundary).
- Keep libmpv, native handles and frames inside the native extension.
- Keep a texture until the GPU has finished with it. Do not draw while paused or hidden.
- Keep the browser player free of native code.

## Capabilities and secrets

- NSH refuses each API that `nsh.json` does not grant. Add the [capability](https://nsh.dev/docs/sandbox-and-capabilities.md) before you use a new one, and grant as little as possible.
- Look for `is not granted` and `ERR_ACCESS_DENIED` in the output of tests.
- Never write tokens, signed addresses or passwords to logs, fixtures or commits.
- Never add real media or titles from a private library.

## Before you commit

1. Run `scripts/test-changed` to check formatting, types, and tests for your changes. Add `--list` to see the plan. Add `--all` to run every local test file. GitHub runs server tests with a disposable server.
2. Go through the [verification steps](docs/design.md#verification) for a change of a screen.
3. For a change of playback, check pause, seek, resume, the end, closing and opening again on a real system.
4. Add an entry under **Unreleased** in `CHANGELOG.md` for what a user notices.
5. Update the [documentation index](docs/README.md) when you add or remove a guide.
6. Name the commands and systems that you checked, and what you did not check.

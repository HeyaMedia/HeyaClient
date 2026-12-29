# Develop the client

Build, run, test and package the Heya client from a checkout of this repository.

[Build and run](#build-and-run) · [Code map](#code-map) · [Test](#test) · [Git hooks](#git-hooks) · [API types](#api-types) · [Fixtures](#fixtures) · [Package](#package) · [Release](#release)

## Prerequisites

- Make and Python 3
- [Rust](https://rustup.rs/) and CMake
- macOS: the Xcode command line tools, and `brew install mpv` to play video
- Linux: the packages that the **Install build tools** step of the [release workflow](../.github/workflows/release.yml) names for Ubuntu 24.04
- Windows: Git Bash and LLVM. `LIBCLANG_PATH` must name the `bin` folder of LLVM.
- [Deno 2](https://deno.com/) to format TypeScript, check texts and generate API types
- A [Heya server](https://github.com/HeyaMedia/HeyaServer) to connect to

## Build and run

1. Clone the repository and open its folder.
2. Run `make frontend`.
3. Sign in to your server in the window that opens.

`scripts/nsh` downloads Native Shell (NSH) 0.10.1 into your cache folder and checks its SHA-256 value. It does not change an NSH that you installed.
The first run compiles the native host and takes several minutes. Later runs reuse the build.

Save a TSX file to reload the running app. Press Control+C in the terminal to stop it.

`make frontend` also downloads the classic MilkDrop presets. They go to `../target/heya-presets`, outside the checkout.
Set `HEYA_PRESETS_CACHE` to an absolute path to change that. Without them the visualizer has only its own presets.

### Two limits of NSH 0.10.1

- Save a new file before you import it. A running `nsh dev` remembers a missing import and fails until you start it again.
- Run `scripts/wake` after you save several files. After a rebuild, NSH misses changes in files outside that rebuild.

### Browser client

1. Install LLVM and the Rust target `wasm32-unknown-unknown`.
2. Run `make web`.

On Apple silicon, the script looks for rustup in `~/.cargo/bin` and for LLVM in `/opt/homebrew/opt/llvm`.

### Phone layout

1. Run `HEYA_SERVER=http://ADDRESS:3070 scripts/phone`.
2. Open port 3091 of your computer on a phone in the same network.

The script builds again after a change and keeps the last good build while a new one fails.
Port 3092 answers only on your own computer. It refuses every request that changes something on the server.

`scripts/web-package FOLDER` packages the browser client with its icon and the settings for a home screen. The script above and the release use it.

`handheld()` in `theme.ts` decides between the two layouts. The parts for phones stand in `shell/Phone.tsx`, `player/Phone.tsx`, `player/PhoneVideo.tsx` and the `Phone…` files of `components/`.

## Code map

| Path | Content |
| --- | --- |
| `App.tsx` | Start, navigation and the window |
| `pages/` | One screen in each file. `pages/admin/` and `pages/settings/` hold the settings. |
| `components/` | Shared controls, cards, menus and rows |
| `shell/` | Top bar, menus, command palette and updates |
| `player/` | Video and music players |
| `party/` | Watching and listening together |
| `api/` | Requests to the server, one module for each subject. `openapi.d.ts` is generated. |
| `i18n/` | [Translations](translations.md) |
| `ext/heya-native/` | The Rust extension for video, music and books. See [Playback](playback.md). |
| `ext/heya-presets/` | MilkDrop presets |
| `tests/`, `fixtures/` | Tests with their helpers in `tests/support/`, and data for tests |
| `scripts/`, `packaging/` | Tools, packages and license texts |

## Test

| Command | What it does |
| --- | --- |
| `make check` | Checks the types |
| `make test` | Runs the tests without a window |
| `make test ARGS="tests/Menu.test.tsx"` | Runs one file |
| `make test ARGS="--target macos --headless"` | Runs the tests in the macOS host |
| `make test ARGS="--target web"` | Runs the tests in a browser |
| `scripts/texts check` | Finds texts without a translation call, and wrong translations |

[Nightly server tests](../.github/workflows/server-tests.yml) runs on Linux at 01:23 UTC and on request from **Actions** on `main`. It uses the newest released Heya Server image, generated media and a fresh database for each file or isolated case. Pushes and releases run separately.

If a server test fails, download `server-failures` for that run attempt from **Actions** within two days. Each failed file or isolated case has a filtered server log. In `failures.json`, look for the test name, the visible layout of each open app and the last 100 requests with their status and timing. A crash before the app opens may leave only the log. Set `HEYA_TEST_FAILURES` to an empty folder outside the checkout to collect the same reports locally.

To repeat a case locally, install Docker, FFmpeg and OpenSSL. Set `HEYA_TEST_SERVER_SOURCE` to the matching server checkout with its [synthetic media](https://github.com/HeyaMedia/HeyaServer/tree/main/testdata/media) generated. In the client folder, run `python3 tests/server/harness/runner.py --binary /path/to/heya --case password Admin.server.test.tsx`. Replace `--case password Admin.server.test.tsx` with `--all` for the whole suite. The workspace command `python3 tests/frontend_server.py` uses the same runner.

Tests draw no video and play no sound. Set `HEYA_NATIVE_VIDEO_TESTS=1` or `HEYA_NATIVE_AUDIO_TESTS=1` to allow it in a test with a native `--target`.

## Git hooks

The hooks stop private files, credentials and unformatted code before they reach GitHub.

### Prerequisites

- [Gitleaks 8](https://github.com/gitleaks/gitleaks), `rustfmt` and Deno on the `PATH`
- `timeout` or `gtimeout` from GNU coreutils

### Procedure

1. Run `make hooks`.
2. If it reports hooks of your own, call `.githooks/pre-commit` and `.githooks/pre-push` from them.

| Hook | What it checks |
| --- | --- |
| `pre-commit` | Staged files: whitespace, private files, links out of the repository, credentials, `rustfmt`, and `deno fmt` at 100 columns. It stops after 13 seconds. |
| `pre-push` | Credentials and private files in the outgoing commits |

The hooks change neither your files nor what you staged. Run `make fmt` to format the code, then stage the result.

### Verification

Run `git config --get core.hooksPath`. It prints `.githooks`.
With Git 2.36 or later, run `git hook run pre-commit` to check the staged files.

### Recovery

Run `git config --local --unset core.hooksPath` to turn the hooks off.

## API types

The server defines the API. `api/openapi.d.ts` holds the TypeScript types that Deno generates from it.
`make api` writes the file. `make api-check` compares it with the server. Neither connects to a server or a database.

Both commands need the code of [Heya Server](https://github.com/HeyaMedia/HeyaServer) in the folder `../backend`, or a built server program:

```sh
make api HEYA=/path/to/heya
```

Use `request` from [`api/client.ts`](../api/client.ts) with the method and the route as the server names it.
Pass path parameters, query fields and the body in the options. The route decides the type of the result.
Convert an answer for the screens in the API module that owns the data.

## Fixtures

| Path | In Git | Content |
| --- | --- | --- |
| `fixtures/media/` | No | Video and music for the tests of the extension. `scripts/sample-video.sh` makes the video. `scripts/sample-audio.sh` downloads free recordings. |
| `fixtures/reading/files/` | Yes | Books in the public domain. [SOURCES.md](../fixtures/reading/SOURCES.md) names their origin. |
| `assets/` | Yes | Icons |

`scripts/sample-video.sh` needs FFmpeg with libx265. On Windows, run it in Git Bash or WSL.
Never add other media, titles from your own library, credentials or signed addresses.

## Package

Each script in `scripts/release/` packages one system and takes the output folder as its argument.
Run `make presets` first in a new checkout.

| Script | Runs on | Writes | libmpv |
| --- | --- | --- | --- |
| `linux` | Ubuntu 24.04, x86_64 or arm64 | tar.gz, deb, rpm, AppImage, Flatpak | A dependency of deb and rpm. Copied from Ubuntu into the AppImage. Built from pinned source for Flatpak. |
| `macos` | macOS | Zipped app for the processor of that Mac | Copied from Homebrew into `Contents/Frameworks` |
| `windows` | Windows x86_64, Git Bash, Inno Setup 6 | Installer, zip | A pinned build beside `Heya.exe` |
| `web` | Linux or macOS with LLVM and the `wasm32-unknown-unknown` target | `heya-web-<version>.tar.gz` | Not used |

The `linux` script also needs the tools that `scripts/release/appimage-tools <folder>` downloads. Name the folder in `APPIMAGE_TOOLS`.

On a Mac, `make package` packages the last commit without your open changes. The result goes to `dist/<commit>/`.

### Windows installer

`nsh package` writes an Inno Setup script. `scripts/release/installer.py` adds to it, and `check-installer.py` installs, starts, renews and removes Heya on the machine at GitHub.
An update of the app replaces its whole folder. The program that removes Heya therefore lies beside that folder, and the app writes its version to **Installed apps** when it starts.

### Signatures

macOS packages have an ad hoc signature. Windows packages have none.
To sign with a certificate, set `NSH_SIGN_IDENTITY` for `scripts/release/macos` and add notarization to the workflow. Windows needs a new step after `nsh package`.

## Release

Maintainers publish a version with a tag. The desktop packages go to the GitHub release. The release of the server builds the browser client.

1. Set `version` in `nsh.json`.
2. Move the entries under **Unreleased** in `CHANGELOG.md` to a heading with the version.
3. Commit and push to `main`.
4. Push a tag with the same version, such as `0.1.0`.

The workflow stops when the tag, `nsh.json`, `main` and the changelog do not agree.
To build packages without a release, start **Release packages** by hand. Choose one system to try a change of its packaging. GitHub keeps them for seven days.

Pushes to `main` run the tests. Pull requests run no workflow, so run the checks yourself and name them in the pull request.

### Updates of installed apps

The app reads `latest.json` from the newest release. The workflow writes it with `scripts/release/feed` and signs it.
`updater.publicKey` in `nsh.json` is the public half of the key. The repository secret `HEYA_UPDATE_KEY` is the other half.
Without the secret, or with another key, the workflow makes no release.

| Package | What the app does |
| --- | --- |
| macOS zip, Windows installer and zip, Linux tar.gz | Loads the new version and opens it at the next start |
| AppImage, deb, rpm, Flatpak | Names the new version and opens its download page |

To change the key:

1. Release one version with the new public half in `nsh.json`, signed with the old key. NSH compares the key with `nsh.json`, so give `nsh update-manifest` an `--entry` copy with the old half.
2. Replace `HEYA_UPDATE_KEY` before the next version.

An app that skips the version in between gets no more updates. Its owner must install a new version by hand.
The same applies to every installed app when the key is lost.

### Build caches

Tags read the build caches of `main` and never write one. A run on `main` fills them in two cases:

- A push changes `nsh.lock`, the lock file of the extension, `scripts/nsh` or the cache action.
- Someone starts **Release packages** by hand on `main`.

A change in `ext/heya-native` makes the next build slow. Start the workflow on `main` and wait for it before you push a tag.

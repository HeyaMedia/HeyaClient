# Repository setup and Git safeguards

Configure local Git hooks and review fixture and standalone-clone boundaries for Heya Client (`HeyaMedia/HeyaClient`).

## Prerequisites

- Git 2.30 or later
- [Gitleaks v8](https://github.com/gitleaks/gitleaks) on `PATH` (for example, `brew install gitleaks`)
- Rust 2024 with `rustfmt` for `ext/heya-native`
- Deno 2 for TypeScript and TSX formatting
- `timeout` or `gtimeout` from GNU coreutils if your system lacks `timeout`

## Procedure

1. Open the Heya Client repository root.
2. Run `make hooks`.
3. If the script reports an existing `core.hooksPath` or custom hook in `.git/hooks`, chain `.githooks/pre-commit` and `.githooks/pre-push` instead of overwriting it.

## Verification

1. Run `git config --get core.hooksPath` to see the active setting. Run `git rev-parse --git-path hooks/pre-commit` and `git rev-parse --git-path hooks/pre-push` to confirm that Git resolves both executable files in `.githooks`.
2. Run `gitleaks version` and confirm version 8 is installed.
3. Run the first full repository Gitleaks scan at the publication gate before the first push.

## Recovery

1. To revert the local hook path, run `git config --local --unset core.hooksPath`.
2. To recreate ignored local playback media, run `scripts/sample-video.sh` and `scripts/sample-audio.sh`.

## Hook contract

The repository configures [`.gitleaks.toml`](../.gitleaks.toml) with Gitleaks default rules plus Heya Client patterns for installation tokens, `HEYA_*` secrets, signed file tickets, 64-hex session bearer tokens, and stored client session tokens.

| Hook | Scope | Behavior |
| --- | --- | --- |
| `.githooks/pre-commit` | Staged additions and edits | Checks whitespace, rejects private files and out-of-repository symlinks, and scans staged content with redacted Gitleaks output. Handles initial commits and partial staging. |
| `.githooks/pre-push` | Outgoing commits and tip snapshot | Scans outgoing commit ranges, including initial commits and branches without upstream history, with redacted Gitleaks output and tree checks. |

The commit hook checks staged Rust files with `rustfmt` and TypeScript and TSX files with `deno fmt` at 100 columns.
It leaves the index and working files unchanged.
The hook stops the commit after 13 seconds. It allows one more second for tools to exit.

Run `make fmt` to format the client and native extension. Review the diff and stage the changes you want.
The formatter skips the generated `api/openapi.d.ts` declaration and the unmodified library in `api/vendor/`. Keep the declaration tracked so the hook and CI can scan it.
Run `git hook run pre-commit` with Git 2.36 or later to check the staged files again.

## Fixture boundaries

`.gitignore` keeps reproducible lockfiles, scripts, and safe assets tracked while excluding generated playback media.

| Path | Policy | Reason |
| --- | --- | --- |
| `fixtures/media/` | Ignored (78 MiB) | Made locally by `scripts/sample-video.sh` and `scripts/sample-audio.sh` for the extension's tests. |
| `assets/**` | Tracked | Interface icons. |
| `fixtures/reading/SOURCES.md`, `fixtures/reading/files/*` | Tracked | Public-domain books for the reader's tests, documented in `SOURCES.md`. |
| `nsh.json`, `nsh.lock`, `ext/heya-native/Cargo.{toml,lock}`, `scripts/*` | Tracked | Reproducible Native Shell (NSH) and native extension manifests, locks, and scripts. |
| `REFACTOR-CLEANUP.md` | Excluded in `.git/info/exclude` | Local symlink pointing outside the repository (`../REFACTOR-CLEANUP.md`). |

## Standalone checkout

1. Install Make, Python 3, Rust and CMake.
2. Run `make frontend`.

`scripts/nsh` downloads NSH 0.10.1 and checks its SHA-256 value.
It supports macOS, Linux on x86_64 and arm64, and Windows on x86_64 in Git Bash.
On other systems, provide the matching `nsh` executable on `PATH`.
The launcher checks the version on every platform and leaves the system toolchain unchanged.

Keep `nsh.lock` and `ext/heya-native/Cargo.lock` with the source.
Use [the playback guide](../README.md#playback-boundary) for desktop library requirements.
The server-connected suites use the combined workspace runner. Keep its databases and credentials outside this repository.

## Native packaging

A numeric version tag builds all packages and publishes a GitHub release. Each script in `scripts/release/` writes one set of packages.
The release holds the desktop packages. The server's own release builds the browser client with the `web` script.

| Script | Runs on | Writes | libmpv |
| --- | --- | --- | --- |
| `linux DIRECTORY` | Ubuntu 24.04, x86_64 or arm64 | tar.gz, deb, rpm, AppImage, Flatpak | Declared by deb and rpm. Copied from Ubuntu into the AppImage. Built from pinned source for Flatpak. |
| `macos DIRECTORY` | macOS, arm64 or x86_64 | Zipped app | Copied from Homebrew into `Contents/Frameworks` |
| `windows DIRECTORY` | Windows x86_64, Git Bash | zip | Pinned build beside `Heya.exe` |
| `web DIRECTORY` | Linux or macOS with LLVM and the `wasm32-unknown-unknown` target | `heya-web-<version>.tar.gz` | Not used |

The Linux build needs Clang, CMake, pkg-config and the GTK 4, WebKitGTK 6.0 and ALSA development packages.
Run `make presets` before a script in a new checkout. The [release workflow](../.github/workflows/release.yml) lists the build packages for each system.

To package the committed tree on a Mac:

1. Install libmpv with `brew install mpv`.
2. Run `make package`.

The result and its `SHA256SUMS` file go in `dist/<commit>/`. Uncommitted changes stay outside the package.

### Signatures

macOS packages have an ad hoc signature. Windows packages have no signature.
To sign with a certificate later, import it in the workflow and set `NSH_SIGN_IDENTITY` for `scripts/release/macos`.
Add notarization after that step. Windows signing needs a new step after `nsh package`.

### Updates of installed apps

The app reads `latest.json` from the newest GitHub release. The release job writes it with `scripts/release/feed` and signs it.
`updater.publicKey` in `nsh.json` is the public half of the key. The secret half is the repository secret `HEYA_UPDATE_KEY`.
The job stops without a release if the secret is missing or belongs to another key.

| Package | What the app does |
| --- | --- |
| macOS zip, Windows zip, Linux tar.gz | Loads the new version and opens it with the next start |
| AppImage, deb, rpm, Flatpak | Names the new version and opens its download page |

To change the key:

1. Release one version with the new public half in `nsh.json`, signed with the old key. NSH compares the key with `nsh.json`, so give `nsh update-manifest` an `--entry` copy that still has the old half.
2. Replace `HEYA_UPDATE_KEY` with the new secret half before the version after it.

An app that skips the version in between gets no more updates. Its owner installs a newer version by hand once.
If the key is lost, that applies to every installed app.

### Release a version

1. Set `version` in `nsh.json`.
2. Move the **Unreleased** entries in `CHANGELOG.md` under `## <version>`.
3. Commit and push to `main`.
4. Push a tag with the same version, such as `0.1.0`.

The workflow stops if the tag, `nsh.json`, `main` or the changelog section do not agree.
A manual run of the workflow builds the packages and keeps them as workflow artifacts for seven days.
Most pushes to `main` run only the fast checks. Pull requests run no workflow.

### Build caches

A tag reads the build caches of `main` and never writes one. A run on `main` fills them in two cases:

- A push changes `nsh.lock`, the extension's `Cargo.lock`, `scripts/nsh` or the release workflow.
- Someone starts **Release packages** by hand on `main`.

The packages take about ten minutes less on Linux and macOS, and over twenty less on Windows, when the cache was built from the same extension source.
Any change in `ext/heya-native` builds the extension and the app's runner again. Before a tag with such a change, start the workflow by hand on `main` and wait for it.
Each platform keeps one cache.

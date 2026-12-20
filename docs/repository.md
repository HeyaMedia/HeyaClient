# Repository setup and Git safeguards

Configure local Git hooks and review fixture and standalone-clone boundaries for Heya Client (`HeyaMedia/HeyaClient`).

## Prerequisites

- Git 2.30 or later
- [Gitleaks v8](https://github.com/gitleaks/gitleaks) on `PATH` (for example, `brew install gitleaks`)
- Optional for future formatting checks: `rustfmt` from `rustup` for `ext/heya-native`

## Procedure

1. Open the Heya Client repository root.
2. Run `./scripts/setup-hooks`.
3. If the script reports an existing `core.hooksPath` or custom hook in `.git/hooks`, chain `.githooks/pre-commit` and `.githooks/pre-push` instead of overwriting it.

## Verification

1. Run `git config --local --get core.hooksPath` and confirm it prints `.githooks`.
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

Formatting checks are configured in `scripts/check-tree` for staged `.rs` files using `rustfmt --edition 2024 --check` and an optional `HEYA_TS_FORMAT_CMD` hook for TypeScript (TS) and TSX files.
They stay disabled by default (`HEYA_HOOK_FORMAT=0`) until production readiness.
Set `HEYA_HOOK_FORMAT=1` to opt in locally.

## Fixture boundaries

`.gitignore` keeps reproducible lockfiles, scripts, and safe assets tracked while excluding generated playback media and external artwork.

| Path | Policy | Reason |
| --- | --- | --- |
| `fixtures/media/` | Ignored (78 MiB) | Regenerated locally by `scripts/sample-video.sh` and `scripts/sample-audio.sh`. |
| `fixtures/screen/art/**/*.webp` | Ignored (9.4 MiB, 758 files) | External movie, TV, cast, and episode artwork. |
| `fixtures/music/art/**/*.webp` | Ignored (1.3 MiB, 83 files) | External artist portraits and album covers. |
| `fixtures/screen/art/*.svg`, `fixtures/listening/covers/*.svg`, `assets/**` | Tracked | Original SVG fixture posters, covers, and interface icons. |
| `fixtures/reading/SOURCES.md`, `fixtures/reading/files/*`, `fixtures/reading/covers/*` | Tracked (1.9 MiB) | Verified public-domain reader samples and covers documented in `SOURCES.md`. |
| `nsh.json`, `nsh.lock`, `ext/heya-native/Cargo.{toml,lock}`, `scripts/*` | Tracked | Reproducible Native Shell (NSH) and native extension manifests, locks, and scripts. |
| `REFACTOR-CLEANUP.md` | Excluded in `.git/info/exclude` | Local symlink pointing outside the repository (`../../REFACTOR-CLEANUP.md`). |

## Standalone checkout

1. Install Make, Python 3, Rust and FFmpeg with the `libwebp` encoder.
2. On Apple silicon macOS, use `scripts/nsh` for the project-local NSH 0.10.1 download and checksum check.
3. On Intel macOS, Linux or Windows, provide the matching NSH 0.10.1 executable on `PATH` in a POSIX shell.
4. Check the platform archive against its trusted release checksum before use. The launcher checks the version on every platform.
5. Run `make frontend`. The `artwork` prerequisite creates only missing fixture tiles in ignored directories, without network requests.

The local launcher leaves the system toolchain unchanged. Keep `nsh.lock` and `ext/heya-native/Cargo.lock` with the source.
Existing sample art stays local. The connected client uses server artwork. Sample video and audio remain optional.
Use [the playback guide](../README.md#playback-boundary) for desktop library requirements. The earlier workspace playback evaluation is optional.
The server-connected suites use the combined workspace runner. Keep its databases and credentials outside this repository.

## Native packaging

Run `make package` on Apple silicon macOS with a reviewed commit. The script exports `HEAD` to a temporary directory.
It rejects private inputs, generates local fixture tiles and checks the lockfiles after packaging.
The unsigned application archive and its SHA-256 checksum go in `dist/`. Local uncommitted changes stay outside the package.
Do not distribute the archive until signing, notarization, dependency licenses and hardware behavior have separate approval.

The main workflow checks the exported tree, NSH pins and locked native dependencies. Its cache contains registry indexes and downloads only.
A separate numeric tag workflow requires a matching `nsh.json` version and a commit on `main`. It retains the unsigned archive for seven days.
No workflow publishes the package or uses signing keys. Complete the private secret scan before the first push.
Linux, Windows and Intel macOS packaging remain open. No TypeScript formatter is enabled by default.

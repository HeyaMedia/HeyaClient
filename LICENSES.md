# Third-party credits

Heya downloads headphone equalization profiles from AutoEQ. AutoEQ is copyright © 2018–2022 Jaakko Pasanen and licensed under the MIT License. [AutoEQ license](https://github.com/jaakkopasanen/AutoEq/blob/master/LICENSE)

The browser player draws ASS and SSA subtitles with [JavascriptSubtitlesOctopus](https://github.com/jellyfin/JavascriptSubtitlesOctopus), from the npm package `@jellyfin/libass-wasm` 4.2.4. It is unmodified in `player/ass/vendor/`. The package is LGPL-2.1-or-later and contains libass, FreeType, FriBidi, HarfBuzz, Fontconfig, Expat, Brotli and the Liberation Sans font. Liberation Sans is under the [SIL Open Font License 1.1](https://openfontlicense.org/). Their notices and license texts are in [COPYRIGHT](player/ass/vendor/COPYRIGHT) and [LICENSE](player/ass/vendor/LICENSE).

The app keeps answers of the server with [TanStack Query](https://github.com/TanStack/query), from the npm package `@tanstack/query-core` 5.108.10. It is unmodified in `api/vendor/query-core/`, without its source maps and CommonJS files. The package is under the [MIT license](api/vendor/query-core/LICENSE).

On Windows and Linux, headings use [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) 2.304, copyright 2020 The JetBrains Mono Project Authors. It is unmodified in `assets/fonts/`, under the [SIL Open Font License 1.1](packaging/licenses/OFL-1.1-JetBrains-Mono.txt).

The audio engine is the crate [heya-audio](https://github.com/HeyaMedia/HeyaShared/tree/main/crates/heya-audio) (MIT), which the server shares. The server finds the beats for DJ mixing; its own list names the model.

Heya checks the signature of a server with [ring](https://github.com/briansmith/ring) 0.17.14, which its TLS library uses too. It is under the Apache License 2.0 and the ISC license.

## Libraries in the packages

Heya loads [mpv](https://mpv.io/)'s libmpv at run time to play video. libmpv uses [FFmpeg](https://ffmpeg.org/), [libass](https://github.com/libass/libass), [libplacebo](https://code.videolan.org/videolan/libplacebo) and other libraries. Heya does not change their source.

mpv and FFmpeg are available under the LGPL, but the builds that Heya includes enable GPL parts. Treat those builds as GPL. The license texts are in [`packaging/licenses/`](packaging/licenses/) and in the `licenses` folder of each package.

| Package | Where the libraries come from | Their source |
| --- | --- | --- |
| macOS app | [Homebrew](https://formulae.brew.sh/formula/mpv) bottles. `Contents/Resources/bundled-libraries.txt` lists each formula and version. | Each Homebrew formula names its source archive. |
| Windows installer and zip | `libmpv-2.dll` from [mpv-winbuild-cmake](https://github.com/shinchiro/mpv-winbuild-cmake), build 20261108, mpv commit `55d3feb45c`. A GPL build. | The build repository lists the source of each library. |
| AppImage | Ubuntu 24.04 packages. `usr/share/doc/heya/bundled/` lists each package and version, with its copyright file. | [Ubuntu source packages](https://packages.ubuntu.com/) |
| Flatpak | mpv 0.42.0 (GPL-2.0-or-later), libass 0.17.5 (ISC) and libplacebo 7.387.0 (LGPL-2.1-or-later), built from the commits in [the manifest](packaging/linux/media.heya.client.yml). FFmpeg comes from the GNOME runtime. | The manifest names each repository. |
| deb, rpm, tar.gz | None. The system provides libmpv. | |

The Windows package downloads libmpv from the [mpv-player-windows](https://sourceforge.net/projects/mpv-player-windows/files/libmpv/) mirror of those builds.

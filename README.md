# Heya client

Use the Native Shell (NSH) client to watch videos, listen to music, read books, and manage Heya Server.

For a standalone checkout, install Python 3 and FFmpeg with WebP encoding. Run `make frontend` from the client directory.
The launcher uses NSH 0.10.1 and supplies missing fixture artwork offline. Existing artwork stays in place.
See [native packaging](docs/repository.md#native-packaging) before creating a release candidate.
You can also explore the bundled sample library offline without an account.

## Install

Download the file for your system from the [releases page](https://github.com/HeyaMedia/HeyaClient/releases).
Each release has a `SHA256SUMS` file. Compare your download with its line in that file.
The packages have no certificate signature, so macOS and Windows warn you before the first start.

| System | File | Video library |
| --- | --- | --- |
| macOS 15 or later, Apple silicon | `Heya-<version>-macos-arm64.zip` | Included |
| Windows, 64-bit | `Heya-<version>-windows-x86_64.zip` | Included |
| Ubuntu 24.04 or later, Debian 13 or later | `heya_<version>_<arch>.deb` | Installed as a dependency |
| Fedora | `heya-<version>-1.<arch>.rpm` | Installed as a dependency |
| Linux with Flatpak | `Heya-<version>-linux-<arch>.flatpak` | Included |
| Other Linux with GTK 4.14 and WebKitGTK 6.0 | `Heya-<version>-linux-<arch>.AppImage` | Included |
| Linux, manual setup | `Heya-<version>-linux-<arch>.tar.gz` | Install [libmpv](#playback-boundary) yourself |

### macOS

1. Unzip the file.
2. Move `Heya.app` to **Applications**.
3. Open the app once, and close the warning.
4. Open **System Settings** → **Privacy & Security**, and choose **Open Anyway**.

### Windows

1. Extract the zip file into a folder that you can keep.
2. Run `Heya.exe` in the `Heya` folder.
3. If **Windows protected your PC** appears, choose **More info** → **Run anyway**.

### Debian and Ubuntu

1. Run `sudo apt install ./heya_<version>_<arch>.deb` in the download folder.

### Fedora

1. Run `sudo dnf install ./heya-<version>-1.<arch>.rpm` in the download folder.

### Flatpak

1. Install [Flatpak](https://flatpak.org/setup/) for your system.
2. Run `flatpak install --user ./Heya-<version>-linux-<arch>.flatpak`.
3. Run `flatpak run media.heya.client`.

### AppImage

1. Run `chmod +x Heya-<version>-linux-<arch>.AppImage`.
2. Run the file.

The [license notices](LICENSES.md) list the libraries that the packages include.

## Run locally

Run this command from the Heya workspace or this directory.

```sh
make frontend
```

The launcher downloads NSH 0.10.1 into your user cache and verifies the archive digest.
It keeps the system CLI unchanged.
On macOS, install Rust, CMake and the Xcode command line tools before the first build.
On Linux, install Rust and the [build packages](docs/repository.md#native-packaging).
The first run compiles the native host. Later runs reuse the build cache. Save a TSX file to reload the running app.
Press Control+C in that terminal to stop the client. The metadata service runs independently.

## Update the API types

The server exports its OpenAPI contract with `heya openapi`. From `frontend/`, run `make api` to regenerate `api/openapi.d.ts` and `make api-check` to check for drift. Both commands use Deno and the sibling backend checkout. Set `HEYA` to the path of a built server binary to skip Cargo. Neither command connects to a server or database.

Use `request` in `api/client.ts` with the HTTP method and the literal route template. Pass path parameters, query fields and the JSON body in the options object. The route determines the result type. Keep UI-specific conversions in the API module that owns the data.

## Connect to Heya Server

The client starts in server mode.
Choose **Use local server** to fill in `http://127.0.0.1:3070`, or enter your server address.
Sign in with a [server account](https://github.com/HeyaMedia/HeyaServer/blob/main/docs/client.md).
An administrator must grant library access to each account, including administrator accounts.

Both modes use the same Home, library, detail, search and player screens.
The server selects Home shelves, search hits, music queues and pages within your granted libraries.
The [catalog adapter](api/catalog.ts) maps each response to the same screen models as the bundled samples.
Libraries load 60 results at a time. Open a title to load its children and credits.
The client checks the catalog revision every 30 seconds. A change refreshes Home and the current catalog page.
Returning from Settings also refreshes Home.

Home features playable titles with a backdrop. Open **More info** to choose a file or inspect a title.
The server chooses **Continue**: titles in progress, and the next episode of each started series.
Search shows up to 12 results in each group and the full count for that group.
Choose **See all** to open a group and load 60 more results at a time.
Use **Back** to return to the same query, sort and scroll position.
The client requests sized artwork from the server. It uses public provider URLs when no server preview is available.
It hides rows that have no data. It never substitutes sample titles or streams.
An unavailable server shows a connection error.

### Switch modes

Choose **Use fixtures** on the sign-in screen to explore the sample library without a server.
The app remembers your choice on this device.
From fixtures, choose **Settings** → **Server** → **Use server** to connect.
From a signed-in session, choose **Settings** → **Server** → **Sign out and use fixtures**.
Switching clears active playback, navigation history, cached local artwork and in-memory lists.
Sign into another client with the same account to retrieve your preferences, saved titles, playlists, reactions, bookmarks and music queue.
Lists, playlists, Loved songs and the music queue change through server operations.
While the app is visible, it checks for changes from your other sessions about every five seconds.
Choose **Resume queue** to continue listening. Signing in does not start playback.
Offline samples use separate settings on this device.
Podcasts and radio are available in fixtures.

### Watch a server video

1. Install [libmpv](#playback-boundary) for your desktop.
2. Open **Movies** or **TV**.
3. Choose a title from the dashboard.
   To list a whole library, choose it in the sidebar, then choose **All _N_ titles**.
4. For TV and anime, open a series, season, and episode.
5. Choose **Play** or **Resume**.
   To play another version of the file, choose **Play version** in the player.

Open **Video quality** to see the choices available for the current file.
**Auto** lets the server select the delivery format. **Original** keeps a compatible file at source quality.
Choose a resolution to limit the video size and bitrate. The player keeps your position when it switches streams.

On macOS, the native player displays compatible HDR10 and hybrid log-gamma video on a high dynamic range (HDR) screen.
The output follows the screen that contains the player window. The player maps HDR to standard dynamic range (SDR) on SDR screens.
Manual H.264 conversions deliver SDR. Check **Delivered range** and **Display output** in playback statistics to see both stages.

The player shows a skip button during a marked intro, recap, or credits sequence.
It saves your place every 15 seconds during playback and when you close the player.
When the video ends, the player reports the end. The server marks a video watched at 95 percent or at final credits.

### Play server music

Open **Music** and choose an artist and album.
Choose **Play album** or **Shuffle** to queue the tracks.
Choose a track to play it. In a wide window, open **Now playing** → **Details** for tempo, key, styles and similar songs when analysis is available.
If a track has a scanned LRC file or embedded text lyrics, open **Now playing** → **Lyrics**.
Choose a timed line to seek.
The native engine requests temporary sessions for the current song and one upcoming song.
Adjacent tracks on an album play without a gap. Set **Crossfade** in **Settings** → **Playback** for transitions between albums. When the server knows where a song is audible, the overlap ends at the last audible part of one song and starts at the first sound of the next. It leaves out at most 15 seconds at each end.
The client requests the next page of an ordered queue as the current page ends.
Choose **Resume queue** on another device to restore the saved songs and position. The server stores up to 500 queue entries.
The decoder reads byte ranges up to 512 KiB and seeks within the file.
The server must support direct playback for the file.
The queue does not store playback tickets.
The server builds your mixes from actual listening, feedback and sonic analysis.
The Music tab also lets you start a radio queue from your listening history.

The quality label describes the source file. Each track can have a different format on the same album.
**Loudness normalization** uses album gain for an ordered album when available. Other queues use track gain.
The player reads ReplayGain and R128 tags and limits boosts when the file supplies a peak.

Disable normalization, equalization, bass enhancement and crossfade to preserve the original levels.
Use normal speed and full app volume for unity gain.
The engine mixes in stereo and converts sample rates when the output device requires it.
Its shared audio output does not guarantee bit-perfect delivery to the device.

### Read or listen to books

Open **Books** and choose a book or an item in **Audiobooks**.
The native reader supports EPUB, CBZ comic archives, and PDF on macOS.
It opens a complete file in memory and limits server books to 256 MiB.
The server saves the page or EPUB chapter.
Audiobooks use the native audio engine and save the playback position in milliseconds.

### Manage the server

Sign in with an administrator account.
The server checks administrator privileges on every administration request.
The [administration guide](https://github.com/HeyaMedia/HeyaServer/blob/main/docs/admin.md) lists permissions and server settings.

Use **Libraries** to scan a folder or find intros and credits in TV and anime.
Under **SMB servers** on the same page, save a network share and its sign-in, then choose **SMB share** when you add a library.
Use **Jobs** to follow progress, cancel work, or retry a failure.
Use **Metadata** to choose a match or recheck a matched item.
Use **Streaming** to see the player, title, output format, measured segment bitrate, and hardware activity.

Run `make backend-native` from the Heya project root to check administration against a disposable server and database.
On macOS, run `make backend-native-video` to check direct playback, audio conversion, resume, and access changes with libmpv.
Run `make backend-native-music` on macOS with an audio output to check music, reading, and mode changes.
This test generates silent WAV and FLAC tracks and uses a bundled comic.

## Explore the fixtures

- **Home** shows featured titles, a library summary, playback progress, top-rated titles, and rails for each media type.
- **Movies, TV, and Books** open on a browse page with a library summary. Choose **Library** for all titles, or select a named library, collection, or playlist. **Roulette** opens a random title you have not started.
- **Movie and series pages** show ratings, credits, cast, trailers, file details, collections, and recommendations. Series with several seasons open season pages, and each episode has its own page. Choose a cast member to see their credits.
- **Music** has mixes, artists, albums, songs, and playlists. The playbar has shuffle, repeat, a queue panel, and volume. Use the heart to add a song to Loved songs.
- **Podcasts** lists shows and episodes. **Radio** lists internet stations.
- **Search** matches titles, people, genres and track names. Use Command+K on macOS or Control+K elsewhere.
- **Profile** opens your saved list. **Settings** changes grid density, ambient artwork, and subtitle previews.

### Where the fixture data comes from

Movie, series, and artist details come from records in the Heya metadata catalogue: titles, synopses, ratings, credits, portraits, trailers, recommendations, broadcast schedules, season posters, episode stills, and artwork.
Records the catalogue has not saved use published data instead, such as some episode lists and person biographies.
File details, playback progress, play counts, and playlists are sample media server data.
The three Danish films are fictional and show how a separate library looks.

On macOS, Windows, and Linux with libmpv, the video player plays an example video for every title. Elsewhere it shows a still image and runs a local clock.
The audio engine uses local examples when available. Other sample tracks use a playback clock.
Books with bundled files open in the reader. Other books show excerpts.
Suggestions, listening history, and initial reading positions are sample data.
Session changes reset when you close the app.

Use the navigation arrows to return to a previous page.
The desktop app also accepts Command+[ and Command+] on macOS, Alt+Left and Alt+Right, and mouse side buttons.
On macOS, the client respects the system page swipe setting. Scroll over a horizontal rail to browse it.

## Data needed from the media server

The [client types](model.ts) describe the screen data. The [library fixtures](fixtures/libraries.ts) show how the same media type can span separate libraries.

| View | Data |
| --- | --- |
| Navigation and library | Stable library IDs, media types, display names, memberships, and counts |
| Dashboard | Ordered shelves, featured items, suggestions, recent arrivals, and per-profile progress |
| Title | Title ID, year, synopsis, tagline, genres, ratings, cast and crew with person IDs, trailers, keywords, recommendations, artwork variants, and available editions |
| Files | Container, size, resolution, video codec, HDR format, and audio and subtitle streams for each edition |
| People | Person ID, name, portrait, department, birth date and place, and biography |
| TV and anime | Series, seasons, season posters, episode IDs, numbering, air dates, stills, broadcast schedule, next episode, and resume position |
| Music | Artist, album, track and playlist IDs, release dates, track positions, duration, file quality, loved songs, play counts, similar artists, and mixes |
| Books | Author, page count, reading position, and readable content |
| Podcasts and radio | Show, episode and station IDs, publisher, episode order, duration, genre, and current program |
| Player | Playable source, session ID, selected tracks, timing, seek capability, buffering, and completion events |

A Heya library ID describes a collection of local files. A metadata ID describes a work.
Keep those identities separate. Keep playback access grants outside the catalog.
The local artwork and example records are development fixtures. Review artwork permissions before distribution.

## Playback boundary

The native extension plays video with libmpv in a [GPU view](https://nsh.dev/modules/nsh/#gpuview) under the controls in [VideoPlayer.tsx](player/VideoPlayer.tsx).
On macOS, libmpv draws each frame with OpenGL into an IOSurface, and the view samples it through Metal.
On Windows and Linux, libmpv's software renderer draws each frame into memory, and the view uploads it. Decoding still uses the hardware where it can.
Set `HEYA_VIDEO_RENDERER=software` to use the software renderer on macOS.
A GPU wake handle signals each frame. A paused video draws nothing.
The extension loads libmpv when the player opens, so the app builds and starts without it.

| System | libmpv | Where the extension looks |
| --- | --- | --- |
| macOS | `brew install mpv` | Homebrew and MacPorts library folders |
| Linux | Debian and Ubuntu: `libmpv2`. Fedora: `mpv-libs`. Arch: `mpv` | `libmpv.so.2`, then `libmpv.so`, through the system's library path |
| Windows | `libmpv-2.dll` from an `mpv-dev` build | Beside the host executable, `%ProgramFiles%\mpv`, `%LOCALAPPDATA%\Programs\mpv`, `%LOCALAPPDATA%\mpv`, Scoop's `mpv`, then `PATH` |

A packaged app first looks for its own copy: in `Contents/Frameworks` on macOS, and in `lib` beside the executable in the AppImage.
Set `HEYA_LIBMPV` to the library's full path to use another copy.

To play the example video:

1. Install libmpv and FFmpeg with libx265.
2. Run `scripts/sample-video.sh` to make `fixtures/media/heya-sample.mkv`. On Windows, run it in Git Bash or WSL.
3. Run `make frontend` and play a movie or episode from the sample library.

The example is 60 seconds of HEVC Main 10 with English and Danish audio, two subtitle tracks, and three chapters. Git ignores `fixtures/media/`.
Press I or choose the information button for playback statistics. Press F for full screen, M to mute, and J or L to skip 10 seconds.
Without libmpv or the example video, sample titles use a still image and the local clock.
Server playback requires libmpv. It does not use the example file.
Tests use the still image on every target. Set `HEYA_NATIVE_VIDEO_TESTS=1` to play the video in a `--target macos`, `windows`, or `linux` test.
`LargeVideo.test.tsx` needs a second film. Run `scripts/sample-large-video.sh`, then set `HEYA_SAMPLE_VIDEO` to the full path of `fixtures/media/heya-large.mkv`.
Keep the [web video element](https://nsh.dev/docs/web-view-and-video/) independent of native code.

## Check the client

Run these commands from this directory.

```sh
make check
make test
make test ARGS="--target macos --headless"
```

For the browser preview, install the Rust `wasm32-unknown-unknown` target and LLVM. Run `make web`.
Use `make test ARGS="--target web"` for browser tests.
The web launcher on Apple silicon looks for rustup under `~/.cargo/bin` and LLVM under `/opt/homebrew/opt/llvm`.

## Guides

- [Interface design rules](docs/design.md)
- [Repository setup and Git safeguards](docs/repository.md)
- [Documentation style](docs/STYLE.md)
- [Contribution instructions](AGENTS.md)
- [NSH performance](https://nsh.dev/docs/performance/)
- [NSH release notes](https://nsh.dev/releases/)

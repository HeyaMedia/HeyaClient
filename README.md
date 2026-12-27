# Heya

Heya plays the films, series, anime, music and books on your own server.
This repository holds the client: a native app for macOS, Windows and Linux, which also runs in a browser.

![The home page of Heya in dark colors: a large picture of the film Sintel with a button to resume it, and a row of titles to continue below](docs/images/home.webp)

## What it can do

**Watch**

- Browse movies, series, anime, collections and people, with trailers, a calendar and a list of missing episodes.
- Go on where you stopped, on any device. The next episode starts by itself.
- Choose the quality, the sound track and the subtitles. Skip intros, recaps and credits.
- See the original file at full quality, or a converted stream when the connection is slow.

**Listen**

- Play albums without gaps, or let songs flow into each other.
- Use mixes, radios, smart playlists and shared playlists, made from your own music.
- Read lyrics that follow the song. Adjust the sound with an equalizer, headphone profiles and volume leveling.
- Hear podcasts, internet radio and audiobooks. When the server is away, music goes on from the songs that the app stored.

**Read**

- Read EPUB books and CBZ comics. The macOS app also reads PDF files.

**Together**

- Watch or listen in time with other people on your server, and chat.
- Move playback from one device to another.

**Your server**

- Manage libraries, accounts, matches, background work and network access from the client.
- Bring your history and playlists from Plex, and listening history from ListenBrainz and Last.fm.
- Turn on AI features, such as a radio host and questions about your library. They are off until you add a provider key.
- Use the app in 22 languages. A machine made the translations, and [corrections are welcome](docs/translations.md#improve-a-language).

| | |
| --- | --- |
| ![The page of the film Sintel, with its poster, description, Play button, and facts about its video and sound](docs/images/film.webp) | ![The music page, with five mixes on colorful covers, and a row of playlists](docs/images/music.webp) |
| ![The large music player, with the album cover, the song's waveform and the songs that come next](docs/images/player.webp) | ![The reader, with the first page of Alice's Adventures in Wonderland](docs/images/reader.webp) |

The films in these pictures are open films by the [Blender Foundation](https://studio.blender.org/films/) and inventions. [Pictures](docs/images/SOURCES.md) names every source.

## Get it running

You need a Heya server and an account on it.

1. [Install Heya Server](https://github.com/HeyaMedia/HeyaServer) if you have none. It runs in Docker.
2. [Download the client](#download) and open it.
3. Type the address of the server, such as `http://<server>:3070`. The app also lists servers that it finds on your home network.
4. Sign in. On a new server, create the administrator with the code from the server log.
5. On a new server, add your first library under **Settings** → **Libraries**.

To try the client without an installation, open the address of the server in a browser.
The [user guide](docs/use.md) explains the rest.

## Download

Get the file for your system from the [releases page](https://github.com/HeyaMedia/HeyaClient/releases/latest).

| System | File | Video library |
| --- | --- | --- |
| macOS 15 or later, Apple silicon | `Heya-<version>-macos-aarch64.zip` | Included |
| Windows 10 (1809) or later, 64-bit | `Heya-<version>-windows-x86_64-setup.exe` | Included |
| Windows, portable copy | `Heya-<version>-windows-x86_64.zip` | Included |
| Ubuntu 24.04 or later, Debian 13 or later | `heya_<version>_<arch>.deb` | Installed as a dependency |
| Fedora | `heya-<version>-1.<arch>.rpm` | Installed as a dependency |
| Linux with Flatpak | `Heya-<version>-linux-<arch>.flatpak` | Included |
| Other Linux with GTK 4.14 and WebKitGTK 6.0 | `Heya-<version>-linux-<arch>.AppImage` | Included |
| Linux, manual setup | `Heya-<version>-linux-<arch>.tar.gz` | Install [libmpv](docs/playback.md#libmpv) yourself |

**The packages are not signed with a certificate.** macOS and Windows therefore warn you before the first start.
Each release has a `SHA256SUMS` file, so you can compare your download with its line there.

- **macOS:** Move `Heya.app` to **Applications**. Open it once and close the warning. Then choose **Open Anyway** in **System Settings** → **Privacy & Security**.
- **Windows:** Run the installer. It needs no administrator rights. If **Windows protected your PC** appears, choose **More info** → **Run anyway**: Windows does not know the file, because it has no paid certificate.
- **Windows, portable copy:** Extract the whole folder and run `Heya.exe`.
- **Debian and Ubuntu:** Run `sudo apt install ./heya_<version>_<arch>.deb`.
- **Fedora:** Run `sudo dnf install ./heya-<version>-1.<arch>.rpm`.
- **Flatpak:** Run `flatpak install --user ./Heya-<version>-linux-<arch>.flatpak`, then `flatpak run media.heya.client`.
- **AppImage:** Run `chmod +x Heya-<version>-linux-<arch>.AppImage`, then run the file.

The app checks for new versions. The macOS, Windows and tar.gz packages update themselves at the next start. The others show a link to the download page.

## How the parts fit together

| Part | What it does |
| --- | --- |
| [Heya Server](https://github.com/HeyaMedia/HeyaServer) | Runs at your home. It reads your files, keeps accounts and progress, and sends the media. |
| [Heya Client](https://github.com/HeyaMedia/HeyaClient) | This repository. It shows the library and plays it. |
| [Heya Metadata](https://github.com/HeyaMedia/HeyaMetadata) | Finds titles, pictures and credits for the servers. They send it names, IDs and audio fingerprints, never media files. |

The app is written in TSX for [Native Shell](https://nsh.dev/), with a Rust extension for video, music and books.

## What to expect

Heya is young. One developer makes it and works with AI agents.
These things do not work yet:

- There is no Heya app for phones, tablets or televisions. Jellyfin and Subsonic apps can use the server when an administrator allows it.
- There is no package for Macs with an Intel processor.
- You cannot save films or episodes for offline use.
- The browser cannot play every file, and it shows no PDF books.

## Help

- Report a bug or an idea in the [issues](https://github.com/HeyaMedia/HeyaClient/issues). Name your system, the client version and the server version.
- [Correct a translation](docs/translations.md#improve-a-language). You need no knowledge of the code.
- To change the code, read [Develop the client](docs/develop.md) and the [rules for contributors](AGENTS.md).

The [documentation index](docs/README.md) lists all guides. The [changelog](CHANGELOG.md) lists what changed.

## License

The client is under the [MIT license](LICENSE).
Some packages include builds of mpv and FFmpeg with parts under the GPL. The [license notices](LICENSES.md) list every included library.

# Playback

This page describes how the client plays video, music and books, and what it needs on each system.

## Playback boundary

The interface and the playback engine are separate. The TSX code holds the controls, the queue and the session with the server.
The Rust extension in [`ext/heya-native`](../ext/heya-native) decodes and draws or plays the media.

| Media | Desktop app | Browser |
| --- | --- | --- |
| Video | libmpv, in a [GPU view](https://nsh.dev/modules/nsh/#gpuview) below the controls in [VideoPlayer.tsx](../player/VideoPlayer.tsx) | The video element of the browser |
| Music | The engine of the extension. It decodes with Symphonia and plays through the audio device of the system. | The media elements and Web Audio of the browser. The server converts songs that the browser cannot read. |
| EPUB and CBZ | The extension reads the archive | The same |
| PDF | macOS only, with PDFKit | Not supported |

The browser player must stay independent of native code.

## Video renderer

- **macOS:** libmpv draws each frame with OpenGL into an IOSurface. The view reads it through Metal.
- **Windows and Linux:** The software renderer of libmpv draws each frame into memory. The view uploads it. Decoding still uses the hardware where it can.

A GPU wake handle announces each frame. A paused video draws nothing.

| Variable | Effect |
| --- | --- |
| `HEYA_VIDEO_RENDERER=software` | Use the software renderer on macOS |
| `HEYA_LIBMPV=<path>` | Try this copy of libmpv first |
| `HEYA_LIBMPV_DISABLE=1` | Do not load libmpv |

## libmpv

The extension loads libmpv when the player opens. The app builds and starts without it, but plays no video.
A packaged app tries its own copy first: in `Contents/Frameworks` on macOS, and in `lib` beside the executable in the AppImage.

| System | Install it | Where the extension looks |
| --- | --- | --- |
| macOS | `brew install mpv` | The library folders of Homebrew and MacPorts |
| Linux | Debian and Ubuntu: `libmpv2`. Fedora: `mpv-libs`. Arch: `mpv` | `libmpv.so.2`, then `libmpv.so`, through the library path of the system |
| Windows | `libmpv-2.dll` from an `mpv-dev` build | Beside the executable, `%ProgramFiles%\mpv`, `%LOCALAPPDATA%\Programs\mpv`, `%LOCALAPPDATA%\mpv`, `mpv` from Scoop, then `PATH` |

## Failure modes

| Condition | Result |
| --- | --- |
| libmpv is missing or too old | The player names the reason. Music and books still work. |
| The server goes away during a song | Music goes on from the songs that the app stored, then waits. |
| The server goes away during a video | The player waits, says so, and goes on when the server is back. |

## Source

- Video: [`ext/heya-native/src/video.rs`](../ext/heya-native/src/video.rs) and the files in `ext/heya-native/src/video/`
- Music: [`ext/heya-native/src/audio.rs`](../ext/heya-native/src/audio.rs) over the crate [heya-audio](https://github.com/HeyaMedia/HeyaShared/tree/main/crates/heya-audio), which the server shares
- Browser: [`player/WebVideo.tsx`](../player/WebVideo.tsx) and [`player/browserAudio.ts`](../player/browserAudio.ts)

# Contribute to Heya Client

This guide is for everybody who wants to help with the app. It explains how to run a checkout, test a change and send it.

You can help without code: [report a bug](https://github.com/HeyaMedia/HeyaClient/issues), or [correct a translation](docs/translations.md#improve-a-language). A machine made all 21 translations, so every one of them needs a person who speaks the language.

## How the parts fit together

![Heya Client talks to Heya Server over HTTP and WebSocket, and other apps do so over HTTP. The server keeps its data in PostgreSQL and a data directory, reads your media and asks Heya Metadata, which asks sources such as TMDB and MusicBrainz. The client and the server are built with the crates of HeyaShared.](docs/images/parts.svg)

The client shows what the server sends and plays it. It keeps no library of its own. Rules about rights, matches and what to play next belong to the [server](https://github.com/HeyaMedia/HeyaServer).

| You want to change | Look in |
| --- | --- |
| A screen | `pages/` |
| A button, card, menu or row | `components/` |
| The top bar or the command palette | `shell/` |
| The video or music player | `player/`, and `ext/heya-native/` for its Rust part |
| A request to the server | `api/` |
| A text | The screen itself, and `i18n/` for its translations |

[Code map](docs/develop.md#code-map) lists every folder.

## Set up

You need Rust, CMake, Make, Python 3 and Deno 2. [Develop the client](docs/develop.md#prerequisites) names what else macOS, Linux and Windows need.

1. Start a Heya server to connect to. The [Compose file](https://github.com/HeyaMedia/HeyaServer#run-it-in-five-minutes) is the shortest way.
2. Fork and clone this repository.
3. Run `make frontend`. It downloads the right version of Native Shell and opens the app.
4. Sign in to your server.
5. Save a TSX file. The running app shows the change.
6. Run `make hooks`. Git then looks for secrets and private files before each commit.

The first run takes several minutes. Save a new file before you import it: [two limits](docs/develop.md#two-limits-of-nsh-0101) explains why.

## Test

| What you changed | Command |
| --- | --- |
| Anything | `make fmt`, then `scripts/test-changed` |
| Types | `make check` |
| One screen or component | `make test ARGS="tests/Menu.test.tsx"`, with the file of its test |
| A text or a translation | `scripts/texts check` |

`scripts/test-changed --list` shows what it would run. Tests open no window and play no sound.

Try a change of the interface with the mouse, with the keyboard, in light and dark colors, and in a narrow window. Put a picture of before and after into the pull request. Use invented or free media in it.

Read the [rules for contributors](AGENTS.md) and the [interface design](docs/design.md) before your first change.

## Before you write code

- **A small correction** needs no question. Open a pull request.
- **A new feature, or a change that people see,** needs an [issue](https://github.com/HeyaMedia/HeyaClient/issues) first. Say what you want to do and wait for an answer. That protects you from work that nobody can take.
- **A first task:** Look for an issue that says so, or ask for one in an issue.

## What a good change looks like

- It does one thing, and its description says what is different for a person.
- It has a test that fails without it, when it changes behavior.
- It uses a function or component that exists, before it adds another one.
- It changes the guide that describes the behavior, in the same pull request.
- It holds only invented names, titles, hosts and media. Never add a file from your own library.

Tools that use AI are welcome. You answer for the result: read every line, run it, and be able to explain it.

## Send it

1. Fork the repository and make a branch.
2. Make the change, and run the checks above.
3. Open a pull request against `main`. Name the checks that you ran, and what you did not check.

Pull requests start no workflow on GitHub, so nobody sees a green or red mark. A maintainer runs the tests before the merge.
Your change then has the [MIT license](LICENSE), as all the code here.

## Report a security problem

Open an issue that says only that you found one, without details. A maintainer answers how to send them.

## Be kind

People of every experience write here. Talk about the change, not about the person.

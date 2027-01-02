# Use the client

Connect to a Heya server, then watch, listen and read.
You need a Heya server and an account on it. The [README](../README.md#download) tells how to install the client.

[Connect](#connect) · [Find a title](#find-a-title) · [Watch](#watch) · [Listen](#listen) · [Read](#read) · [Watch or listen together](#watch-or-listen-together) · [Keyboard](#keyboard) · [Settings](#settings) · [Manage the server](#manage-the-server) · [Problems](#problems)

## Connect

1. Open the client.
2. Choose a server that the app found, or type its address with the port, such as `http://<server>:3070`.
   For a server on the same computer, choose **Use local server**.
3. Enter your username and password.
4. Choose **Sign in**.

A new server has no account. The form then asks for the code from the server log and creates the administrator.

An administrator gives each account access to libraries. Administrators need this access too.
You can stay signed in to several servers. Change between them in **Settings** → **Server**.

Lists, playlists, progress and most settings belong to your account, so you find them on each device.
The settings under **This device** stay on the device.

## Find a title

![The Books page, with books to continue and a row of new books](images/books.webp)

- Press Command+K, or Ctrl+K on Windows and Linux, to open the command palette. It finds titles, pages, playlists and settings.
- Open the search page for all results with filters.
- Open **Movies**, **TV**, **Music**, **Books**, **Podcasts** or **Radio** in the top bar. The side menu shows your libraries, collections and lists.
- Choose **Roulette** in Movies or TV for a random title that you have not started.

The Back button returns you to the same place in the list.

### Request a title that is missing

**Request** shows when an administrator connected a [request service](https://github.com/HeyaMedia/HeyaServer/blob/main/docs/requests.md) and lets you request titles. No such service is public yet.

- Press it on the page of an actor or an artist, among the missing films of a collection, or at a season that is missing as a whole.
- In the search, choose **Search for titles to request** below the results. Your words then go to heya.media.
- See what became of your requests in **Settings**, **Requests**. You can withdraw one until it is approved.

## Watch

![The page of a documentary series about the planets, with a large picture of Saturn, the next episode and two seasons](images/series.webp)

1. Open a movie, or a series and an episode.
2. Check the version, sound and subtitles in the bar below the title.
3. Choose **Play** or **Resume**.

The player saves your place. It shows a button to skip a marked intro, recap or credits, and it offers the next episode.
**Who is on screen?** lists the people in the picture, when the server has looked through the title.

### Quality

**Automatic** lets the server choose. **Original** plays the file as it is. A resolution limits the size and the bitrate.
The player keeps your place when you change the quality.

On macOS, the player shows high dynamic range (HDR) video on a screen that supports it. Other screens get a converted picture.
Press I during playback to see the format of the file, the delivered stream and the output.

### Subtitles

You can choose the size, the style and a second type for files without your preferred one.
When the server has an OpenSubtitles account, you can also search for subtitles in the player.

## Listen

![The page of an album, with its cover, its facts and its songs, and the playbar below](images/album.webp)

Open an album, artist, playlist or mix, and choose **Play** or **Shuffle**.

- **Gaps and crossfade:** Albums in their order play without gaps. With **Automatic** crossfade, other songs flow into each other at a fitting loudness.
- **Sound:** The equalizer button opens the equalizer, headphone profiles, crossfeed, bass boost and volume leveling. Hold **Compare** to hear the original.
- **Lyrics:** Open them in the player. Choose a timed line to go there.
- **Autopilot:** It adds fitting songs to the queue in the way that you choose.
- **Mixes and radio:** They come from what you play and from the music analysis of the server.
- **Without the server:** The app stores the current song and the next five, in up to 5 GB. Change both in **Settings** → **This device**.

To keep the original levels, turn off volume leveling, the equalizer, crossfeed, bass boost and crossfade. Set the volume of the app to its maximum.
The engine mixes in stereo and may change the sample rate for your device. It does not promise bit-perfect output.

## Read

![The comic reader, with a page of Little Nemo in Slumberland and small pictures of the other pages](images/comic.webp)

Open a book in **Books**. The reader opens EPUB books and CBZ comics. PDF files open only in the macOS app.
CBR comics do not open. Convert them to CBZ first. A book can have up to 256 MiB.

The server keeps your page or chapter. Audiobooks play in the music player and keep their position too.

## Watch or listen together

1. Open the party button in the top bar.
2. Start a party.
3. Invite people of your server, or send them the link.

A party holds up to 16 people and 500 titles. Everybody can play, pause and choose what comes next.
Each person needs access to the title on the server. Your own queue comes back after the party.

To move playback to another device with Heya, use the devices button in the player.
A Chromecast in your network is in the same list, and so is a television or speaker with one inside. In a film, open the party button and choose a device that has a picture.
The server plays there, so you can close the app. Use the player bar to pause, seek, change the volume or bring playback back with **Play here**.
The system can ask whether Heya may find devices on your local network. Allow it, or no Chromecast appears.

## Keyboard

Press ? in the app for the full list. To give an action other keys, choose it in that list, press the new keys and select **Save**.
Each device keeps its own choice. These are the most useful keys at the start.

| Where | Key | Action |
| --- | --- | --- |
| Anywhere | Command+K or Ctrl+K | Open the command palette |
| Anywhere | Esc | Close the view on top, or go back |
| Desktop app | Command or Ctrl with 1 to 7 | Open Home, Movies, TV, Music, Books, Podcasts or Radio |
| Desktop app | Alt+Left, Alt+Right | Go back or forward |
| Video | Space or K | Play or pause |
| Video | J, L | Go back or forward 10 seconds |
| Video | F, M | Full screen, mute |
| Video | N | Play the next episode when the player offers it |
| Video | I | Show statistics |
| Reader | Left, Right | Turn the page |

## Settings

Search the settings by name or by another word, such as "scrobble".

| Page | What you find there |
| --- | --- |
| Profile | Lists and invitations. **Devices** shows your signed-in devices, the code for a television and the passwords for music apps. **Security** changes the password and turns on two-step sign-in. |
| History | What you played, and **Statistics** |
| Appearance | Language, colors, text size, transparency, motion and the TV layout for arrow keys. **Home** sets the banner and the order of the rows. |
| Playback | Languages for each library, subtitles, skip buttons, crossfade and sound. **Reading** sets page color, typeface and layout. |
| Requests | What you requested, and what became of it |
| Import and export | Plex, ListenBrainz, Last.fm and playlist files |
| Server | Your servers, and the libraries that you can open |
| This device | Quality, stored music, Discord and updates. **Keyboard** changes the keys. |
| AI | Your own AI choices, when an administrator turned AI on |

## Manage the server

![The page Libraries in the administration, with four libraries, their sizes and their last scans](images/admin.webp)

Administrators see three more groups in the settings: **Every day**, **Your media** and **The server**.

| Task | Page |
| --- | --- |
| Add a folder or a network share, or scan a library | **Libraries** → **Settings** |
| Create an account, give access, set an age limit or a streaming limit | **Users** |
| Let people request titles: connect the request service, then allow it for each account | **Requests** and **Users** |
| Correct a wrong match, a title or a picture | **Matches** |
| Follow, pause or repeat background work | **Overview** → **Activity** |
| See who plays what | **Overview** |
| Let devices find the server, and allow Jellyfin and Subsonic apps | **Network** → **At home** |
| Use a domain, and reach the server from outside | **Network** → **From outside** |
| Enter the accounts for subtitles, Last.fm and AcoustID | **Online services** |
| Look for errors and slow requests, or make a support report | **Maintenance** |

The [Heya Server documentation](https://github.com/HeyaMedia/HeyaServer) explains these settings in detail.

## Problems

| What you see | What to do |
| --- | --- |
| The app does not find the server | Type its address. A server in a container often cannot announce itself. |
| The libraries are empty | Ask an administrator to give your account access to them. |
| Video does not start on Linux with the tar.gz package | [Install libmpv](playback.md#libmpv). |
| The browser cannot play a file | Open the title in the desktop app. |
| The connection is too slow for a video | Choose a lower quality in the player. |

[Pictures](images/SOURCES.md) names where the art in these pictures comes from.

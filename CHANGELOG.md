# Changelog

What changed in the Heya client, newest first. Put new entries under **Unreleased**.
A release moves them under its version, and its GitHub release shows that section.

## Unreleased

- **Party mode** turns the full-screen player into a party screen: a new visualizer for each song, large lyrics, the song that plays and the next ones. Open it from **Now playing**, or press **P** in the visualizer. The screen stays on meanwhile on macOS and Windows.
- **Let guests add songs** shows a code in party mode. Guests scan it with a phone and add songs to your queue, without an account. Needs server 0.1.56.
- Lyrics over the visualizer are brighter, and they follow each new song again after you read ahead in the last one.
- The upper edge of the visualizer moves the window.
- **Profile** has three tabs: **Profile** with your lists and invitations, **Devices** with your sign-ins and music apps, and **Security** with your name, password and API tokens. **Server** keeps what concerns the server.
- **Two-step sign-in:** turn it on under **Profile > Security**. Heya then asks for a code from an authenticator app after your password. Signing in a television with a code does not need it. Ten recovery codes help if you lose your phone. Needs server 0.1.57.
- **Change username** is on the same page. An administrator can rename any account under **Users**, and turn off two-step sign-in for someone who lost their phone. Needs server 0.1.57.
- **Keyboard shortcuts can be changed.** Choose one under **Settings > This device > Keyboard** and press the new keys. Heya says when another action has them, and **Restore all** brings every shortcut back.
- Pictures show sooner when you go back to a page, above all the covers under **Mixes for you**. Heya keeps four times as many at hand, and no longer drops one that is about to show.
- **Devices** shows the five that were active last, and when. **Show all** opens the rest. Codes for a television, music apps and **Sign out everywhere else** have their own places below.

## 0.1.34 (2026-12-29)

- The open page updates when Heya adds or removes a title. During a scan, Heya groups changes to keep your place.

## 0.1.33 (2026-12-29)

- **Settings > Films and TV** shows how many videos have skip times and which jobs need attention.
- **Settings > Streaming** shows streams and conversions over the last day. It links to the limit when all conversions are busy.
- **Settings > Libraries** shows current scans, hourly jobs and files that need attention. Open a problem to go to its library.
- **Translations** cover the new Settings pages and language choices per title in all 21 languages.

## 0.1.32 (2026-12-29)

- **Settings > Appearance** has limits for the brightness of the background picture. A bright cover no longer turns a dark page gray, and a dark one can be lifted. The colors stay.

## 0.1.31 (2026-12-29)

- **Undo** puts a removed song back before the song that followed it, even if another device rearranged the queue.
- **Libraries** remember your sort order even if you close Heya right after changing it. The filter menu closes when you make a choice.

## 0.1.30 (2026-12-29)

- **Settings** open on the overview of your server if you manage it. Figures stand on cards on every page, and a card names what needs you. The menu shows how many people are playing something right now.
- **An artist's page** gives the music the full width. **Show details** opens facts, people credited together and places to listen on the right, as on a film's page.
- **Playback:** films and series with their own language choice have a window of their own. Change them there, or return to the library's choice for one or all.
- **Music** in the server settings keeps its graph still while you point at it. The songs with a steady beat and the time left moved to its Settings tab.
- **Films and TV** shows how many videos have times for intros and credits.
- **Users** lets you scroll to Reset password and Delete account on smaller screens. Open Signed-in devices to see recent sign-ins and sign out a device.
- **Requests** no longer says that you may not ask for titles when no request service is connected.

## 0.1.29 (2026-12-29)

- **Server settings** group related pages. Music and Matches show progress first, with separate tabs for work that needs you. Online services holds accounts and keys.
- Open **Ask Heya** while watching to find out who is in the scene, read a line you missed, or type a question about the scene. The panel keeps settings out of the way and asks before sharing earlier subtitles.
- **Which movie was it?** can search the stories in your library even when the server has no AI provider.
- **Album colors** and covers now fade together when the song changes. Heya prepares the next covers in the queue and follows the length of a DJ mix for up to four seconds. With reduced motion or power saving on, colors change at once.
- Everything in 0.1.28, which did not come out as a download.

## 0.1.28 (2026-12-29)

- **The player bar** is calmer. Play stands in the middle at every width, and the buttons around it fold into the menu when there is less room. The song has the left side to itself: its title, artist and album open their pages, and its name in your letters stands small behind the title. Every button says what it does.
- **Heya's AI** has a color of its own. The Autopilot button and **Ask Heya** wear it whatever plays, and the Autopilot button flows like Play while it is on.
- **A busy computer** disturbs music less: the player hands sound to the speakers in larger pieces, so that it crackles less often.
- **Devices** are in one place now, in the bar at the top. Each says whether it uses AirPlay or Chromecast and when it was last seen, and an empty list says why. The search goes on while the list is open. It needs server 0.1.43.
- Choose a compatible **AirPlay** receiver in the desktop player to watch a film or episode. It needs server 0.1.43.
- **Movies, series and people** show awards and nominations. Open an award to see the titles or people it names. Movie and series pages also show soundtracks, original works, locations and series order. It needs server 0.1.43.
- **Music** pages link to performers, bands, credits, studios and record labels. Song details show other recordings, samples, covers and remixes. Play a song in your library or open its album, or start a radio from a songwriter, producer, label or studio. On a phone, tap a row to see its details. It needs server 0.1.43.
- **Movies and series** can show clear art or a banner when there is no backdrop or logo. On a phone, the buttons to move or remove a song in the **queue** are larger.
- **The trailer on Home** says that it plays only while its picture is on screen. One that draws no picture stops, and says so in the log.
- A security fix in the D-Bus library, and every change is checked for known holes in Rust libraries.

## 0.1.27 (2026-12-28)

- **On the phone** the page of an artist reads well over a bright photo, the bar at the top ends long names with dots, and the names on **Mixes for you** stand out from the covers. **Your most played** says each thing once, and biographies lose leftover markup.
- **Trailers on Home** are steady. A menu, the search or a scroll only pauses the trailer, and it goes on where it was. A trailer that fails gets one more try. They play on battery too. While one is on its way, a button in the banner starts it at once.
- The app looks for **AirPlay 2 speakers** in your home too and lists them beside Chromecasts, once the server can play on them. Speakers with a password are left out. It needs server 0.1.39.
- The page of an artist lists **what the papers write about them**, with the name of the paper and a link. It needs server 0.1.39.
- The **biography** of an artist comes in your language where one is known. Its source stands below it, with the license where the source asks for that. It needs server 0.1.39.
- The page of an artist shows their **concerts**: the coming ones, those in your country first, and the past ones with the songs that were played. Play a set, or save it as a playlist. It needs server 0.1.39 with keys for the concert services.
- **Logos** of artists stand out in the light theme too, and on the phone the text above them is easier to read.
- The artist's **backgrounds** also lie behind the full screen player on the phone. In the visualizer a button puts them behind Spectrum, Mirror, Oscilloscope and VU.
- **Administration, Users, Signed-in devices:** press **Can play** at a device to say what it can and cannot play, such as AV1, HDR or more than 1080p. The server then converts films for it, whatever its app says. Use it when films stutter or stay black on a television. It needs server 0.1.39.
- **Now playing** in the administration names the format of the file beside the one that is sent, such as "AV1 → H264 1080p", and why.
- The page of a music library lists **damaged songs** under **Issues**, with how much of each can still be read, so that you can replace them.
- The activity menu shows **one notice for all songs that could not be measured**, and one for failed jobs of the same kind.
- **MP3 songs inside a WAV file** play.

## 0.1.26 (2026-12-28)

- **Edit, Artwork** of an artist shows cut-outs, clear art, banners and wide pictures too, each with its source. See-through pictures stand on a chequered ground. Tick the backdrops that take turns on the artist's page. The new kinds appear with server 0.1.38.
- On artist pages a dark **logo** has a soft light behind it, and the cut-out figure never covers the text.
- When the **disks of a library do not answer**, Heya says so when you play something, instead of loading for ever. Administrators get a notice, and **Diagnostics** names the folder, since when, and when it is well again. It needs server 0.1.37.
- **Dashboard** and the page of a library in the administration open again when you come back to them in the same visit.
- The **full screen player** opens again for podcasts, which have no artist. It did not in 0.1.25.

## 0.1.25 (2026-12-28)

- **Artist pages** show more where there is more: the artist's logo in place of the name, a cut-out figure in front of the background, and backgrounds that change softly, also behind the full screen player. **Moods** play songs from your library that sound like them, and **Read more** opens the whole biography. The page names where its pictures and text come from.
- **Share** is in the menus of movies, series, seasons, episodes, albums and artists too. It copies the link to the title or to what it belongs to: for a song also its album and each artist, for an episode its season and series. The page behind the link shows the poster or a still, the trailer and where to watch. It needs server 0.1.37.
- **Trailers on Home:** a title in the banner whose trailer lies beside its files plays it after a few seconds, without sound. The trailer fades out when it ends, when you scroll and when you open anything. It waits while the computer runs on battery. This is on from the start now; **Play trailers** in the settings turns it off.
- The **thumbs** in the player stay with the song that you gave them to.

## 0.1.24 (2026-12-28)

- **Visualizers:** a heart on each small picture puts your favorites first in the row. The shuffle button beside the row brings another visualizer after every three songs, from your favorites when you have two or more. Only the pictures in sight move, so the computer stays cooler.
- **Matsuri:** people turn round over their front, and no longer get thin for a moment.
- Visualizers blend softly into each other when you change them, or when they change by themselves.
- New visualizer: **Lo-fi room**. A desk by the window on a rainy evening, with a cat on the sill. Its tail goes with the beat. It looks out, washes itself, falls asleep to calm music and stretches afterwards. A record player shows the cover of the song.
- **Night train:** the traveller has a new face and headphones, dreams at the window and now and then reads a page. The night has more light.

## 0.1.23 (2026-12-28)

- **Share a song:** the menu of a song and the player have **Share**, with **Copy link**. The link opens a page on heya.media where anybody can see the song, play its video and find it elsewhere. It needs the next server.
- New visualizer: **Neon drive**. A wet road through a city at night. The houses rise and light up with the sound, and the road bends with the melody. Before a drop the road goes into a tunnel, and it comes out on a bridge with the whole skyline.
- New visualizer: **Vinyl**. A record player seen from near, with the cover of the song on the label and the sleeve. The grooves show the waveform of the song, and the needle stands where the song is.
- New visualizer: **Main stage**. You stand in the crowd before a festival stage, with the cover of the song on its screens. Hands go up before the drop, then come flames and paper. In quiet songs phones light up.
- New visualizer: **Night train**. A seat by the window with a lamp, a cup and somebody who reads. Outside, sea, woods, villages and towns pass by, through a whole day in 25 minutes and through the seasons. At night the strong beats send shooting stars, and the windows twinkle with the high notes.
- **Deep sea:** the jellyfish swim like real ones. The soft bell closes with a push and opens again, they turn in curves, come near and go far, and their threads trail behind the way that they took.
- New visualizer: **Aurora**. Northern lights over a frozen lake with a cabin, wide and slow for a piano, with quick rays when more goes on. The ice shows them a second time. Now and then a fox trots by, an elk stands on the other shore, or a star falls.
- New visualizer: **Aquarium**. A shoal of neon fish turns on the beat, angelfish and fighters with long veils glide between the plants, and the drums send up bubbles. An eel lives in the small ruin and comes out only when the music is quiet.

## 0.1.22 (2026-12-28)

This version also brings what stands under 0.1.21, which was not published.

- **DJ mix:** a song that changes its speed sounds clean. The bass keeps its pitch, each drum hit stays one hit, and the song goes back to its own tempo over 32 beats.
- **The page of an artist** shows the albums and EPs that your library lacks, each with **Request**. It needs server 0.1.33.
- New visualizer: **Deep sea**. Jellyfish swim on the beat, light runs down their threads, and small lights in the water follow the melody. Over the evening you sink into the dark, and in a quiet part something very large passes by.
- **Matsuri:** the lanterns hang lower, on ropes that are tied to the posts between the stalls and to poles of bamboo.

## 0.1.21 (2026-12-28)

- **Matsuri** is one evening that goes on from song to song. The colors go over to the next cover within seconds. After about a quarter of an hour, the way leads through the gate into the next street, or the weather changes. The colors of **Starfield** change softly too.
- **Matsuri:** umbrellas are of oiled paper on ribs, and the lanterns shine through. People turn round at the stalls and no longer fade away. The moon glows, and smoke drifts over it.
- **Chapters of podcast episodes:** marks on the time line, and a button beside the speed with the list. Press a chapter to jump there. This also works on a phone. It needs server 0.1.34.
- **Request** albums too. Search for one, and choose **Search for titles to request** under the results. It needs server 0.1.33.

## 0.1.20 (2026-12-28)

- **Who is on screen** renews itself as soon as the server finds more. With the right to edit, press the pencil beside a person and choose who it really is.
- **Request** what your library lacks. The button is on a person's page, among the missing films of a collection, at a season that is missing as a whole, and under a search. It then says what became of it: requested, approved, downloading, in your library or declined. **Settings › Requests** has the whole list. An administrator connects HeyArr there, and chooses under **Users** who may request. It needs server 0.1.32.
- **Administration** warns when the last good backup of the server is older than two days. **Storage** shows its date and what to do. It needs server 0.1.32.

## 0.1.19 (2026-12-28)

- **Matsuri** looks finer: the signs carry real words, the fans are paper with ribs and a handle, and people wear a yukata with a sash and wide sleeves, each with a step of their own. Fireworks color the ground, the roofs and the people more strongly, and the moon stands behind them. A quiet part has more fireflies, more steam and fewer rockets.

## 0.1.18 (2026-12-28)

- New visualizer: **Matsuri**, a Japanese summer festival at night. People walk between the stalls under paper lanterns, and the music sets off the fireworks: they open on the beat, in the colors of the cover, and a drop fills the whole sky. Each song has a festival of its own. With less motion switched on in your system, it stays calm and without flashes.
- The **full-screen visualizer** shows only the picture. After a moment without a move, everything else goes, the pointer too. A new song shows its cover and title for a few seconds. A move brings back a thin row at the bottom and four small buttons at the top.
- Choose a visualizer from a row of small moving pictures: press **V** or the button at the top. The left and right arrows change it at once. **L** shows the lyrics over the picture and **Q** the queue. A double click enters or leaves full screen. MilkDrop's presets change with Shift and the arrows.

## 0.1.17 (2026-12-28)

- **Playing on a television:** Heya shows the device from the moment you choose it, with its name at the button in the top bar. A television that is still waking up gets more time, and if it does not start, you can try again with one press. The volume, **Play here** and **Stop** are behind the same button, also on a phone. The longer wait needs server 0.1.30.
- Heya on a **phone** has its own layout. A menu with every place in Heya slides in from the left, and the search is one tap away. The play bar at the bottom pulls up to the whole screen: the cover sets its colors, a swipe changes the song, and the wave seeks. Queue, lyrics and song information come as sheets.
- On a phone, menus, dialogs and filters are sheets from below. The main button of a title, album or artist takes the whole row. Hold a cover to see what you can do with it.
- The video player on a phone has big buttons in the middle. Tap twice at a side to jump 10 seconds.
- A book takes the whole screen of a phone, and a swipe turns the page. Swipe over the picture of a title for its other pictures.
- In **Administration**, a phone shows tables as cards.
- Add the browser client to the home screen of a phone, and it opens like an app, with an icon of its own.
- With the light theme, the links on a dark book page are easy to read.

## 0.1.16 (2026-12-27)

- **DJ mixing** works on a **Chromecast** too. The server mixes there, and it follows when you turn it on or off here. It needs server 0.1.27.

## 0.1.15 (2026-12-27)

- **Song information** has one size and three tabs: **Song**, **Playback** and **For nerds**. Everything stands side by side, so nothing scrolls or jumps, and it opens on the tab you used last. A line that is cut shows the whole text when the pointer rests on it.
- New in **Administration** › **Music analysis**: **Beats and tempo**. You see how many songs have their beats, how fast it goes, and why it waits. It needs server 0.1.26.
- On a **Chromecast**, a film or an episode keeps the version, sound and subtitles that you have here, and the bar has a button to change them there. Music has **Repeat** there. A speaker group says that it is one. It needs server 0.1.25.
- New in **Administration** › **Network** › **Server addresses**: **Chromecasts**. You see the ones that the apps found, add one by its address, choose which accounts may use it, or remove it. It needs server 0.1.25.
- New in **Administration** › **Network** › **Server addresses**: an address of its own for Chromecasts, for when nothing plays there. It needs server 0.1.25.
- A film can go to a Chromecast on servers without watch parties too: the button with the devices was missing there.

## 0.1.14 (2026-12-27)

- **DJ mixing** no longer finds the beats itself: the server measures them once for everybody. So the app needs up to 1 GB less memory, and songs that come over the network are mixed too. It needs server 0.1.22. Songs that the server has not reached yet follow each other as in **Automatic**.
- New in **Song information** › **Playback**: **For nerds**, a part that unfolds. It shows how one song follows the other and why not closer, the figures of a DJ mix while it runs, loudness, gain and level, where the sound comes from and its buffer, tempo and key, and where the sound of the song begins and ends. What is not measured is left out.
- New: play on a **Chromecast**, or on a television or speaker with one inside. Heya finds it in your network and lists it under **Play the queue on**, beside your other devices with Heya. In a film, the list is behind the party button. The server plays, so it goes on when you close the app. There is a short gap between songs for now. It needs server 0.1.23.

## 0.1.13 (2026-12-27)

- A new library is scanned as soon as you add it, and so is a new folder of a library.
- The voices of the radio host show **(F)** for female or **(M)** for male, and their accent, such as "British". It needs server 0.1.21.
- New in **Administration** › **Metadata**: **Recognize songs by sound**. You connect a free AcoustID account of your own with a link and a code, and the server then asks AcoustID itself. Without one, recognition by sound is off. Heya only looks songs up and submits nothing. It needs server 0.1.21.

## 0.1.12 (2026-12-27)

- Windows has an installer now: `Heya-<version>-windows-x86_64-setup.exe`. It needs no administrator rights, adds Heya to the start menu and to **Installed apps**, and keeps your settings when you remove the app, unless you choose to delete them. The zip stays as a portable copy.
- On Windows and Linux, one button in the top bar opens the menus **File**, **View**, **Playback**, **Go**, **Window** and **Help**, in place of a row of words. The name Heya is back beside the logo. The shortcuts work as before, and so do those for copying and pasting.
- On Windows and Linux, the small headings use the font JetBrains Mono, which comes with the app and looks as on the Mac.
- On Windows and Linux, the visualizer's list of presets no longer lies under the buttons of the window.
- The row **New releases** is gone from the start of Music. The page of that name stays in the sidebar.

## 0.1.11 (2026-12-27)

- New: **DJ mixing**, off at first, in the **Sound** panel under **Crossfade** when it is on **Automatic**. Songs with a steady beat and a near tempo are mixed on their beats: the next song takes the tempo of the present one, their basses change over in the middle, and it returns to its own tempo afterwards. Half and double tempo fit too. Other songs follow each other as before, and albums play without a gap. The app needs the songs on this device for it (**Settings** › **Playback**), and finds the beats itself.
- The **Sound** panel is smaller, and its controls take the color of the cover. The equalizer is a filled curve with handles that are easy to grab and say their decibels. **Crossfade** has three choices, **Automatic**, **Off** and **Seconds**, with one line about the chosen one. **Headphones** and **Volume leveling** show their value and unfold when you press them.
- The equalizer marks the right preset in every language.
- All panels of the player bar and the top bar share one look: the clear glass of **Song information**, with the same header and distances. In the player, their accents and those of the menus follow the cover.

## 0.1.10 (2026-12-27)

- The radio host sounds alive: it laughs, whispers and takes its time. You can pick any voice in **Settings › AI**, hear each one first, or type the name of one that Heya does not know. **Fits the character** goes back to the voice that suits the chosen character. It needs server 0.1.17.
- **Administration › AI** has a voice for each character of the radio host, for everybody who picks none. When the provider refuses a voice, the page says so in the provider's words, and which one speaks instead.
- A break of the radio host is made near the end of a song. One that you skip before that costs nothing.
- Songs flow into each other. **Crossfade** is now on **Automatic** when it was off: it leaves out the silence between two songs and starts the next one where both together are as loud as one. A fade at the end of a song runs under the next one, and hard endings follow without a gap. Albums in their order still play as they were made. Choose **Off** once more if you want no overlap at all. The server measures this from 0.1.17 on; the app also measures songs on this device itself.
- Albums in M4A play without a gap: the player leaves out the short filler that the encoder adds around each song.

## 0.1.9 (2026-12-27)

The new features need server 0.1.16.

- The radio host talks longer and livelier, over the beginning of the next song: a story, a fact about the artist, a joke. Choose a character in **Settings › AI**, such as Cheeky or Late night. Choose a town there too, and the host mentions its weather now and then. The music sinks and comes back more softly.
- Each voice of the radio host has a play button in **Settings › AI**. It says a few words in the chosen language and character, over your music as between two songs, also before you turn the host on.
- A song from a compilation names who performs it, not "Various Artists": in the queue, the player, lists, search, notifications, media keys and Discord. A remix on the album of who made it names the performer too. **Go to artist** opens the performer.
- **Administration › AI** lets you choose the model of each feature from what your provider offers, with prices and marks such as **Recommended** and **Cheapest**. **Test** tries a model before you save it and says what that cost. Heya also says when the provider ends a model you use. You can still type a name.
- The AI settings are split. **Administration › AI** has everything for the whole server: the provider, its key, the limit, the features, AI apps and who may use it. **Settings › AI** has only your own choices, on one page. When AI is off on the server, it says so and shows no switches, and an administrator gets a button to set it up.
- A radio plays a song once, without its copy on a compilation or another mix of it.
- The radio of an album or artist has its name in the queue. It was called **Song radio**.

## 0.1.8 (2026-12-27)

The new features need server 0.1.15, unless an entry names another version.

- Music has a page **Collections** with series of albums, such as Dream Dance Vol. 1 to 95. A series opens with all its covers in order, marks each year, and shows the missing volumes in their place. Play the whole series, a radio of it, one song of each album through the years, or only the years you choose.
- Several people can have one playlist. Choose **Share with people** in its menu, and let each person listen, or also change it. The playlist names who added a song. Anyone can leave, and only its owner can delete it for everybody.
- Two people can share a mix of what both play: **Mix with someone**, beside the mixes. It starts when both agree, and either can end it.
- **Ask Heya**, next to the search: questions about your movies, shows and music, with results you can open and play. It can suggest a playlist, which is saved only when you press Save. It also finds a movie or show from what you remember of it. Shows only while AI is on.
- **Tonight**, in Ask Heya: titles from your library that fit your time, your wish and who watches with you.
- **Previously on…**: a show that you left for two weeks tells its story up to the last episode you watched, and nothing after it. It is also in the menu of the show. Needs AI that may know what you watched.
- A radio host can speak a few words between two songs, every 5 to 8 songs or as often as you like. The voice is made by AI. The music keeps playing quietly under it, and never waits. It is off until you turn it on in Settings › AI, where you also choose the voice and the language. Needs AI.
- A playlist can get a cover that AI paints, from its name, its genres and a wish of your own. You see the picture first, and then keep it or not. Look in the menu of the playlist. Needs AI.
- **Fix it as best you can** can ask the AI about the titles that its rules leave. The AI suggests a match and says why, and you take each one or not. No file is renamed, and folders are never sent. Needs AI.
- Settings › AI holds the AI provider, its key, a limit in dollars for each month and a model for each task. AI is off until you turn it on. An administrator chooses in Users who may use it, and each person can turn it off, or keep what they played out of it.
- AI apps such as Claude Code can use Heya: search, make playlists and play music. Turn it on and connect an app in Settings › AI, in the tab Apps. Heya shows what to paste into it. A token can be read only.
- **Who is on screen?** While a movie or episode plays, a button lists the people in the picture, from left to right, and the others of the scene. Press one to open their page. The server looks through a title after somebody starts it. A library's settings can turn it off.
- Music has a page **New releases**: albums and EPs of the last 90 days, and those still to come, from the artists that you play or love. A check marks what is in your library. Singles are one press away, and the newest twelve are on the start page of Music.
- Music › Playlists › **Import** takes playlists from a file: the account data of Spotify, a Google Takeout with YouTube Music, CSV, or M3U. The app shows which songs it found before it makes anything. Missing songs keep their place, and join the playlist once their files are in your libraries.
- A smart playlist can draw its songs from your favorites, from what you have not heard for a while and from what is new to you, and change them on the days you choose.
- A mix says why a song is in it, such as another song it sounds like, and there is a mix for this time of day.
- **Do not learn from this**, in the menu of a song and of a playlist: its plays no longer shape the mixes. The history and statistics keep them.
- Administration › Clean up can delete unused data: Trickplay pictures, loudness and subtitles that Heya made for files that are gone. It says how many files and how much before you confirm. No media file is touched. Needs server 0.1.13.
- The player bar, the queue and the large player also show the name that people know, for a song whose title is in another script.
- Covers of playlists and mixes show sooner the first time. The app now asks for the sizes that the server has ready.
- The list "All matches" of a library shows its rows before the server has counted them.
- While something plays, the app no longer asks the server every five minutes whether it still may. The server says it by itself. Needs server 0.1.13.

## 0.1.7 (2026-12-27)

- The app speaks 21 more languages. It follows the language of your device, so it can change after this update. Settings › Appearance › **Language** changes it, and a button beside it goes back to English. A machine made the translations, so [corrections are welcome](docs/translations.md).
- Administration › Network has a tab **From outside** for everything about devices that are not at home. Nothing there is on until you choose it. Needs server 0.1.14.
  - **Domain and certificate:** Heya gets a certificate for your own domain from Let's Encrypt, or takes one of your own. It says what stands in the way, and in time when your own certificate ends.
  - **Reminder:** from 14 days before a certificate ends, the dashboard says that it was not renewed.
  - **Cloudflare:** with a token, Heya keeps your domain at your home when your address changes. It asks before it replaces a record.
  - **Secure connections:** you can require https from devices outside. At home, http always works.
  - **Router:** Heya can ask your router to open a port. It says what is missing first, and what to do when the router does not answer.
  - **Limits:** you can limit how many play outside and in which quality, for everybody or for one account. Heya can end a video that stays paused.
  - **Check from outside** follows the way to your domain step by step and says where it stops.
- Heya changes from http to the https address of your server by itself, once that address proves that it is the same server. The change waits until nothing plays. If the https address stops answering, Heya goes back to the address that you typed. Settings › Server names the address in use. Needs server 0.1.12.
- When you sign in for the first time or add a server, the app looks for Heya servers on your home network by itself. Choose one to fill in its address.
- Administration › Network says why devices do not find the server by themselves, such as in a container, and what to do instead. Needs server 0.1.14.
- **Play** waits up to 90 seconds for a busy server, not 15. The button that you pressed shows a ring until sound or picture comes, and what plays goes on meanwhile. The playbar comes with the first sound.
- Press the button again to cancel, or press another one to play that instead.
- If something cannot play, a message at the top of the window says why, with **Try again**.
- When the server ends a video that was paused for a long time, the app says so. Needs server 0.1.14.
- A song or album whose title is in another script, such as Japanese, also shows the name that you know it by. Needs server 0.1.14.
- **Dashboard** shows **Paused** for every app, also for the apps of Jellyfin. Needs server 0.1.14.
- The questions in Administration say what happens when you press the button: what stops, what goes and what stays.
- With an open connection to the server, Music and the matching pages read again only when something changed.
- The TV page opens with less work. The app built the row Coming up again for each row below it, and asked for its pictures up to eight times.
- Home asks for its banner at once, without waiting for the list of rows. When the library changes, Home reads only the rows that the change concerns.
- The keyboard stays on **Play** when a season reads itself again.
- In a small window a long word in the side menu stays whole. The number beside it gives way.
- On a phone the line below a title breaks between two facts, not inside one.
- On Home, the poster in the banner has the size and place that it has on the page of a movie or show. The logo, the text and Play stay where they are when you open the title.

## 0.1.6 (2026-12-27)

- **Server addresses**, beside Network, lists where devices reach the server, at home and outside. Add the address that you type in the app, and try whether a port of your router leads to the server. Needs server 0.1.12.
- **Music analysis** listens to up to 32 songs at once, and has a limit for the memory that they use. Type the numbers, or change them by one. Needs server 0.1.13.
- **Clean up** in Administration shows what Heya tidies every night, and does it now if you press a button: missing files, unused data, the database and the trash. It asks only when a disk may be away. The messages about missing files in a library are gone. Needs server 0.1.13.
- What you can press looks like it. Buttons stand a little above the page, rise under the pointer and sink when you press them, and the main button of a page glows softly. Fields and switches lie in the page, and menus and windows float above it.
- Posters and covers cast a shadow and rise under the pointer. The song that plays stands out in the queue.
- The buttons of a movie, show, album, artist, book or playlist take their color from its poster or cover.
- The labels of such a page follow the same color, and its big cover casts a soft light of it.
- Buttons and rows light up smoothly when you point at them.
- Pages of Administration and Settings ask the server less often. They keep an answer until the server says that something changed.
- The page of a mix shows the artist on its cover again, like the card.
- Administration talks in plain words: no more workers, queues, lookups and job numbers in its messages.
- **Analyze** for a music library says how many songs are left and what it is good for, with one switch for new songs.
- Song lists have fainter lines, and **Play** shows on the song that you point at.
- The playbar, the waveform and the queue take their color from the cover of what plays.
- The buttons for play, next and previous hold the colors of the cover, which swirl while you point at them. They dim while the music is paused.
- Each episode of a season has a card of its own, with **Play** on its picture. Episodes that you watched step back a little.
- The buttons to play next and to remove a song from the queue show when you point at the song.
- Home asks the server once for what you can continue, not twice, so it shows sooner.

## 0.1.5 (2026-12-26)

- Cards, covers and buttons have squircle corners, which ease into the edges as on app icons. **Rounded** and **Square** stay in the settings under **Appearance**, **Corners**.
- The Network page says whether the server sees you at home or outside. There you name your home networks and the reverse proxies that Heya may believe. Needs server 0.1.11.
- Sign a television in without typing a password. Apps such as Infuse and other Jellyfin apps show six digits: enter them in the settings under **Server**, **Allow a device**. Heya shows which device asks before you allow it. Needs server 0.1.11.
- Files that make no sense can go. Select them under **Metadata**, where they wait for a match, and press **Remove**: Heya shows every file and who used it, then moves them to a trash on the same disk. **Put back** under Libraries returns them. **Delete for good** there frees the room, after a list of the files and a second question. Heya never deletes them by itself. Needs server 0.1.11.
- While the server scans a large library, the app reads its pages again twice a minute at most, and no longer every two seconds.
- With server 0.1.10, the server sends what an open page shows as soon as it changes. While music or a video plays, its place, the listening time and what other devices see go out together over the open connection.
- Heya asks the server far less. An open page of the administration reads again when something changed or while work runs, and no longer every few seconds. Figures and statistics load when you open their page.
- The Plex import has names people look for: **Import watch state** and **Import playlists**, each with a **Preview** first. ListenBrainz and Last.fm have **Import listening history**. Searching the settings for "watched", "history" or "scrobbles" finds them.
- Clearer names in Settings: Color theme, Background picture, Volume leveling, Songs to load ahead, Updates, Refresh metadata and Unmatched files.
- Streaming is now four pages: Conversions, Hardware, Trickplay, and Skip intro/credits. Each says what it does and what happens now. Who is playing is on the Dashboard only.
- Diagnostics opens with an overview: health, load, jobs, disks, slow requests and faults, as graphs. System, Storage, Database, Traffic, Logs and the support report are tabs with the details. Network holds only the settings for how devices and other apps reach the server.
- The small pictures you see while you drag along the timeline are called **Trickplay** everywhere. Its page says how many lie beside your files, how many Heya made and how many are missing, with server 0.1.8.
- The two settings for skip buttons say what they do. **Find intros by comparing episodes** belongs to a library. **Look up intros and credits online** is one switch for the server, and Heya asks there first. Each leads to the other.
- The matching page of a library shows its items before it has counted them, with server 0.1.8.
- A long list of movies, shows or music shows its titles at once. Its count and letters follow a moment later, with server 0.1.8.
- A library folder leads with its path on the server. The network share is an extra address below it. **Watch folders** works for such a folder with server 0.1.8.
- After a restart, the song in the player goes on where it was, also past its middle. If the app was away for a moment only, such as for an update, the music goes on by itself.
- The Guest DJ is now called Autopilot. Its modes say what they do: More like this, Two extras, Smooth path, One more by them, Artist takeover and Same era. The button opens a panel above itself instead of a window.
- Artists, Albums and Songs take several filters at once: genre, years, audio format, and played or never played.
- A library can save its pictures and details beside the media. Both are off until you turn them on in its settings, and need a server that can do it.

## 0.1.4 (2026-12-26)

- The matching page can fix a library as best it can. It shows what it would do and why, starts after a yes, and takes everything back for 30 days.
- The one by one view plays 30 seconds of your files, and shows which songs of the suggested album you have, with their lengths.
- Each episode of a season has a check button. Press it to mark the episode as watched, and again to take it back.
- The Guest DJ has a button in the playbar, left of Shuffle, and a window to choose a DJ.
- The grid button of a rail shows all of its items below each other. It replaces the arrow that hid the rail.
- Right-click a song in the queue, or a playlist in the side menu, for its menu. Drag a song from the queue to a playlist to add it.
- Settings › Server keeps several servers signed in. Switch between them there, without signing out.
- Drag the inner edge of the side menu, or of the queue and lyrics panel, to change its width. A double click brings back the usual width.
- The top bar, side menu and playbar have no hard edges: their tint fades into the page, and rows fade out as they scroll toward them.
- When an NFO file and the names or tags disagree, the review shows what each of them says. For songs, one press keeps the matches of the whole album.
- One picture lies behind the whole app. It is sharp behind the header of Home, a title, an artist, an album, a playlist or a mix. Below the header it is blurred and quiet, and that border moves up as you scroll. **Background blur** and **Background strength** under Settings > Appearance say how much.
- The page stays still when the banner on Home changes from a movie to a series.
- **Go through them one by one** shows the matches that wait one after the other: the cover, folder and names of your files beside the suggestion, and one key to take it, skip it, search or leave it. **Fix the likely ones for me** takes all good guesses at once, after a look at the list. The **Issues** of a library start with both, and the long table is folded.
- The review of a match asks a question and offers the answers. An item with a match in doubt shows what the file name, the NFO file and Heya say beside each other, with **Keep this match** and **Choose another title**. An item without a match shows the best suggestion with its poster, and **Yes, this is it**. The counters above the list say what there is to do.
- Heya opens where you left it: the page, the player bar with your queue on every page if music played, the queue or lyrics beside it, and the side menu.
- **Check for updates…** is in the Heya menu on macOS, in the Help menu on Windows and Linux, and under Settings > This device.
- Music greets you with many more lines, by the time of day and the day of the week.
- An artist's page shows all albums, singles and EPs at once.
- Music's own search page is gone. The search at the top finds everything, now with your playlists.
- The side menu has a new look: icons on tiles, a glow behind the page you are on, and a line that holds a group's links together. Its rows stand closer together. In Music, the links of Library start closed, and each group stays open or closed as you leave it.
- Artists, Albums and Songs have the toolbar of Movies and TV: filter by genre, year or decade, choose the order, the size of the covers, and covers or a list. Songs also keep their table with columns. Each page remembers its own choices.
- With the queue open beside a page, the rows of a library stand as close together as without it, and the cards keep their size.
- **Streaming** in the administration explains that Heya measures only as many paths for video as it needs.

## 0.1.3 (2026-12-26)

- The drawn covers of playlists and mixes get their colors sooner. The app asks for all of a page in one request, and does not ask again for colors that it has. This needs a server of version 0.1.3.
- The app asks the server less often whether the playing song or film is still allowed. This needs a server of version 0.1.3 too.

## 0.1.2 (2026-12-26)

- Music plays in the browser, with the queue, crossfade, equalizer, visualizers and media keys. Audiobooks and podcasts play too. The server converts songs that a browser cannot read.
- The list of signed-in devices tells the browser from the app.
- The desktop app looks for new versions, loads them and opens them with the next start. **Settings** → **This device** shows the version and what is new, and turns this off. Packages from a Linux package system, Flatpak and AppImage name the new version instead. Version 0.1.2 still needs an installation by hand.
- The macOS download is now called `macos-aarch64`.
- A song that plays no longer makes the app read Home again every few seconds. Home reads only the rows that changed, and only while it is open.
- Adding or removing a library no longer sends the app back to Home or stops the music.
- **Streaming** in the administration says which path converts video now, and why.
- **Playing now** says "Plays from this device" for a song that the app had stored, not "0 B sent".
- A library folder shows the path on the server first when Heya reads it there, with the address of the share below.

## 0.1.1 (2026-12-26)

- A settings page that opens while the Heya window is covered no longer stays on "Loading".
- The Plex import counts the titles it has read without a total that keeps growing, and ends with a Done button.

## 0.1.0 (2026-12-26)

The first public version of the new Heya client.

### Installing

- The app needs a Heya server and an account on it.
- Packages for macOS, Windows and Linux: Flatpak, AppImage, deb, rpm and tar.gz.

### Watching

- The menus for sound, subtitles and version on a movie's page stay open when more facts about the file arrive.
- The next episode starts even when the server restarted during the one before. The player could stay at the end of the finished episode.
- A party takes up to 500 titles at once. It kept only the first 100 before and still said that all were added. What does not fit is named.
- The subtitle search says when your own or the server's downloads of the day are used up, and gives the wait in minutes or hours.
- When a film waits, the player asks the server after two seconds and says when the connection is lost. After a restart of the server the film goes on sooner.
- Movies, series and anime with details, people, collections, trailers, a calendar and missing episodes.
- A path such as TV › show › season stands above the title of movies, shows, seasons, episodes, artists and albums. Rest on a season or an album, or press its arrow, to go to another one. After scrolling, the path stays below the top bar with Play, watched, lists and more.
- The bar of a movie or an episode shows the version, sound and subtitles that Play will use.
- Search shows the best result large above the groups when one name clearly fits, also in the command palette. Return opens it. The group with the best hit comes first.
- Books, people, collections, lists, Settings and Administration show where you are too. A long page of Settings keeps the path under the top bar.
- An open menu stays open when a fuller answer from the server changes its rows.
- Subtitles have an outline in every player until you choose another style. The browser client had a box.
- Administration has a Metadata editor: each library as a tree, with a search and filters for what was changed by hand, waits for a match or has no picture.
- Editing a show, a season or an episode opens one window with the whole show as a tree: a click or the arrow keys go to another part, and Save and next goes on to the next episode. A change stays until you save it or undo it.
- Artwork shows one kind at a time, the best voted first, with filters for the language of the text. Files shows the name, folder, picture, sound and subtitles of every file.
- Heya has its own menus everywhere, in place of the system's. They open under the button at the chosen row, show codec, channels and what you watched, and a long one can be searched.
- Audio and Subtitles in the bar name every track of the file, so two of the same language stay apart, and the server keeps the one you choose.
- A season's page starts with its poster on the left and its episodes much higher.
- The bar of a movie or an episode is lower, and Audio, Subtitles, Video and Season open a menu there. A chosen language stays for the movie or the whole show.
- An episode's page shows the other episodes of its season, and its cast and guests.
- Collections across movies and TV in watching order, such as Star Wars and the Arrowverse, with a choice of order, split seasons and gaps for titles that are not in your library.
- The song that a radio station plays now, in the player and in the system's media controls.
- A page for every podcast, also before you follow it: cover, facts, a search in its episodes, Play and Play next.
- The Podcasts sidebar has My podcasts, New episodes, In progress, Discover and the categories.
- A podcast's page tells its website, its categories and when the server last read the feed.
- The server searches a podcast's episodes. New episodes and In progress list all of them,
  with a search and more pages.
- A podcast that you do not follow shows all its episodes, not only the latest ones.
- A podcast category shows your own shows of it above the most popular ones.
- The number of new podcast episodes stands at Podcasts in the top bar, and a note in the app
  says when one arrives. Home has a row of them. Settings can turn on a system notification,
  and a show's page can turn it off for that show.
- Radio names countries the usual way, such as United States and Russia. Find a country takes
  both names.
- Marking an episode in New episodes or In progress keeps the list where it was.
- The system's media controls name a podcast's show below the episode, and name a station once.
- Japanese lyrics can show in Romaji, with a translation below each line where there is one. Both are off until you turn them on in the lyrics menu.
- On a Mac with macOS 26 or later, the Mac can translate lyrics that come without a translation, and the text stays on your computer. If the language is not downloaded yet, the lyrics menu opens the settings where you download it, and the switch appears when it is there.
- The lyrics menu shows the other lyrics the server has for a song and hides wrong ones. A correction of the timing is now kept on the server, so it follows you to your other devices.
- With the large player open on lyrics, the side panel shows the queue instead of the same lyrics again.
- Lyrics fill word by word where they are timed by words, with a second singer on the other side and background voices smaller. Follow brings them back after you scroll, the offset moves in steps of 0.1 s, and the source is credited below.
- Settings has a page Import and export, with a card for ListenBrainz and one for Last.fm. They were on the Server page.
- Importing earlier plays says how many are not in your libraries while it runs, and what it added before it failed.
- A podcast's About column is as wide as a film's. It names the language and copies the feed
  address with a button. Only episodes of followed shows are marked new.
- While a station plays, the player bar shows the song as its title and the station below it,
  and the radio symbol when the station has no picture.
- The Radio sidebar leads to stations by country, genre and language, with your country first and a search among countries. A list can be sorted by plays, votes or name.
- A station that only has an http:// address can be added.
- An administrator can give a station in the directory another name that a search finds, from the station's menu.
  The same menu lists the other names and removes them.
- Pictures that could not load come by themselves when the server is back.
- Settings show Administration only to administrators, and an artist's text stays readable on a bright picture.
- Coming up lists later dates of a month after its near ones.
- Heya opens your library by itself when a server that did not answer is back.
- A click on the player's timeline or between its buttons no longer pauses the video, and a quick click on Back always goes back.
- A jump to the end of a video also works while the video still opens.
- The match review says beside each suggestion why the item waits.
- In Settings and Administration, Tab stops once per group of choices, and the arrow keys choose inside it.
- Fix match starts with the search, and one press uses a result. Rare actions are under Advanced.
- Administrators always find "Fix match" and "Refresh metadata" in the menu of a title.
- The next episode starts also after the server restarted.
- Very long names stay inside narrow pages of books, audiobooks, podcasts and stations.
- The password for a music app comes with a server address only when other devices can use it.
- When the connection is too slow for a video, the player says so and offers a lower quality.
- Music asks for each of its rows once, and Home loads again only when it opens. Both are quicker while an import runs.
- The search shows the title a person is known for.
- Genres show at once, the largest first, with a search, also in a library with thousands of them.
- Albums and songs in title order have letters to jump to, and the letters of a large library fit beside the list.
- All songs scrolls to any place at once, also with hundreds of thousands of songs.
- A song you choose also plays when another device changed the queue a moment before.
- Roulette spins again as soon as you change a filter, and the picture of the pick is there when the reel stops.
- The trailers and extras of a movie or show have arrows to move through them.
- Home loads once when you open it, not twice, and leaving Settings for another page no longer loads it in the background.
- The page of a library lists the files that a scan did not find, and marks them as missing after you confirm it.
- A page that waits for a slow server says so after ten seconds and offers to ask again.
- Movies, TV and Books show placeholders while they load. They stayed blank before, and also hid an error.
- Leaving a page cancels what it was still loading, so the next page does not wait behind it.
- On a server without a library, the owner sees "Add your first library" with the way to it, instead of advice to ask the server owner. Movies, TV, Books, Music and lists say the same for their kind.
- Roulette no longer says "Every title is started" when there are no titles.
- In a low window the big picture on Home and on a title's page takes less room, so its buttons show without scrolling.
- The buttons at the top of Music are no longer cut off in a window of medium width.
- Shift-click in All songs selects up to 1,000 songs in a row, also when you scrolled past some of them quickly.
- Select all stops at 10,000 songs. In All songs it tried to read the whole library.
- A page that failed because the server was away loads by itself a few seconds after the server is back.
- Search calls its usual order "Best match", which it is, and writes large numbers with a separator.
- Metadata lists the albums that Heya accepted by itself, with Undo for one or for all.
- Lists that you open below the matches stay open when the matches load again.
- Home and End lead to the first and the last title, artist, album or song of a library, wherever the focus is.
- A search in Credits shows the people with the most tracks first.
- An album's year stays readable beside a long artist name.
- Doubtful matches in Music start with the albums, then songs, then artists. Every row says why its suggestion fits, and a likely match is marked as one. Undo takes back a choice or a whole group while the page is open.
- Files, all matches, age ratings, the subtitle account and lookups stand folded on the Metadata page.
- A jump on the timeline of a 4K film is quicker on computers that cannot decode it in hardware. It can land a few seconds before the place.
- Such a film also resumes quicker, up to a few seconds before the saved place. The saved place stays until playback has passed it.
- A button's hint no longer covers the menu that the button opened.
- A page shows the new place after you close the player, and keeps a watched mark, also without live updates from the server.
- A video waits when the server or its files are away, says so, and goes on by itself. It shows when it still opens.
- An album with several editions shows them above its songs.
- Settings, Server makes a password for each music app, once an administrator lets Subsonic apps in.
- Settings has fewer entries: pages that belong together are tabs, and Activity holds all background jobs and schedules.
- Diagnostics names a metadata provider that is paused, says why, and when Heya asks it again.
- Heya can name a new song in a system notification while another app is in front. Turn it on in Settings, This device.
- The banner on Home can show what to watch tonight or albums, and can play local trailers. Trailers are off until you turn them on in Settings, Appearance, Home, and start without sound.
- Settings has a strength for the blurred backdrop and a height for the banner on Home.
- In the TV layout the arrow keys pass through the choices in Settings again.
- N plays the next episode when the player offers it.
- You can choose a second type of subtitles for files without your preferred one.
- A library can ignore NFO files and local pictures, and can stop making collections by itself.
- Administrators can choose the country whose age ratings titles show. A title's page names the country.
- A new server without accounts offers to create its administrator, with the one-time code from the server log.
- Administrators can let devices find the server on the home network. The sign-in page can look for such servers.
- The first play of a song starts sooner. A volume that arrives later fades in.
- Administration has a new Activity page: all background work in one list, with its progress, a button to pause, resume or start it, and one window for its hours, schedule and number of jobs.
- Administration shows libraries as cards with a picture that changes with each visit, their number of titles, size and scan progress, below the totals and free space of all. A library's settings open in a window over the cards.
- One window edits an account: its libraries by kind, all libraries at once with later ones included, the best quality it can stream, how many devices play at once, the administrator role and sign-in. It says why the only administrator keeps the role.
- Search all settings by name or by another word for them, above the list of settings pages.
- Administration and the server have groups of their own in Settings.
- An account can get or lose the rights to keep media on its devices, to correct titles and to see what others play. The app hides what the account may not do.
- Diagnostics shows what takes the space in the database.
- Administration has a System page: the server's computer with its processor and graphics, its load over an hour, a day, a week or a month, its jobs per hour, its disks and the restart.
- Search shows how many results each filter has.
- An album shows the printed track numbers and a heading for each disc, so a missing song leaves a gap.
- Logs has a chart of the lines over time, a filter for one part of the server and the most repeated messages. A bar opens its lines.
- A library names the files and folders that its last scan could not open.
- An account can have an age limit for movies and shows. Music, books and podcasts have no age rating, so the limit does not cover them.
- When an account already plays on as many devices as it may, the player says so. Music stays on its song.
- Diagnostics starts with the health of each part of the server. Bars show the slowest requests and database queries, and a table shows the processor and memory use of each process again.
- Logs show a message that repeats within a minute once, with how often it came. Open it to see each time.
- The charts in Administration have a scale and times, show pauses of the server as gaps, and read their exact values under the pointer or with the arrow keys.
- Resuming heavy background work asks first. The Dashboard no longer lists paused work as a problem.
- Next works while the first song still opens.
- A seek that lands late no longer counts the skipped part of a song as listened.
- Schedules, Storage and Metadata in Administration fit a narrow window.
- Administrators can let the server find the credits of the films in a movie library.
- Administrators can choose how many jobs of a queue run at once, rebuild a database index and reset the query statistics.
- Administrators can check the OpenSubtitles account in Metadata.
- The player's statistics can be copied.
- The search palette opens Coming up and Loved songs.
- Administrators can generate and copy a password for an account.
- A song that started with the server plays to its end, and can be moved through, after the server goes away.
- Without the server, Next names the reason when the next song is not on this device. Music waits after the last stored song and goes on when the server is back.
- Movies and TV start higher on the page, large counts in Music have separators, and an album's title no longer flashes in place of its cover while the cover loads.
- Requests in the server log start with their method, address and status instead of an ID.
- A long title is set smaller on its page, so the songs or episodes below stay in view.
- Season posters fill the row in a narrow window, and names in the music sidebar stay on one line.
- The next episode starts even when the server restarts at the end of one. Before, the finished episode started again.
- Suggestion rows no longer show how many titles were ranked, and an empty search no longer shows sorting.
- A faster review of uncertain matches: groups by kind and reason with counts for the whole library, many at once, and a key for every action.
- A video player with quality, subtitle and sound choices, skipped intros, statistics and picture previews.
- Styled anime subtitles keep their signs, karaoke, fonts and places when the server converts the video.
- An Audio button in the video player, with the language, codec, channels and commentary of each track. Your choice is remembered for the film or series.
- Plain text subtitles are bolder, with a stronger outline, and long lines break before the edge of the window.
- Space pauses and plays the video, also right after a click on the picture.

### Listening

- With the queue open beside the page, opening Home or a movie no longer moves the queue, and Return no longer starts a song from it.
- Remove from loved songs takes an album or a whole playlist out at once.
- A long episode description can be read in full: press the info button beside the episode.
- Next plays the song you just set with Play next, also right after an album started. It was skipped before.
- The top bar marks Music while Now playing shows a song, whatever page it covers.
- Adding a station from its page offers Retry when it fails.
- My sound can show a single year, opens faster over all time, and lists what you heard that is not in your library.
- Selecting all songs of a large list, and adding a large playlist to another, takes less time when the server has to look the songs up first.
- Music asks the server once for each of its rows. Before, a visit could ask up to nine times for the same row.
- The menu of a song's card on the Music library pages now has everything a song offers elsewhere: Like, Not for me and Song details.
- My sound opens on the last year, or on all time when the year is empty. A long time line names its years.
- Radio shows a station once under "Recently played", also when its stream address changed.
- The sound part rests while nothing plays, and uses less battery.
- Play in the menu of a playlist or artist card starts with the first songs at once. The queue reads the rest by itself.
- A radio station plays on when the window becomes narrow or wide.
- In a party, Compare also turns crossfeed off, and a changed volume leveling reaches the song that plays.
- Songs that the server has not measured yet are measured when they come up in your queue. The next song then starts at the right volume. A song that already plays keeps its volume to the end.
- Parties: listen and watch in time with other people on your server. Start one from the button in the top bar, invite people or send a link, and chat. Everybody can play, pause and choose what comes next. Your own queue comes back afterwards. Parties need the desktop app.
- Song titles get more room in lists on a phone and in narrow windows.
- New mixes are drawn in the background: the mixes of before stay until the new ones are ready, and the app says when they are.
- After going back a song, the queue marks the right song as playing. The song before stayed highlighted among the upcoming ones.
- Songs are called songs everywhere: in counts, menus and messages. “Track” stays for the number on an album and for audio and subtitle tracks.
- Album pages name a work only above its movements, not above each song.
- Lyrics translate on the Mac whichever kind of English, Portuguese or Chinese macOS has downloaded.
- Mix covers show their picture at once. Some stayed without it until the pointer was over them.
- A press on a mix opens it, with its songs, their length, Shuffle and Save as playlist. The round play button on the card plays it.
- Play on an artist starts with the popular songs right away, in the server's order, also for artists with many songs.
- The covers of mixes are made from the picture of the leading artist, in one of four styles and the mix's own colors. They move when the pointer rests on them.
- The queue and the lyrics beside a page stay as they are when you open another page: nothing loads again and the place in the list remains. The links of the sidebar keep their place too.
- An album with several editions has an Edition choice in the bar under its header. It names each by what sets it apart, such as Digital or Deluxe, and the songs, length, quality and Play follow it.
- An artist's albums, singles and EPs show as grids, and each can be folded. Similar artists is one row of artists in your library, mixed from the sound of their songs and from what listeners play, or one of the two. A popular song goes on with the artist's other songs.
- The equalizer button opens one pane for the sound: the curve, your headphones, crossfeed, bass boost, crossfade and even volume. The curve shows your equalizer, the headphones and both together. Hold Compare to hear the original. Settings shows the same controls.
- A song always starts at its beginning, from every button. Only the queue goes on where it was after you close and open the app.
- Play on an artist starts with the popular songs and goes on with the others in the order of their release.
- Music pages, a shared queue, playlists, smart lists, mixes, stations and journeys.
- Mixes, popular shows and popular stations show empty tiles while they load. Without mixes, their row is hidden.
- Lyrics, an equalizer, crossfade, loudness settings and visualizers, including MilkDrop presets.
- Radio stations and podcasts.
- Radio keeps the stations you played recently in your account, so every device shows them.
- Podcasts and Radio start with what is popular in your country, and with genres, categories and countries to choose from. Discover podcasts has a country choice.
- The player bar keeps Play in the middle of the window. On narrow windows its other buttons move into More.
- Messages no longer push the player bar up. A ring on Play shows that a song is opening, and a song that cannot play gives way to the next one.
- Music plays on when the server is away: the app keeps the playing song and the next five on this device. The player then shows "Offline", and your plays reach the server when it is back.
- Settings has the space for stored music, the number of songs to keep ready and the video and music quality under This device.
- Without a stored song, music waits when the server is away and goes on by itself, at the same place, when it is back. The player shows "Waiting for the server" meanwhile.

### Reading

- A comic with large pages turns them at once. Before, its page strip read every page at full size, and each turn could take seconds. On Windows and Linux the strip shows pictures for light pages only.
- Large comics open sooner. Long PDFs no longer take more and more memory while you turn pages and zoom.
- After you close a book, its page offers "Continue reading" at once. It kept saying "Read" until you opened the page again.
- Books, comics and audiobooks.

### Browsing

- After Return in the empty search field, the arrow keys go on from the field. They went to the top bar before.
- Home keeps its cards while its last rows arrive. An open menu stays open, the keyboard focus stays, and pictures do not load twice.
- The list menu and the New list window stay open while a movie's or a show's page is still loading.
- A failed Remove from Continue shows only the error, not also that the title was removed.
- An empty or too long list name is answered at once.
- The Collections page of Movies and TV starts by name. Heya keeps another order that you choose there.
- Titles in your own lists have the same card as elsewhere, with the resume bar and the full menu.
- The command palette knows every page of Settings and Music, such as History, Statistics, Moods and My sound.
- The desktop app opens with Home, Movies, TV and Music as you left them, and brings them up to date in the background. Signing out removes these pages.
- The dots of the banner no longer cover its buttons beside a pinned queue.
- A sidebar and a page come back at the exact place where a fast scroll ended.
- On a phone, a row's title keeps its width: the arrow beside it is gone where "See all" stands. All four tabs of a library fit.
- History shows a new play by itself. While the server tells what changed, the app asks it far less often.
- The app opens with the last Home, Movies, TV, Music and Books, and swaps in what is new. Needs a server that names age limits. Signing out removes these pages.
- TV opens with "Coming up" in its place, so the rows below no longer move. Music opens with its mixes.
- Home, Movies, TV, Books and Music show their first rows right after the click. The rows further down follow at once.
- File sizes count as in Finder: 1 GB is 1,000,000,000 bytes, on every page.
- Episodes read "S1 E2", bit rates "Mbit/s" or "kbit/s", and the mood "Melancholy" has one name everywhere.
- A page that you open again shows at once, and Heya brings it up to date behind it. The front pages of Movies, TV and Music load ahead after the start.
- Another look of a library, such as the list in place of posters, shows at once. It asked the server for the same titles again.
- When the server goes away in the middle of an answer, Heya says that it does not answer and tries again by itself. It showed "HTTP 200" before.
- The rows of Home stay in place while the banner is still loading. They jumped down when it came.
- "Add to list…" in the menu of a poster leaves out smart lists, which fill themselves.
- Less work for the server while you look around: Home loads again only when you open it, and the administration pages ask for their big counts less often.
- The command palette selects the best result, so that Enter opens it. It used to stay on "Search everything".
- Sliders, such as the volume, show when the keyboard controls them.
- A person's page names the source of the photo when that source asks for it.
- Collections can be sorted by size, name, date added or year. A collection shows its own picture and how long its titles take together.
- A search with very many results shows "500+", because the server stops counting there to answer sooner.
- Menu buttons show the focus ring when you reach them with the keyboard. The hint of the "…" button is short and no longer runs off the window.
- The app asks the server only for what changed in your lists, playlists and settings, which makes the regular check much lighter.
- After you open a page from a card or a link, Tab goes on in that page. It began at the top bar again.
- In Roulette, **Spin again** and **Not this one** stay side by side in a narrow window.
- Search shows only the filters that found something.
- Messages at the bottom of a page no longer cover the sidebar, and lyrics no longer show through them.
- Home loads its lower rows as you scroll toward them, so it opens with half as many requests to the server.
- Before the first letter, the search page now shows your own library: tiles by genre and radio country, movies and shows you have not watched, and music you have not heard for a while.
- A collection has a header like a movie: a picture that slowly passes through its titles, the years, what is here and watched, and a line with a mark for each title. Play goes on with the next one, and Surprise me picks one. Collections without viewing orders show their missing movies in place.
- The overview of collections has the poster size and the list view of a library, and remembers them.
- The command palette (⌘K, or Ctrl+K) also finds playlists, lists and single settings, acts on the song that plays and the title that is open, and leads to every result on the search page. Both remember the same recent finds.
- The search page opens on what you found last, with pictures. The best result has its own color, Play and Radio, and an artist's popular songs beside it. The arrow keys walk through the page. Return in an empty field no longer opens a title.
- A movie, series, artist or album opens at once with its picture and title, while the rest loads.
- A light cover no longer turns the dark window background gray.

- Open pages stay still while the server adds media. New titles show on the next page you open.
- Movies, shows, artists and albums have the same row of buttons. One list button covers My list and your other lists, and less common actions are in the … menu.
- Season posters have buttons to play, mark as watched and add to a list, and the same menu as other posters.
- A list opened in Movies or TV keeps the sidebar and shows all its titles.
- The sidebar of Movies and TV shows your lists and all collections.
- Libraries, lists and search results keep their place when you mark a title as watched.
- Movie and show pages no longer build their sections again after every mark, so menus and buttons stay open under the pointer.

### Settings and administration

- The dashboard shows who imports what right now. An import goes on after a restart of the server.
- A folder that another library already reads is refused with the name of that library. Libraries that share a folder from before say so.
- The import of earlier plays counts double reports and plays without a readable title or time.
- A library folder on a share can have a local path too. The folder says which of the two Heya reads, and why.
- Sign in to Plex and choose your server from a list. Heya connects by itself, and nobody types an address or a token.
- Bring what you watched and listened to in Plex: marks, places to resume from and plays. You see the numbers first and choose movies, episodes or songs. Nothing in Plex changes, and you can take the import back.
- After a Plex import, the page says that Heya looks for changes every hour.
- The Plex import says clearly when it has only looked at your playlists and nothing is imported yet. The Plex card offers that import again after you close the window, and shows at the end how many playlists and songs came in.
- Settings › Import and export holds everything about Plex and your own Last.fm profile. Administrators find the addresses of Plex servers there under Advanced, and can set up Last.fm there. The Last.fm API account of the server also moved from Users to Metadata.
- History shows where each play came from, filters by source, and jumps to a month or a year.
- In a browser, Administration › Metadata shows the matches that wait for a choice again.
- Titles, years, descriptions and pictures are corrected in one place, the metadata editor. The review of a match offers "Edit the details", which opens it.
- "Show more" under the files without a title also works past 200 files.
- Next in the metadata editor also works when you press it quickly. Jobs, runs and missing files show their last state at once when you come back to them.
- Administrators choose for each account whether it may show others what it plays, as in Discord.
- Administration › Metadata counts all lookups of the server: matched, waiting for a choice, without a match and failed. Before, it counted only the rows of a short list, so it could show zero while many needed a choice.
- Import playlists from Plex, in Settings › Import and export. An administrator adds the Plex server first, in Administration › Users. Writing changes back to Plex is prepared and still off.
- Administration › Metadata stores the OpenSubtitles account and sets how many subtitles each account may download in a day. Users has the right to download subtitles.
- Administrators choose which accounts may have lyrics translated, and set up DeepL or Google Translate under **Metadata › Lyrics translation**.
- A changed setting is saved by itself after the server was away. A setting that the server refuses no longer keeps the others from being saved.
- The pages of Administration have a colored icon each in the side menu.
- "Reduce transparency" in macOS makes Heya's panes solid as well.
- Discord can show what you play: the song, the episode or the station, and the time left. It is off until you turn it on under This device, each kind has its own switch, and Private mode hides it at once. It needs an application ID from Discord.
- Appearance has a Transparency slider for menus, dialogs and panes, from solid to clear. The default is a little clearer than before. It replaces Reduce transparency, and belongs to the device.
- Menus, dialogs, panes and the path under the top bar let the page behind them show, softly blurred. Reduce transparency in Appearance makes them solid.
- Light and dark themes with any accent color, a Home page to arrange, and a layout for the TV.
- Administration of libraries, matches, conversions, jobs, accounts, storage and logs.

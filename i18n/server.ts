// Texts that the server, or native code, writes in English and that never change. Pages show them with
// `fromServer`. A text that somebody typed stays as it is, unless it reads the same.
import { inside, later, plain, said, t } from ".";
import { month } from "./dates";
import type { Schema } from "../api/client";

const texts = [
  // Titles of rows and of the sections of a page.
  later("Continue"),
  later("Continue watching"),
  later("Continue reading"),
  later("Continue listening"),
  later("For you"),
  later("Suggested for you"),
  later("Recently added"),
  later("Recently added artists"),
  later("Recently added movies"),
  later("Recently added albums"),
  later("Recently released"),
  later("Top rated"),
  later("Top rated in your library"),
  later("Top unwatched"),
  later("TV shows"),
  later("On the bookshelf"),
  later("Collections"),
  later("Collection"),
  later("Saved"),
  later("Saved audiobooks"),
  later("Because you watched"),
  later("Latest releases"),
  later("Recently played"),
  later("On this day"),
  later("You haven't played in a while"),
  later("Most played"),
  later("Most played last month"),
  later("More by an artist you play"),
  later("More in a genre you play"),
  later("More from a label you play"),
  later("More books"),
  later("More audiobooks"),
  later("Episodes"),
  later("Specials"),
  later("Seasons"),
  later("Cast"),
  later("Extras"),
  later("More like this"),
  // Kinds and orders in a list.
  later("All"),
  later("Movies"),
  later("TV"),
  later("Shows"),
  later("Anime"),
  later("Music"),
  later("Artists"),
  later("Albums"),
  later("Songs"),
  later("Playlists"),
  later("Books"),
  later("Audiobooks"),
  later("People"),
  later("Browse"),
  later("TV and anime"),
  later("My list"),
  later("List order"),
  later("Year, newest"),
  later("Year, oldest"),
  later("Title A–Z"),
  later("Rating"),
  // The state of a series.
  later("Ended"),
  later("Returning Series"),
  later("Continuing"),
  later("Canceled"),
  later("In Production"),
  later("Planned"),
  later("Pilot"),
  later("Post Production"),
  later("Released"),
  later("Upcoming"),
  // Work behind the camera.
  later("Acting"),
  later("Directing"),
  later("Writing"),
  later("Production"),
  later("Sound", "work on a film"),
  later("Camera"),
  later("Editing"),
  later("Art"),
  later("Costume & Make-Up"),
  later("Visual Effects"),
  later("Lighting"),
  later("Crew"),
  later("Director"),
  later("Creator"),
  later("Writer"),
  later("Screenplay"),
  later("Novel"),
  later("Producer"),
  later("Executive Producer"),
  later("Editor"),
  later("Original Music Composer"),
  later("Director of Photography"),
  // How music sounds.
  later("Relaxed"),
  later("Happy"),
  later("Melancholy"),
  later("Aggressive"),
  later("Party", "a mood of music"),
  later("Acoustic"),
  later("Electronic"),
  later("Instrumental"),
  later("Under 100 BPM"),
  // Tracks and qualities.
  later("Automatic"),
  later("Original"),
  later("Off"),
  later("Forced"),
  later("Unknown"),
  later("Audio"),
  later("Subtitles"),
  later("External subtitles"),
  later("Mono"),
  later("Stereo"),
  // Languages.
  later("Arabic"),
  later("Basque"),
  later("Bengali"),
  later("Bulgarian"),
  later("Catalan"),
  later("Chinese"),
  later("Croatian"),
  later("Czech"),
  later("Danish"),
  later("Dutch"),
  later("English"),
  later("Estonian"),
  later("Filipino"),
  later("Finnish"),
  later("French"),
  later("Galician"),
  later("German"),
  later("Greek"),
  later("Hebrew"),
  later("Hindi"),
  later("Hungarian"),
  later("Icelandic"),
  later("Indonesian"),
  later("Italian"),
  later("Japanese"),
  later("Kannada"),
  later("Korean"),
  later("Latvian"),
  later("Lithuanian"),
  later("Macedonian"),
  later("Malay"),
  later("Malayalam"),
  later("Marathi"),
  later("Norwegian"),
  later("Norwegian Bokmål"),
  later("Norwegian Nynorsk"),
  later("Persian"),
  later("Polish"),
  later("Portuguese"),
  later("Romanian"),
  later("Russian"),
  later("Serbian"),
  later("Slovak"),
  later("Slovenian"),
  later("Spanish"),
  later("Swedish"),
  later("Tamil"),
  later("Telugu"),
  later("Thai"),
  later("Turkish"),
  later("Ukrainian"),
  later("Urdu"),
  later("Vietnamese"),
  later("Welsh"),
  // Music and lyrics.
  later("Album"),
  later("Single", "an album with one or a few songs"),
  later("Lyrics file"),
  later("In the song"),
  later("Own lyrics"),
  later("Website"),
  later("Similar sound"),
  later("Similar sound across sampled tracks"),
  // Mixes.
  later("Daily mix"),
  later("Loved mix"),
  later("Rediscover"),
  later("Discovery mix"),
  later("Wind down"),
  later("Party starters"),
  later("High voltage"),
  later("Blue hour"),
  later("Good mood"),
  later("Unplugged"),
  later("Not played yet"),
  later("Just added"),
  later("A bit of everything"),
  later("Music you play and tracks with a similar sound."),
  later("Tracks you love or gave a thumbs up, also by their album or artist."),
  later("Return to tracks you played at least 30 days ago."),
  later("Hear tracks near your taste that you have yet to play."),
  later("Songs you have missed by artists you play"),
  later("New to your library this month"),
  later("A new pick from all of your library"),
  // Sound models.
  later("Describes how a track sounds, for search by description"),
  later("Reads search descriptions"),
  later("Splits search descriptions into words"),
  later("Finds music styles and similar tracks"),
  later("Scores how danceable a track is"),
  later("Tells vocal tracks from instrumentals"),
  later("Scores an acoustic mood"),
  later("Scores an aggressive mood"),
  later("Scores an electronic mood"),
  later("Scores a happy mood"),
  later("Scores a party mood"),
  later("Scores a relaxed mood"),
  later("Scores a sad mood"),
  later("Scores a track feature"),
  // Why a file waits for a match.
  later("Heya could not tell what this file is from its name or tags."),
  later("The NFO file and the file or folder name say different things."),
  later("The NFO file could not be confirmed by the file or folder name."),
  later("A sidecar file could not be read."),
  later("No episode of the series has this air date."),
  later("The files of this item carry different titles."),
  later("No edition of this album has songs of these lengths."),
  later("Several records could fit, or the only one is not certain. Pick one."),
  later("The metadata service found nothing for this."),
  later("The suggestions expired. Search again."),
  later("The picked suggestion is no longer offered."),
  later("The record found disagrees with the IDs of the file."),
  later("The store record that the tags name has another length, so it is another recording."),
  later("The store record that the tags name has another recording code (ISRC)."),
  later("The store record that the tags name has another title."),
  later("The store record that the tags name credits another artist."),
  later("The series or artist above it has no match yet."),
  later("Metadata lookups are off for this library."),
  later("There is not enough to search for."),
  later("A lookup is waiting to run."),
  later("Matched."),
  later("The file changed while it was read."),
  later("The file could not be read as media."),
  later("The lookup did not finish. Retry it."),
  later("One suggestion agrees. Confirm it."),
  later("There is one suggestion, and not everything about it agrees."),
  later("Several artists have this name. Choose the one whose albums you know."),
  later("Several suggestions have this title."),
  later("None of the suggestions has exactly this title."),
  later("The search found nothing to choose from."),
  later("The suggestions are too old. Look it up again."),
  later("The MusicBrainz ID in the file names a recording that does not agree with it."),
  later("The album found under this name does not hold these songs."),
  later("The store's album is by another artist."),
  later("The store's album has another title."),
  later("Another album here is already matched to this record."),
  later("The name holds several artists, and no tag or credit confirms each of them."),
  later("The title is the same."),
  later("The title differs."),
  later("The artist is the same."),
  later("The artist differs."),
  later("The year is the same."),
  later("There is no year to compare."),
  later("The runtime is not known yet."),
  // Messages of the player and the reader inside the desktop app.
  later("PDF pages draw only in the macOS app."),
  later("CBR archives are not supported. Convert the file to CBZ."),
  later("The page is too large for the strip."),
  later("The reader stopped."),
  later("The book is closed."),
  later("The book has no chapters."),
  later("The book has no pages."),
  later("The page has no readable image."),
  later("The file is not a readable PDF."),
  later("The page could not be drawn."),
  later("The book has no package document."),
  later("The book has no reading order."),
  later("The chapter has no body."),
  later("The archive is damaged."),
  later("The file is not a ZIP archive."),
  later("ZIP64 archives are not supported."),
  later("The archive has no page images."),
  later("The stream ended early."),
  later("Stream interrupted"),
  later("The selected track is unavailable."),
  later("The selected subtitles could not load."),
  later("System default"),
];
/** By what the server sends, which has no hint. */
const fixed = new Map<string, string>(texts.map((key) => [plain(key), key]));

/** Sentences of the server with a value inside, for the places that get no separate value. */
const sentences = [
  later("The reader cannot open {format} files."),
  later("The document has no page {n}."),
  later("The comic has no page {n}."),
  later("The book has no chapter {n}."),
  later("Season {n}"),
  later("Episode {n}"),
  later("Chapter {n}"),
  later("Because you play a lot of {genre}"),
  later("There is plenty of {genre} in your library"),
  later("Because much of what you play sounds {word}"),
  later("Songs that sound {word}"),
  later("Because you play a lot from the {decade}s"),
  later("Music from the {decade}s in your library"),
  later("Because you play {name} a lot"),
  later("Built around {name} from your library"),
  later("Your {style} side"),
  later("The {style} corner"),
  later("Sounds like the {like} you play"),
  later("Songs from your library that sound like {like}"),
  later("The recording on “{album}” belongs to another song here, or this song refused it before."),
  later("Too few songs agree with “{album}” to trust its track list."),
  later("Waits until “{album}” had its lookup."),
  later("No provider knows “{album}”, so its songs stand alone."),
  later("The year is {theirs}, not {ours}."),
  later("The runtime agrees: {minutes} minutes."),
  later("The runtime is {minutes} minutes, the file is {local}."),
];
let readers: { text: string; names: string[]; reads: RegExp }[] | undefined;
const readersOf = () =>
  readers ??= sentences.map((text) => ({
    text,
    names: [...text.matchAll(/\{(\w+)\}/g)].map((place) => place[1]),
    reads: new RegExp(
      "^" + text.replace(/[.?()]/g, "\\$&").replace("{n}", "(\\d+)").replace(/\{\w+\}/g, "(.+)") +
        "$",
    ),
  }));

/** A fixed text of the server in the chosen language. Any other text comes back unchanged. */
export function fromServer<T extends string | null | undefined>(text: T): T | string {
  if (!text) return text;
  const key = fixed.get(text);
  if (key) return said(key);
  if (!/[ ]/.test(text)) return text;
  for (const { text: own, names, reads } of readersOf()) {
    const found = reads.exec(text);
    if (found) {
      return said(own, Object.fromEntries(names.map((name, i) => [name, found[i + 1]])));
    }
  }
  return text;
}

/** The title of a row, from its code and values where the server sends them. */
export function rowTitle(row: { title: string; title_say?: Schema["Say"] | null }): string {
  const say = row.title_say;
  if (!say) return fromServer(row.title);
  const of = (name: string) => String(say.values[name] ?? "");
  switch (say.code) {
    case "most_played_in_month":
      return t("Most played in {month}", { month: month(Number(say.values.month) - 1) });
    case "more_by_artist":
      return t("More by {artist}", { artist: of("artist") });
    case "more_in_genre":
      return t("More in {genre}", { genre: of("genre") });
    case "more_from_label":
      return t("More from {label}", { label: of("label") });
    case "because_watched":
      return t("Because you watched {title}", { title: of("title") });
    case "directed_by":
      return t("Directed by {name}", { name: of("name") });
    case "created_by":
      return t("Created by {name}", { name: of("name") });
    case "starring":
      return t("Starring {name}", { name: of("name") });
    case "more_genre":
      return t("More {genre}", { genre: of("genre") });
    case "more_from_person":
      return t("More from {name}", { name: of("name") });
    default:
      return row.title;
  }
}
/** The same title inside a sentence. A title that holds a name keeps its capitals. */
export const rowTitleInside = (row: Parameters<typeof rowTitle>[0]) =>
  row.title_say ? rowTitle(row) : inside(rowTitle(row));

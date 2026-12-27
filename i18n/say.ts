// Sentences of the server with values inside. It sends the English text and beside it a code with
// the values, and pages show them with the functions below. A code that this client does not know
// shows the English text.
import { later, plural, said, sentences, t } from ".";
import { fromServer } from "./server";
import type { Schema } from "../api/client";

type Say = Schema["Say"];

const texts: Record<string, string> = {
  // Mixes.
  genre_mix: later("{genre} mix"),
  artist_and_more: later("{artist} and more"),
  your_style: later("Your {style} side"),
  style_corner: later("The {style} corner"),
  genre_you_play: later("Because you play a lot of {genre}"),
  genre_in_library: later("There is plenty of {genre} in your library"),
  decade_you_play: later("Because you play a lot from the {decade}s"),
  decade_in_library: later("Music from the {decade}s in your library"),
  artist_you_play: later("Because you play {artist} a lot"),
  artist_in_library: later("Built around {artist} from your library"),
  genre_tonight: later("{genre} tonight"),
  genre_this_morning: later("{genre} this morning"),
  genre_this_afternoon: later("{genre} this afternoon"),
  genre_this_evening: later("{genre} this evening"),
  genre_at_this_time: later("Because you often play {genre} at this time of day"),
  // Why a song is in a mix.
  song_loved: later("You love this song"),
  song_liked: later("You gave it a thumbs up"),
  song_backed: later("You like the album or the artist"),
  song_played_often: later("You play it often"),
  song_played: later("You played it before"),
  song_this_time: later("You often play it at this time of day"),
  song_last_played: later("Last played in {year}"),
  song_not_heard_lately: later("You have not played it for a while"),
  song_like: later("Sounds like “{song}” by {artist}"),
  song_like_artist: later("Sounds like {artist}"),
  song_by_artist: later("By {artist}"),
  song_missed: later("You play {artist}, but never played this song"),
  song_just_added: later("New in your library"),
  song_genre: later("From the genre {genre}"),
  song_style: later("From the style {style}"),
  song_decade: later("From the {decade}s"),
  // A mix of two accounts.
  you_and_person: later("You and {person}"),
  songs_you_both_play: later("Songs that you and {person} play"),
  song_both_play: later("You and {person} both play it"),
  song_you_play: later("You play it"),
  song_from_person: later("{person} plays it"),
  // The name of a party, and who wrote down the lyrics.
  party_of: later("{name}'s party"),
  submitted_by: later("submitted by {name}"),
  // What a search by sound understood.
  tempo_between: later("{from}–{to} BPM"),
  tempo_from: later("{from}+ BPM"),
  tempo_to: later("up to {to} BPM"),
  // Why a title waits for a choice.
  suggestion_clear: later("One suggestion agrees. Confirm it."),
  suggestion_one: later("There is one suggestion, and not everything about it agrees."),
  suggestions_same_artist: later(
    "Several artists have this name. Choose the one whose albums you know.",
  ),
  suggestions_same_title: later("Several suggestions have this title."),
  suggestions_other_titles: later("None of the suggestions has exactly this title."),
  suggestions_none: later("The search found nothing to choose from."),
  suggestions_expired: later("The suggestions are too old. Look it up again."),
  song_tag_disagrees: later(
    "The MusicBrainz ID in the file names a recording that does not agree with it.",
  ),
  album_songs_differ: later("The album found under this name does not hold these songs."),
  album_store_artist_differs: later("The store's album is by another artist."),
  album_store_title_differs: later("The store's album has another title."),
  album_already_matched: later("Another album here is already matched to this record."),
  artist_several_names: later(
    "The name holds several artists, and no tag or credit confirms each of them.",
  ),
  no_edition_fits: later("No edition of this album has songs of these lengths."),
  song_not_listed: later(
    "“{album}” is matched, but it lists no song with this title and length.",
  ),
  song_listed_twice: later("“{album}” lists several recordings with this title and length."),
  song_other_version: later(
    "“{album}” lists it as another version, such as live or instrumental.",
  ),
  song_refused_or_taken: later(
    "The recording on “{album}” belongs to another song here, or this song refused it before.",
  ),
  song_album_doubtful: later("Too few songs agree with “{album}” to trust its track list."),
  song_album_queued: later("Waits until “{album}” had its lookup."),
  song_album_waits: later("“{album}” waits for a match too. Settle it first."),
  song_album_unknown: later("No provider knows “{album}”, so its songs stand alone."),
  album_of_singles: later(
    "{ours} songs here, {theirs} on the record: probably several singles in one album.",
  ),
  // What agrees with a suggestion, and what does not.
  title_same: later("The title is the same."),
  title_differs: later("The title differs."),
  artist_same: later("The artist is the same."),
  artist_differs: later("The artist differs."),
  year_same: later("The year is the same."),
  year_differs: later("The year is {theirs}, not {ours}."),
  year_unknown: later("There is no year to compare."),
  runtime_agrees: later("The runtime agrees: {minutes} minutes."),
  runtime_differs: later("The runtime is {theirs} minutes, the file is {ours}."),
  runtime_unknown: later("The runtime is not known yet."),
  // Why the server does not read a local folder.
  folder_unreadable: later("The folder cannot be read."),
  file_unreadable: later("A file cannot be read."),
  folder_silent: later("The folder does not answer."),
  files_differ: later(
    "Of {saved} saved files {same} are there unchanged and {different} are different.",
  ),
  // Why a job failed.
  file_changed: later("The file changed while it was read."),
  timed_out: later("It took too long, so the server stopped it."),
  no_video: later("The file has no video."),
  not_playable: later("The file cannot be played."),
  audio_unreadable: later("The audio cannot be read."),
  audio_too_short: later("The audio is shorter than half a second."),
};

const moodsYouPlay: Record<string, string> = {
  relaxed: later("Because much of what you play sounds relaxed"),
  party: later("Because much of what you play sounds made for a party"),
  aggressive: later("Because much of what you play sounds intense"),
  sad: later("Because much of what you play sounds melancholy"),
  happy: later("Because much of what you play sounds upbeat"),
  acoustic: later("Because much of what you play sounds acoustic"),
};
const moodsHere: Record<string, string> = {
  relaxed: later("Songs that sound relaxed"),
  party: later("Songs that sound made for a party"),
  aggressive: later("Songs that sound intense"),
  sad: later("Songs that sound melancholy"),
  happy: later("Songs that sound upbeat"),
  acoustic: later("Songs that sound acoustic"),
};
/** The words of a search by sound, small as in a list. */
const sounds: Record<string, string> = {
  relaxed: later("relaxed", "how music sounds"),
  happy: later("happy", "how music sounds"),
  sad: later("sad", "how music sounds"),
  aggressive: later("aggressive", "how music sounds"),
  acoustic: later("acoustic", "how music sounds"),
  electronic: later("electronic", "how music sounds"),
  party: later("party", "how music sounds"),
  danceability: later("danceability", "how music sounds"),
  voice: later("voice", "how music sounds"),
  instrumental: later("instrumental", "how music sounds"),
};

/** One coded text in the chosen language, or nothing for an unknown code. */
function told({ code, values }: Say): string | undefined {
  const of = (name: string) => String(values[name] ?? "");
  switch (code) {
    case "decade_mix": {
      const decade = Number(values.decade);
      return t("{decade}s mix", { decade: decade < 2000 ? decade % 100 : decade });
    }
    case "mood_you_play":
      return said(moodsYouPlay[of("mood")]);
    case "mood_in_library":
    case "song_mood":
      return said(moodsHere[of("mood")]);
    case "sounds_like_you_play":
      return values.second_artist
        ? t("Sounds like the {artist} and {second} you play", {
          artist: of("artist"),
          second: of("second_artist"),
        })
        : t("Sounds like the {artist} you play", { artist: of("artist") });
    case "sounds_like":
      return values.second_artist
        ? t("Songs from your library that sound like {artist} and {second}", {
          artist: of("artist"),
          second: of("second_artist"),
        })
        : t("Songs from your library that sound like {artist}", { artist: of("artist") });
    case "word":
      return of("word");
    case "key":
      return of("key");
    case "sound":
      return said(sounds[of("sound")]);
    case "artist_works_queued":
      return plural(
        Number(values.count),
        "{queued} of {n} song or album is still to be looked up. Their credits can settle this artist.",
        "{queued} of {n} songs and albums are still to be looked up. Their credits can settle this artist.",
        { queued: of("queued") },
      );
    case "closest_edition":
      return plural(
        Number(values.count),
        "The closest is “{title}”, {fitting} of {n} song fits.",
        "The closest is “{title}”, {fitting} of {n} songs fit.",
        { title: of("title"), fitting: of("fitting") },
      );
    case "best_suggestion":
      return values.artist
        ? t("The best suggestion is “{title}” by {artist}.", {
          title: of("title"),
          artist: of("artist"),
        })
        : t("The best suggestion is “{title}”.", { title: of("title") });
    case "same_title":
      return plural(
        Number(values.count),
        "{n} candidate has this title.",
        "{n} candidates have this title.",
      );
  }
  const text = texts[code];
  if (!text) return undefined;
  return said(text, code.startsWith("song_") ? { album: t("its album"), ...values } : values);
}

/** A text of the server by its code. Without a code it is `text`, as `fromServer` shows it. */
export function fromSay<T extends string | null | undefined>(
  say: Say | null | undefined,
  text: T,
): T | string {
  return (say && told(say)) || fromServer(text);
}
/** Several sentences, or the English text when one of them has no translation here. */
export function fromSays(says: readonly Say[] | undefined, text: string): string {
  const all = says?.map(told) ?? [];
  return all.length && all.every(Boolean) ? sentences(...all) : fromServer(text);
}
/** The parts of a list, such as what a search understood. */
export function partsFrom(says: readonly Say[] | undefined, text: string): string {
  const all = says?.map(told) ?? [];
  return all.length && all.every(Boolean) ? all.join(" · ") : fromServer(text);
}
/** Why a job failed, for the codes of the server. */
export const failure = (code: string) => told({ code, values: {} });

const joined = (parts: readonly (string | number)[]) =>
  parts.map(String).reduce((all, next) => t("{list} and {next}", { list: all, next }));

/** "episode 4", "episodes 4 and 5" or "season 2, episode 3". */
function place(season: number, home: number, episodes: number[]) {
  const numbers = joined(episodes);
  if (season === home) {
    return episodes.length > 1
      ? t("episodes {numbers}", { numbers })
      : t("episode {number}", { number: numbers });
  }
  return episodes.length > 1
    ? t("season {season}, episodes {numbers}", { season, numbers })
    : t("season {season}, episode {number}", { season, number: numbers });
}

/** Why a file seems to have the number of another episode. */
export function disagreement(d: Schema["Disagreement"]): string {
  const now = place(d.season, d.season, d.episodes);
  const id = d.id_says === "current"
    ? t("The ID says {episodes}.", { episodes: now })
    : d.id_says === "unconfirmed"
    ? t("The ID does not confirm it.")
    : "";
  if (!d.named.length) {
    return sentences(
      t(
        'The title in the video of {episodes} says "{title}", which does not point to one episode.',
        { episodes: now, title: d.video_title ?? "" },
      ),
      id,
    );
  }
  const values = {
    episodes: now,
    place: place(d.named[0].season, d.season, d.named.map((e) => e.number)),
    titles: joined(d.named.map((e) => `"${e.title}"`)),
  };
  const many = d.episodes.length > 1;
  if (d.evidence === "both") {
    return many
      ? t(
        "The title in the video and the ID both say that {episodes} are {place}, {titles}.",
        values,
      )
      : t(
        "The title in the video and the ID both say that {episodes} is {place}, {titles}.",
        values,
      );
  }
  if (d.evidence === "id") {
    return many
      ? t("Only the ID says that {episodes} are {place}, {titles}.", values)
      : t("Only the ID says that {episodes} is {place}, {titles}.", values);
  }
  return sentences(
    many
      ? t("The title in the video says that {episodes} are {place}, {titles}.", values)
      : t("The title in the video says that {episodes} is {place}, {titles}.", values),
    id,
  );
}

/** Why a season seems to be numbered wrong. */
export const seasonReason = (say: Schema["SeasonReason"]) =>
  say.disagreeing === 1 ? disagreement(say.example) : plural(
    say.files,
    "{wrong} of {n} file disagrees. For example: {example}",
    "{wrong} of {n} files disagree. For example: {example}",
    { wrong: say.disagreeing, example: disagreement(say.example) },
  );

/** What a finished scan did. */
export const scanned = (c: Schema["ScanCounts"]) =>
  [
    plural(c.files, "{n} file observed", "{n} files observed"),
    plural(c.awaiting, "{n} awaiting processing", "{n} awaiting processing"),
    c.folders_left &&
    plural(c.folders_left, "{n} folder left as it was", "{n} folders left as they were"),
    c.missing_held &&
    plural(
      c.missing_held,
      "{n} file not found and not marked",
      "{n} files not found and not marked",
    ),
    c.unread &&
    plural(
      c.unread,
      "{n} folder or file could not be read",
      "{n} folders or files could not be read",
    ),
    c.absent_folders &&
    plural(
      c.absent_folders,
      "{n} folder has media on the storage and none in the library",
      "{n} folders have media on the storage and none in the library",
    ),
  ].filter(Boolean).join(", ");

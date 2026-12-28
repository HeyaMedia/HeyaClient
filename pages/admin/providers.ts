/** The names of the services that Heya asks, by their ID on the server. */
const providers: Record<string, string> = {
  acoustid: "AcoustID",
  apple: "Apple Music",
  audiodb: "TheAudioDB",
  deezer: "Deezer",
  fanart: "Fanart.tv",
  itunes: "iTunes",
  lastfm: "Last.fm",
  listenbrainz: "ListenBrainz",
  musicbrainz: "MusicBrainz",
  omdb: "OMDb",
  tmdb: "TMDB",
  tvdb: "TVDB",
  tvmaze: "TVmaze",
};

export const providerName = (id: string) => providers[id.toLowerCase()] ?? id;

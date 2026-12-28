// The concerts on an artist's page: the coming ones, and the songs of the past ones.
import { cleanup, computed, openUrl, signal, Text, untracked, View } from "nsh";
import { hydrateAll } from "../../api/catalog";
import { sessionVersion } from "../../api/client";
import {
  artistConcerts,
  type Concert,
  concertKey,
  type Concerts,
  type ConcertSong,
} from "../../api/concerts";
import { ensureCountries, homeCountry } from "../../api/directory";
import { readPending } from "../../api/pending";
import { saveSongs, tell } from "../../components/Cards";
import { Button, Circle, Tap } from "../../components/Controls";
import { LinkChip, Section } from "../../components/Details";
import { Icon } from "../../components/Icon";
import { FilterBar } from "../../components/Layout";
import { TrackRow } from "../../components/Tracks";
import { countryName } from "../Discover";
import { later, plural, t } from "../../i18n";
import { clockTime, shortMonth } from "../../i18n/dates";
import { longDate, type Playable } from "../../library";
import { queueSourceForPage, start } from "../../store";
import { center, compact, ink, radius, rounding, row, type } from "../../theme";

const FEW = 5;
/** Four more questions at most, as the services answer slowly. */
const pauses = [2000, 4000, 6000, 10000];
const sides = (): string[] => [later("Coming", "concerts"), later("Past", "concerts")];

const joined = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join("  ·  ");
const placeOf = (one: Concert) =>
  [one.city, one.country && (countryName(one.country) ?? one.country)].filter(Boolean).join(", ");
const headOf = (one: Concert) => one.venue || one.title || one.city || longDate(one.day);
const hourOf = (one: Concert) => {
  const at = /^(\d\d):(\d\d)/.exec(one.local_time ?? "");
  const [y, m, d] = one.day.split("-").map(Number);
  return at ? clockTime(new Date(y, m - 1, d, Number(at[1]), Number(at[2]))) : "";
};
const changeOf = (one: Concert) =>
  one.status === "cancelled"
    ? t("Cancelled")
    : one.status === "postponed"
    ? t("Postponed")
    : one.status === "moved"
    ? t("New date")
    : "";

function Day(p: { of: Concert; off: boolean }) {
  const parts = () => p.of.day.split("-").map(Number);
  return (
    <View
      style={[center, {
        width: 54,
        height: 58,
        borderRadius: radius.art,
        backgroundColor: ink.surface,
        opacity: p.off ? 0.5 : 1,
      }]}
    >
      <Text style={[type.mono, { fontSize: 10.5, color: ink.muted }]}>
        {shortMonth(parts()[1] - 1)}
      </Text>
      <Text style={[type.title, { fontSize: 20 }]}>{String(parts()[2])}</Text>
    </View>
  );
}

function Lines(p: { of: Concert }) {
  const change = () => changeOf(p.of);
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
      <Text style={[type.title, { numberOfLines: compact() ? 2 : 1 }]}>{headOf(p.of)}</Text>
      <Text style={[type.meta, { numberOfLines: 1 }]}>
        {joined(placeOf(p.of), p.of.day.slice(0, 4), hourOf(p.of))}
      </Text>
      {change() || p.of.tour
        ? (
          <Text style={[type.meta, { numberOfLines: 1, color: ink.secondary }]}>
            {joined(change(), p.of.tour)}
          </Text>
        )
        : null}
    </View>
  );
}

function Outside(p: { of: Concert; source: string }) {
  return (
    <Circle
      id={"concert-link-" + concertKey(p.of)}
      icon="right"
      label={t("Open {name}", { name: p.source || headOf(p.of) })}
      press={() => void openUrl(p.of.url!)}
    />
  );
}

/** What was played, in order. A song that the library lacks stays in the list, gray. */
function SetList(p: { of: Concert; artist: string }) {
  const owned = signal<Map<string, Playable> | null>(null);
  const version = untracked(sessionVersion);
  const ids = untracked(() => [...new Set(p.of.songs.flatMap((one) => one.song ?? []))]);
  untracked(() =>
    void hydrateAll(ids).then((models) => {
      if (version !== untracked(sessionVersion)) return;
      const songs = models.flatMap((model) => model.tracksOn("results"));
      owned.set(new Map(songs.map((song) => [song.serverAudio!.id, song])));
    }).catch(() => {})
  );
  const mine = (one: ConcertSong) => one.song ? owned()?.get(one.song) : undefined;
  // The server leaves out a song that this account may not see. Its title stays away too.
  const lines = computed(() =>
    p.of.songs.map((song, at) => ({ song, at })).filter(({ song }) =>
      !song.song || !owned() || !!mine(song)
    )
  );
  const songs = computed(() => lines().flatMap(({ song }) => mine(song) ?? []));
  const lacking = computed(() => lines().filter(({ song }) => !song.song).length);
  const name = () => joined(p.of.city || p.of.venue || p.artist, longDate(p.of.day));
  const play = (at: number) =>
    start(songs(), at, true, { source: queueSourceForPage(p.artist + " · " + name()) });
  const about = (one: ConcertSong) =>
    joined(
      one.original_artist && t("Originally by {name}", { name: one.original_artist }),
      one.tape && t("From tape"),
      one.note,
    );
  return (
    <View testID="concert-set" style={{ gap: 10, paddingTop: 8, paddingBottom: 14 }}>
      {songs().length
        ? (
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            <Button small id="play-set" icon="play" label={t("Play")} press={() => play(0)} />
            <Button
              small
              quiet
              id="save-set"
              icon="plus"
              label={t("Save as playlist")}
              press={() => void saveSongs(name(), songs()).then((failed) => tell(failed))}
            />
          </View>
        )
        : null}
      {lacking()
        ? (
          <Text style={type.meta}>
            {plural(
              lacking(),
              "{n} song is not in your library and stays out of the playlist.",
              "{n} songs are not in your library and stay out of the playlist.",
            )}
          </Text>
        )
        : null}
      <View>
        <Each of={lines()} key={({ at }) => String(at)}>
          {(line, i) => (
            <View>
              {line().song.part && line().song.part !== lines()[i() - 1]?.song.part
                ? (
                  <Text style={[type.mono, { paddingTop: 14, paddingBottom: 6 }]}>
                    {line().song.part}
                  </Text>
                )
                : null}
              {mine(line().song)
                ? (
                  <TrackRow
                    number={i() + 1}
                    item={mine(line().song)!}
                    showArt
                    note={about(line().song) || undefined}
                    press={() =>
                      play(
                        lines().slice(0, i()).filter(({ song }) => mine(song)).length,
                      )}
                  />
                )
                : (
                  <View
                    accessible
                    accessibilityLabel={t("{title}, not in your library", {
                      title: line().song.title,
                    })}
                    style={[row, { gap: 14, minHeight: 48, paddingHorizontal: 10, opacity: 0.55 }]}
                  >
                    <Text style={[type.time, { width: 24, color: ink.muted, textAlign: "center" }]}>
                      {String(i() + 1)}
                    </Text>
                    <View style={{ width: 44 }} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[type.label, { numberOfLines: 1 }]}>{line().song.title}</Text>
                      {about(line().song)
                        ? (
                          <Text style={[type.meta, { numberOfLines: 1 }]}>
                            {about(line().song)}
                          </Text>
                        )
                        : null}
                    </View>
                  </View>
                )}
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

export function ArtistConcerts(p: { id: string; name: string }) {
  const answer = signal<Concerts | null>(null);
  const version = untracked(sessionVersion);
  // The page is complete without it: a server without the route or the keys shows none.
  cleanup(untracked(() =>
    readPending(
      () => artistConcerts(p.id),
      (next) => {
        if (version !== untracked(sessionVersion)) return;
        answer.set(next);
        if (next.coming.length + next.past.length) void ensureCountries();
      },
      undefined,
      pauses,
    )
  ));
  const picked = signal("");
  const open = signal("");
  const all = signal(false);
  const of = (side: string) => (side === sides()[0] ? answer()?.coming : answer()?.past) ?? [];
  const views = computed(() => sides().filter((side) => of(side).length));
  const some = computed(() => views().length > 0);
  const side = computed(() => views().includes(picked()) ? picked() : views()[0]);
  const list = computed(() => of(side()));
  const near = computed(() =>
    side() === sides()[0] ? list().filter((one) => one.country === homeCountry()) : []
  );
  const rest = computed(() => list().filter((one) => !near().includes(one)));
  const shown = computed(() =>
    all() ? [...near(), ...rest()] : (near().length ? near() : rest()).slice(0, FEW)
  );
  const nameOf = (one: Concert) =>
    answer()?.sources.find((source) => source.id === one.source)?.name ?? "";
  return (
    <>
      {some()
        ? (
          <Section
            mono
            title={t("Concerts")}
            note={near().length && !all() ? countryName(homeCountry()) ?? homeCountry() : undefined}
          >
            <View testID="concerts" style={{ gap: 8 }}>
              {views().length > 1
                ? (
                  <View style={{ marginHorizontal: -5 }}>
                    <FilterBar
                      items={views()}
                      active={side()}
                      choose={(next) => {
                        picked.set(next);
                        all.set(false);
                        open.set("");
                      }}
                    />
                  </View>
                )
                : null}
              <Each of={shown()} key={concertKey}>
                {(one) => {
                  const key = untracked(() => concertKey(one()));
                  const isOpen = computed(() => open() === key);
                  const played = computed(() => one().songs.length > 0);
                  const off = () => one().status === "cancelled";
                  return (
                    <View>
                      <View style={[row, { gap: 6 }]}>
                        {played()
                          ? (
                            <Tap
                              id={"concert-" + key}
                              label={joined(headOf(one()), placeOf(one()), longDate(one().day))}
                              selected={isOpen()}
                              press={() => open.set(isOpen() ? "" : key)}
                              style={[row, {
                                flex: 1,
                                minWidth: 0,
                                gap: 14,
                                padding: 6,
                                marginLeft: -6,
                                paddingRight: 14,
                                ...rounding.card,
                              }]}
                            >
                              <Day of={one()} off={off()} />
                              <Lines of={one()} />
                              <Text style={type.meta}>
                                {plural(one().songs.length, "{n} song", "{n} songs")}
                              </Text>
                              <View
                                style={{ transform: [{ rotate: isOpen() ? "180deg" : "0deg" }] }}
                              >
                                <Icon name="down" size={16} color={ink.muted} />
                              </View>
                            </Tap>
                          )
                          : (
                            <View
                              style={[row, { flex: 1, minWidth: 0, gap: 14, paddingVertical: 6 }]}
                            >
                              <Day of={one()} off={off()} />
                              <Lines of={one()} />
                            </View>
                          )}
                        {one().url ? <Outside of={one()} source={nameOf(one())} /> : null}
                      </View>
                      {isOpen() ? <SetList of={one()} artist={p.name} /> : null}
                    </View>
                  );
                }}
              </Each>
              {all() || shown().length < list().length
                ? (
                  <View style={{ alignItems: "flex-start" }}>
                    <Button
                      small
                      quiet
                      id="more-concerts"
                      label={all()
                        ? t("Show fewer")
                        : t("Show all {value}", { value: list().length })}
                      press={() => all.update((v) => !v)}
                    />
                  </View>
                )
                : null}
              <View style={[row, { gap: 8, flexWrap: "wrap", paddingTop: 6 }]}>
                <Text style={type.meta}>{t("Concerts from")}</Text>
                <Each of={answer()?.sources ?? []} key={(source) => source.id}>
                  {(source) => (
                    <>
                      {source().url
                        ? <LinkChip name={source().name} url={source().url!} />
                        : <Text style={type.meta}>{source().name}</Text>}
                    </>
                  )}
                </Each>
              </View>
            </View>
          </Section>
        )
        : null}
    </>
  );
}

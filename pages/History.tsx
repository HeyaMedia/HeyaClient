// Everything the account played, by day, newest first.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { hydrate } from "../api/catalog";
import { describe, sessionVersion } from "../api/client";
import { onRevision } from "../api/events";
import { clearPlays, type Play, type PlayKind, plays, removePlay } from "../api/plays";
import { ArtView, Button, Circle, Empty, Tap } from "../components/Controls";
import { FilterBar } from "../components/Layout";
import { openAlbum, openAudiobook, openSeason, openSection, openTitle } from "../store";
import { compact, ink, inset, radius, row, type } from "../theme";
import { confirmation, Field, More, outcome } from "./admin/parts";
import { spoken } from "./music/PlaylistHero";

const kinds: { id: PlayKind; name: string }[] = [
  { id: "all", name: "Everything" },
  { id: "video", name: "Movies and TV" },
  { id: "music", name: "Music" },
];
const pad = (n: number) => String(n).padStart(2, "0");
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Today", "Yesterday", "Friday, December 19", with the year once it is over. */
function dayName(time: string) {
  const d = new Date(time);
  const now = new Date();
  const same = (back: number) =>
    d.toDateString() ===
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).toDateString();
  if (same(0)) return "Today";
  if (same(1)) return "Yesterday";
  return weekdays[d.getDay()] + ", " + months[d.getMonth()] + " " + d.getDate() +
    (d.getFullYear() === now.getFullYear() ? "" : ", " + d.getFullYear());
}
const timeOf = (time: string) => {
  const d = new Date(time);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
};
const episodeOf = (p: Play) =>
  p.season == null || p.number == null ? "" : "S" + p.season + " E" + p.number;
const context = (p: Play) =>
  (p.series_title
    ? [p.series_title, episodeOf(p)]
    : p.kind === "track"
    ? [p.creator ?? p.artist_title, p.album_title]
    : [p.creator, { movie: "Movie", audiobook: "Audiobook" }[p.kind]])
    .filter(Boolean).join("  ·  ");
/** How much was heard or seen. */
const amount = (p: Play) =>
  p.completed
    ? "Finished"
    : p.played_ms < 60_000
    ? "Under a minute"
    : spoken(p.played_ms) + (p.duration_ms ? " of " + spoken(p.duration_ms) : "");

async function open(p: Play) {
  const id = p.album_id ?? p.series_id ?? p.item_id;
  if (!id) throw new Error("This song is not in your library.");
  const item = (await hydrate([id])).homeItem(id);
  if (item?.kind === "album") openAlbum(item.artist, item.album);
  else if (item?.kind === "audiobook") openAudiobook(item.book);
  else if (item?.kind !== "title") throw new Error("This item is no longer in your libraries.");
  else if ((item.title.kind === "tv" || item.title.kind === "anime") && p.season_id) {
    openSeason({
      ...item.title,
      seasons: [{ id: p.season_id, number: p.season ?? 0, episodes: [] }],
    }, 0);
  } else openTitle(item.title);
}

function Line(p: { play: Play; open: () => void; remove: () => void }) {
  const wide = () => p.play.kind === "episode";
  const square = () => p.play.kind === "track" || p.play.kind === "audiobook";
  const art = () => {
    const a = p.play.artwork;
    return (wide() ? a.still ?? a.backdrop : square() ? a.cover : a.poster) ?? undefined;
  };
  return (
    <View style={[row, { gap: 6 }]}>
      <Tap
        id={"play-" + p.play.id}
        label={["Open " + p.play.title, context(p.play), timeOf(p.play.started_at), amount(p.play)]
          .filter(Boolean).join(", ")}
        press={p.open}
        style={[row, {
          flex: 1,
          minWidth: 0,
          gap: 14,
          padding: 8,
          borderRadius: radius.button,
        }]}
      >
        <Text style={[type.time, { width: 44, color: ink.muted }]}>
          {timeOf(p.play.started_at)}
        </Text>
        <View style={{ width: 80, height: 50, alignItems: "center" }}>
          <View style={{ width: wide() ? 80 : square() ? 50 : 34, height: 50 }}>
            <ArtView
              src={art()}
              radius={5}
              fallbackIcon={square() ? "music" : wide() ? "tv" : "movie"}
            />
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={[type.label, { numberOfLines: 1 }]}>{p.play.title}</Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {compact() ? [context(p.play), amount(p.play)].join("  ·  ") : context(p.play)}
          </Text>
        </View>
        {compact() ? null : (
          <View style={{ width: 170, alignItems: "flex-end", gap: 3 }}>
            <Text style={[type.time, { color: p.play.completed ? ink.good : ink.secondary }]}>
              {amount(p.play)}
            </Text>
            <Text style={[type.meta, { fontSize: 12, color: ink.muted, numberOfLines: 1 }]}>
              {p.play.device ?? ""}
            </Text>
          </View>
        )}
      </Tap>
      <Circle
        id={"play-remove-" + p.play.id}
        label={"Remove " + p.play.title + " from your history"}
        icon="close"
        size={15}
        color={ink.muted}
        press={p.remove}
      />
    </View>
  );
}

// The choice holds while the app runs.
const kind = signal<PlayKind>("all");

export function HistoryPanel() {
  const text = signal("");
  const list = signal<Play[] | undefined>(undefined);
  const next = signal<string | undefined>(undefined);
  const busy = signal(false);
  const problem = signal("");
  const said = outcome();
  const confirm = confirmation();
  let turn = 0;
  let further = false;

  async function read(more: boolean) {
    const mine = ++turn;
    further = more;
    busy.set(true);
    problem.set("");
    try {
      const page = await plays(
        untracked(kind),
        untracked(text),
        more ? untracked(next) : undefined,
      );
      if (mine !== turn) return;
      list.set([...(more ? untracked(list) ?? [] : []), ...page.entries]);
      next.set(page.next ?? undefined);
    } catch (e) {
      if (mine === turn) problem.set(describe(e));
    } finally {
      if (mine === turn) busy.set(false);
    }
  }
  effect(() => {
    sessionVersion();
    kind();
    const wait = text() ? 300 : 0;
    const timer = setTimeout(() => void read(false), wait);
    return () => clearTimeout(timer);
  });

  // New plays show at once, unless older ones are being read further down.
  effect(() =>
    onRevision(({ history }) => {
      if (history && !further && !untracked(busy)) void read(false);
    })
  );

  const days = computed(() => {
    const found: { name: string; plays: Play[] }[] = [];
    for (const play of list() ?? []) {
      const name = dayName(play.started_at);
      if (found.at(-1)?.name === name) found.at(-1)!.plays.push(play);
      else found.push({ name, plays: [play] });
    }
    return found;
  });
  async function remove(play: Play) {
    try {
      await removePlay(play.id);
      list.set((untracked(list) ?? []).filter((x) => x.id !== play.id));
    } catch (e) {
      said.say("Could not remove it. " + describe(e), "poor");
    }
  }

  return (
    <View testID="history" style={{ paddingHorizontal: inset(), gap: 22, maxWidth: 1040 }}>
      <View style={[row, { gap: 12, flexWrap: "wrap", alignItems: "flex-end" }]}>
        <FilterBar
          items={kinds.map((k) => k.name)}
          keys={kinds.map((k) => k.id)}
          active={kind()}
          choose={(id) => kind.set(id as PlayKind)}
        />
        <Field
          id="history-search"
          label="Find"
          placeholder="Title, series, artist or album"
          value={text()}
          change={text.set}
        />
        <Button
          quiet
          id="history-clear"
          label="Clear history"
          disabled={!list()?.length}
          press={() =>
            confirm.ask({
              title: "Clear your history",
              text: "This removes every play on record for your account, and the statistics made " +
                "from them. Watched marks and resume positions stay, and so do listens already sent to ListenBrainz or Last.fm. This cannot be undone.",
              action: "Clear history",
              run: async () => {
                await clearPlays();
                await read(false);
                said.say("Your history is empty.");
              },
            })}
        />
      </View>
      {said.view("history-outcome")}
      {problem()
        ? (
          <Empty
            title="Could not read your history"
            text={problem()}
            action="Try again"
            press={() => void read(false)}
          />
        )
        : list() && !list()!.length
        ? (text()
          ? <Text style={type.body}>{"Nothing you played matches “" + text() + "”."}</Text>
          : (
            <Empty
              title="Nothing here yet"
              text="What you watch and listen to is listed here."
              action="Go to Home"
              press={() => openSection("Home", "")}
            />
          ))
        : null}
      <Each of={problem() ? [] : days()} key={(d) => d.name}>
        {(day) => (
          <View style={{ gap: 4 }}>
            <Text
              role="header"
              style={[type.mono, {
                color: ink.secondary,
                paddingBottom: 8,
                borderBottomWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              {day().name.toUpperCase()}
            </Text>
            <Each of={day().plays} key={(play) => play.id}>
              {(play) => (
                <Line
                  play={play()}
                  open={() =>
                    void open(play()).catch((e) =>
                      said.say("Could not open " + play().title + ". " + describe(e), "poor")
                    )}
                  remove={() => void remove(play())}
                />
              )}
            </Each>
          </View>
        )}
      </Each>
      {list()?.length && !problem()
        ? (
          <More
            id="history-more"
            more={!!next()}
            busy={busy()}
            press={() => void read(true)}
          />
        )
        : null}
      {confirm.view()}
    </View>
  );
}

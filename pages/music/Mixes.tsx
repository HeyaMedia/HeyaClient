// The mixes of the day: reading them, their covers, their rail and the page of one.
import { computed, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { alsoAhead, artists, hydrate } from "../../api/catalog";
import {
  describe,
  failure,
  fixtures,
  request,
  type Schema,
  sessionVersion,
} from "../../api/client";
import { activeAudio, findMusic, similar as sonicNeighbors } from "../../api/music";
import { addToQueue } from "../../components/Cards";
import { Button } from "../../components/Controls";
import { Heading, Page, Rail } from "../../components/Layout";
import { mixLooks } from "../../components/MixArt";
import { notify } from "../../components/Toast";
import { TrackRow } from "../../components/Tracks";
import { type Playable } from "../../library";
import { openSection, queueSourceForPage, start } from "../../store";
import { compact, ink, inset, mainWidth, radius, row, type } from "../../theme";
import { count } from "./Cards";
import { forgetMixSongs, MixCard, type MixEntry, MixPage, serverMix } from "./Mix";
import { artistTracks, shuffle, tracksOf } from "./play";

/** A mix the server keeps for this account (GET /v1/music/mixes). */
export const serverMixes = signal<Schema["MixOption"][]>([]);

const mixesLoading = signal(false);

/** Why the mixes could not be read. */
const mixesProblem = signal("");

let mixesFor = -1;

/** The server draws a new set. The list holds the mixes of before until it is ready. */
const drawing = signal(false);

let nextLook: ReturnType<typeof setTimeout> | undefined;

/** Shows the server's list, and reads it again until a new set is drawn. */
function takeMixes(list: Schema["MixOption"][], version: number, drawn?: () => void) {
  // A mix without enough music only says so while there is little else.
  const show = (all: Schema["MixOption"][]) => {
    const ready = all.filter((m) => m.available);
    const next = (ready.length >= 4 ? ready : all).map((m) => ({ ...m, drawing: false }));
    // The cards stay as they are while nothing changed.
    if (JSON.stringify(next) !== JSON.stringify(untracked(serverMixes))) serverMixes.set(next);
  };
  clearTimeout(nextLook);
  nextLook = undefined;
  show(list);
  const busy = (all: Schema["MixOption"][]) => all.some((m) => m.drawing);
  drawing.set(busy(list));
  if (!busy(list)) return drawn?.();
  const until = Date.now() + 120_000;
  const look = async () => {
    const now = await request("GET", "/v1/music/mixes").catch(() => undefined);
    if (untracked(sessionVersion) !== version) return;
    if ((!now || busy(now)) && Date.now() < until) {
      if (now) show(now);
      nextLook = setTimeout(look, 3000);
      return;
    }
    nextLook = undefined;
    forgetMixSongs();
    if (now) show(now);
    drawing.set(false);
    drawn?.();
  };
  nextLook = setTimeout(look, 3000);
}

export function loadMixes() {
  const version = untracked(sessionVersion);
  // Made mixes change daily or weekly, also while the app stays open.
  const over = untracked(serverMixes).some((m) =>
    m.expires_at && Date.parse(m.expires_at) < Date.now()
  );
  if (mixesFor === version && (!over || nextLook)) return;
  if (mixesFor !== version) {
    clearTimeout(nextLook);
    nextLook = undefined;
    drawing.set(false);
    serverMixes.set([]);
  }
  mixesFor = version;
  mixesLoading.set(true);
  mixesProblem.set("");
  void request("GET", "/v1/music/mixes")
    .then((list) => {
      if (untracked(sessionVersion) === version) takeMixes(list, version);
    })
    .catch((e) => {
      if (untracked(sessionVersion) !== version) return;
      mixesFor = -1;
      mixesProblem.set(describe(e));
    })
    .finally(() => {
      if (untracked(sessionVersion) === version) mixesLoading.set(false);
    });
}
alsoAhead(["music"], loadMixes);

/** Asks for new mixes now. The server allows it once a minute, and draws them on its own. */
async function newMixes() {
  if (untracked(drawing)) return;
  const version = untracked(sessionVersion);
  const before = untracked(serverMixes);
  drawing.set(true);
  try {
    const list = await request("POST", "/v1/music/mixes/refresh");
    if (untracked(sessionVersion) !== version) return;
    forgetMixSongs();
    takeMixes(list, version, () => {
      if (untracked(serverMixes) !== before) notify("Your mixes are new.");
      else notify("The server made no new mixes. Try again later.", { tone: "poor" });
    });
  } catch (e) {
    if (untracked(sessionVersion) !== version) return;
    drawing.set(false);
    notify(
      failure(e).status === 429
        ? "Your mixes were just made. Try again in a minute."
        : "Could not make new mixes. " + describe(e),
      { tone: "poor" },
    );
  }
}

/** Nothing to show yet: the list is on its way, or the first set is being drawn. */
const mixesAwaited = computed(() =>
  !fixtures() && (mixesLoading() || drawing() && !serverMixes().some((m) => m.available))
);

// Mixes name sample artists, so a server library has none until the
// server reports its own.
export const mixes = computed(() =>
  [
    ["Tokyo nights", "ado", "9lana"],
    ["After hours", "pink-floyd", "the-beatles"],
    ["Pop replay", "taylor-swift", "ado"],
    ["West Coast", "snoop-dogg"],
    ["Back in time", "the-beatles", "pink-floyd"],
    ["New voices", "9lana", "ado"],
  ].flatMap(([name, ...ids]) => {
    const members = ids.flatMap((id) => artists().find((a) => a.id === id) ?? []);
    const items = members.flatMap((a) => artistTracks(a).slice(0, 6));
    return members.length === ids.length && items.length
      ? [{ name, members, items, cover: items[0].image }]
      : [];
  })
);

/** The mixes that show, from the server or the sample library. */
const mixEntries = computed((): MixEntry[] =>
  fixtures()
    ? mixes().map((mix) => ({
      id: mix.name,
      title: mix.name,
      eyebrow: "Mix",
      about: mix.members.map((a) => a.title).join(", "),
      available: true,
      picture: mix.members[0].portrait,
      backdrop: mix.members[0].backdrop,
      covers: mix.members.flatMap((artist) =>
        artist.albums.slice(0, 2).flatMap((album) => album.cover ?? [])
      ),
      songs: () => Promise.resolve(mix.items),
    }))
    : serverMixes().map(serverMix)
);

const mixesLooks = computed(() => mixLooks(mixEntries().map((m) => m.id)));

const mixLook = (id: string) => mixesLooks().get(id) ?? { style: 0, palette: 0 };

export const mixCount = () => (fixtures() ? mixes().length : serverMixes().length);

export function DiscoverMusic() {
  const query = signal("");
  const loading = signal(false);
  const result = signal<Playable[]>([]);
  const reason = signal("");
  const track = () => activeAudio()?.item.kind === "track" ? activeAudio()!.item.id : undefined;
  let turn = 0;
  async function search(seed?: string) {
    const text = query().trim();
    if (!seed && !text) return;
    const version = sessionVersion();
    const token = ++turn;
    const current = () => version === sessionVersion() && token === turn;
    loading.set(true);
    result.set([]);
    reason.set("");
    try {
      let items: Playable[];
      let explanation: string;
      if (fixtures()) {
        const words = text.toLowerCase().split(/\s+/);
        items = artists().filter((artist) =>
          words.every((word) => artist.genres.some((genre) => genre.toLowerCase().includes(word)))
        )
          .flatMap(artistTracks).slice(0, 30);
        explanation = "Sample genres · " + text;
      } else {
        const matches = seed ? await sonicNeighbors(seed) : undefined;
        if (!current()) return;
        const response = matches
          ? {
            ids: matches.map((m) => m.id),
            reason: matches[0]?.reason ?? "Similar sound",
            approximate: matches[0]?.approximate,
          }
          : await findMusic(text);
        if (!current()) return;
        items = response.ids.length ? tracksOf(await hydrate(response.ids)) : [];
        explanation = response.reason +
          (response.approximate === true
            ? " · Approximate matches"
            : response.approximate === false
            ? " · Exact search"
            : "");
      }
      if (!current()) return;
      result.set(items);
      reason.set(items.length ? explanation : "No matches. Try a broader style or mood.");
    } catch (e) {
      if (current()) {
        reason.set(
          seed ? "No similar songs available right now." : "Could not find songs. " + describe(e),
        );
      }
    } finally {
      if (current()) loading.set(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 22 : 30, gap: 10 }}>
      <View style={[row, { minHeight: 34, gap: 10 }]}>
        <Heading title="Find a sound" mono />
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
      </View>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Input
          accessibilityLabel="Find music by sound"
          value={query()}
          onChange={(e) => {
            ++turn;
            loading.set(false);
            result.set([]);
            reason.set("");
            query.set(e.value);
          }}
          onSubmit={() => void search()}
          placeholder={fixtures() ? "Search sample genres" : "Calm jazz under 100 BPM in A minor"}
          style={{
            minWidth: 180,
            flex: 1,
            height: 44,
            color: ink.text,
            paddingHorizontal: 12,
            backgroundColor: ink.raised,
            borderRadius: radius.card,
          }}
        />
        <Button
          small
          label={loading() ? "Finding…" : "Find songs"}
          disabled={loading() || !query().trim()}
          press={() => void search()}
        />
        {track()
          ? (
            <Button
              small
              quiet
              label="Similar to now playing"
              disabled={loading()}
              press={() => void search(track())}
            />
          )
          : null}
      </View>
      {reason() ? <Text style={type.meta}>{reason()}</Text> : null}
      {result().length
        ? (
          <>
            <View style={[row, { gap: 8 }]}>
              <Button
                primary
                small
                icon="play"
                label={"Play " + count(result().length, "song")}
                press={() =>
                  start(result(), 0, true, { source: queueSourceForPage("Find a sound") })}
              />
              <Button small icon="queue" label="Add to queue" press={() => addToQueue(result())} />
            </View>
            <Each of={result().slice(0, 5)} key={(item) => item.id}>
              {(item, index) => (
                <TrackRow
                  number={index() + 1}
                  item={item()}
                  showArt
                  press={() =>
                    start(result(), index(), true, { source: queueSourceForPage("Find a sound") })}
                />
              )}
            </Each>
          </>
        )
        : null}
    </View>
  );
}

// Home shows the mixes. Stations adds Find a sound below them.
export function Mixes(p: { discover?: boolean }) {
  return (
    // Native Shell loses the first change inside a component that is a branch at the
    // root of a fragment, so a view holds the branches.
    <View>
      <MixRow />
      {p.discover ? <DiscoverMusic /> : null}
    </View>
  );
}

const mixWidth =
  () => (compact() ? 172 : Math.min(217, Math.max(172, (mainWidth() - inset() * 2) / 4.8)));

// Each mix shows the covers of the albums it draws on, as Hibiki shows them.
export function MixRow() {
  // Without mixes there is no row, only while they load.
  const shown = computed(() => mixesAwaited() || mixEntries().length > 0);
  return <View>{shown() ? <MixRail /> : null}</View>;
}

function MixRail() {
  return (
    <Rail
      foldable
      mono
      note={fixtures() ? "rotates daily" : undefined}
      title="Mixes for you"
      id="mixes"
      items={mixesAwaited() && !serverMixes().some((m) => m.available) ? [] : mixEntries()}
      waiting={mixesAwaited()}
      keyOf={(m) => m.id}
      extra={fixtures() ? undefined : (
        <Button
          small
          quiet
          id="new-mixes"
          icon="restart"
          label={drawing() ? "Making…" : "New mixes"}
          disabled={drawing()}
          press={() => void newMixes()}
        />
      )}
      more={() => openSection("Music", "Stations")}
      itemWidth={mixWidth()}
      cell={(mix) => <MixCard mix={mix} look={mixLook(mix.id)} />}
    />
  );
}

/** The page of a mix by its ID, also after a restart, when the mixes are still on their way. */
export function MixAt(p: { id: string }) {
  const mix = () => mixEntries().find((m) => m.id === p.id);
  const found = computed(() => !!mix());
  const waiting = computed(() => !fixtures() && (mixesLoading() || drawing()));
  const failed = computed(() => !!mixesProblem());
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {found() ? <MixPage mix={mix()!} look={mixLook(p.id)} shuffle={shuffle} /> : (
        <Page flush>
          <View
            style={{
              paddingHorizontal: inset(),
              paddingTop: 26,
              gap: 12,
              alignItems: "flex-start",
            }}
          >
            {waiting()
              ? (
                <Text
                  accessibilityState={{ busy: true }}
                  style={[type.mono, { color: ink.accent }]}
                >
                  LOADING MIX…
                </Text>
              )
              : failed()
              ? <Text style={type.body}>{"Could not load this mix. " + mixesProblem()}</Text>
              : <Text style={type.page}>This mix is over</Text>}
            {waiting()
              ? null
              : failed()
              ? <Button id="mix-retry" label="Retry" press={loadMixes} />
              : <Button label="Show other mixes" press={() => openSection("Music", "Stations")} />}
          </View>
        </Page>
      )}
    </View>
  );
}

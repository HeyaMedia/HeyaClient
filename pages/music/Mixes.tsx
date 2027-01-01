// The mixes of the day: reading them, their covers, their rail and the page of one.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { capitals, plural, t } from "../../i18n";
import { partsFrom } from "../../i18n/say";
import { fromServer } from "../../i18n/server";
import { holdArt } from "../../api/artwork";
import { alsoAhead, hydrate } from "../../api/catalog";
import { describe, failure, request, type Schema, sessionVersion } from "../../api/client";
import { activeAudio, findMusic, similar as sonicNeighbors } from "../../api/music";
import { addToQueue } from "../../components/Cards";
import { Button } from "../../components/Controls";
import { Heading, Page, Rail } from "../../components/Layout";
import { mixLooks } from "../../components/MixArt";
import { notify } from "../../components/Toast";
import { TrackRow } from "../../components/Tracks";
import { type Playable } from "../../library";
import { openSection, queueSourceForPage, start } from "../../store";
import { compact, ink, inset, mainWidth, rounding, row, type } from "../../theme";
import { BlendButton } from "./Blend";
import { forgetMixSongs, MixCard, type MixEntry, MixPage, serverMix } from "./Mix";
import { shuffle, tracksOf } from "./play";

/** A mix the server keeps for this account (GET /v1/music/mixes). */
export const serverMixes = signal<Schema["MixOption"][]>([]);

const mixesLoading = signal(false);

/** Why the mixes could not be read. */
const mixesProblem = signal("");

let mixesFor = -1;

/** The mix for this time of day goes by the listener's clock. */
const clock = () => ({ query: { utc_offset: -new Date().getTimezoneOffset() } });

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
    const now = await request("GET", "/v1/music/mixes", clock()).catch(() => undefined);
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
  void request("GET", "/v1/music/mixes", clock())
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

/** Reads the list again, after a shared mix began or ended. */
function readMixes() {
  mixesFor = -1;
  forgetMixSongs();
  loadMixes();
}

/** Asks for new mixes now. The server allows it once a minute, and draws them on its own. */
async function newMixes() {
  if (untracked(drawing)) return;
  const version = untracked(sessionVersion);
  const before = untracked(serverMixes);
  drawing.set(true);
  try {
    const list = await request("POST", "/v1/music/mixes/refresh", clock());
    if (untracked(sessionVersion) !== version) return;
    forgetMixSongs();
    takeMixes(list, version, () => {
      if (untracked(serverMixes) !== before) notify(t("Your mixes are new."));
      else notify(t("The server made no new mixes. Try again later."), { tone: "poor" });
    });
  } catch (e) {
    if (untracked(sessionVersion) !== version) return;
    drawing.set(false);
    notify(
      failure(e).status === 429
        ? t("Your mixes were just made. Try again in a minute.")
        : t("Could not make new mixes. {describe}", { describe: describe(e) }),
      { tone: "poor" },
    );
  }
}

/** Nothing to show yet: the list is on its way, or the first set is being drawn. */
const mixesAwaited = computed(() =>
  mixesLoading() || drawing() && !serverMixes().some((m) => m.available)
);

/** The mixes that show. */
const mixEntries = computed((): MixEntry[] => serverMixes().map(serverMix));

// Their pictures stay at hand, so the row is complete as soon as Music opens.
// Those of an account that signed out are let go.
effect(() => {
  const list = mixEntries();
  return holdArt(mixesFor === sessionVersion() ? list.map((m) => m.picture) : []);
});

const mixesLooks = computed(() => mixLooks(mixEntries().map((m) => m.id)));

const mixLook = (id: string) => mixesLooks().get(id) ?? { style: 0, palette: 0 };

export const mixCount = () => serverMixes().length;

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
      const matches = seed ? await sonicNeighbors(seed) : undefined;
      if (!current()) return;
      const response = matches
        ? {
          ids: matches.map((m) => m.id),
          reason: fromServer(matches[0]?.reason) ?? t("Similar sound"),
          approximate: matches[0]?.approximate,
        }
        : await findMusic(text).then((found) => ({
          ...found,
          reason: partsFrom(found.reason_say, found.reason),
        }));
      if (!current()) return;
      items = response.ids.length ? tracksOf(await hydrate(response.ids)) : [];
      explanation = [
        response.reason,
        response.approximate === true
          ? t("Approximate matches")
          : response.approximate === false
          ? t("Exact search")
          : "",
      ].filter(Boolean).join(" · ");
      if (!current()) return;
      result.set(items);
      reason.set(items.length ? explanation : t("No matches. Try a broader style or mood."));
    } catch (e) {
      if (current()) {
        reason.set(
          seed
            ? t("No similar songs available right now.")
            : t("Could not find songs. {describe}", { describe: describe(e) }),
        );
      }
    } finally {
      if (current()) loading.set(false);
    }
  }
  return (
    <View style={{ paddingHorizontal: inset(), paddingTop: compact() ? 22 : 30, gap: 10 }}>
      <View style={[row, { minHeight: 34, gap: 10 }]}>
        <Heading title={t("Find a sound")} mono />
        <View style={{ flex: 1, height: 1, backgroundColor: ink.rule }} />
      </View>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Input
          accessibilityLabel={t("Find music by sound")}
          value={query()}
          onChange={(e) => {
            ++turn;
            loading.set(false);
            result.set([]);
            reason.set("");
            query.set(e.value);
          }}
          onSubmit={() => void search()}
          placeholder={t("Calm jazz under 100 BPM in A minor")}
          style={{
            minWidth: 180,
            flex: 1,
            height: 44,
            color: ink.text,
            paddingHorizontal: 12,
            backgroundColor: ink.raised,
            ...rounding.card,
          }}
        />
        <Button
          small
          label={loading() ? t("Finding…") : t("Find songs")}
          disabled={loading() || !query().trim()}
          press={() => void search()}
        />
        {track()
          ? (
            <Button
              small
              quiet
              label={t("Similar to now playing")}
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
                label={t("Play {result}", {
                  result: plural(result().length, "{n} song", "{n} songs"),
                })}
                press={() =>
                  start(result(), 0, true, { source: queueSourceForPage("Find a sound") })}
              />
              <Button
                small
                icon="queue"
                label={t("Add to queue")}
                press={() => addToQueue(result())}
              />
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
      mono
      note={undefined}
      title={t("Mixes for you")}
      id="mixes"
      items={mixesAwaited() && !serverMixes().some((m) => m.available) ? [] : mixEntries()}
      waiting={mixesAwaited()}
      keyOf={(m) => m.id}
      extra={
        <View style={[row, { gap: 4 }]}>
          <BlendButton
            ready={(id) => serverMixes().some((mix) => mix.id === id && mix.available)}
            changed={readMixes}
          />
          <Button
            small
            quiet
            id="new-mixes"
            icon="restart"
            label={drawing() ? t("Making…") : t("New mixes")}
            disabled={drawing()}
            press={() => void newMixes()}
          />
        </View>
      }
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
  const waiting = computed(() => mixesLoading() || drawing());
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
                  {capitals(t("Loading mix…"))}
                </Text>
              )
              : failed()
              ? (
                <Text style={type.body}>
                  {t("Could not load this mix. {mixesProblem}", { mixesProblem: mixesProblem() })}
                </Text>
              )
              : <Text style={type.page}>{t("This mix is over")}</Text>}
            {waiting()
              ? null
              : failed()
              ? <Button id="mix-retry" label={t("Retry")} press={loadMixes} />
              : (
                <Button
                  label={t("Show other mixes")}
                  press={() => openSection("Music", "Stations")}
                />
              )}
          </View>
        </Page>
      )}
    </View>
  );
}

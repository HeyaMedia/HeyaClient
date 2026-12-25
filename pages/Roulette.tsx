import { createAnimatedValue, effect, type JSX, signal, Text, untracked, View } from "nsh";
import { useArt } from "../api/artwork";
import { maySeeActivity } from "../api/rights";
import { Page } from "../components/Layout";
import { ArtView, Button } from "../components/Controls";
import type { Domain } from "../fixtures/libraries";
import type { ScreenTitle, Title } from "../model";
import { caption, cover, landscape, movieItem, seriesEpisodes } from "../library";
import { nextItem, openTitle, playRandom, playVideo } from "../store";
import { compact, fill, ink, inset, mainWidth, radius, reduceMotion, row, type } from "../theme";

/** What narrows a spin. A field left out leaves the draw open. */
export interface RouletteFilters {
  genre?: string;
  decade?: number;
  /** The lowest primary rating, 0 to 100. */
  minRating?: number;
  /** The longest movie, in minutes. */
  maxMinutes?: number;
  /** Only titles nobody on the server has started. */
  everyone?: boolean;
}

const POSTER = 128;
const TALL = POSTER * 1.5;
const STEP = POSTER + 14;
/** Titles one spin asks for, and the fewest tiles the reel blurs past before the pick. */
const DRAW = 30;
const TILES = 24;
const SPIN_MS = 3400;
// The reel fades out at both ends, over whatever the backdrop is.
const EDGES = "linear-gradient(to right, #00000000 0%, #000000 10%, #000000 90%, #00000000 100%)";

const lengths = [
  { label: "Any length", minutes: undefined },
  { label: "Under 90 min", minutes: 90 },
  { label: "Under 2 hours", minutes: 120 },
];
const decades = [undefined, 2020, 2010, 2000, 1990, 1980];
const ratings = [undefined, 70, 80];

// Titles passed over with "Not this one" stay out for the session, per section.
const skipped = new Map<Domain, Set<string>>();

const screenTitle = (t: Title): ScreenTitle | undefined =>
  t.kind === "movie" || t.kind === "tv" || t.kind === "anime" ? t : undefined;

/** Whether a sample title fits the filters. Samples carry no numeric rating. */
export function sampleMatches(t: Title, f: RouletteFilters) {
  if (f.genre && !("genres" in t && t.genres.includes(f.genre))) return false;
  if (f.decade !== undefined && !("year" in t && Math.floor(t.year / 10) * 10 === f.decade)) {
    return false;
  }
  if (f.maxMinutes !== undefined && t.kind === "movie") {
    return t.minutes > 0 && t.minutes <= f.maxMinutes;
  }
  return true;
}

/**
 * A random title you have not started: a reel of posters spins and slows
 * under the marker, then the pick shows with ways to start it. Chips narrow
 * the draw; "Not this one" leaves a title out for the session.
 */
export function Roulette(p: {
  tab: Domain;
  /** Up to `count` random unstarted titles that fit the filters. */
  draw: (filters: RouletteFilters, count: number) => Promise<Title[]>;
  /** The section's genres, most common first. */
  genres: () => string[];
  /** Other accounts share the server, so "Everyone" means something. */
  shared?: boolean;
}) {
  const screen = p.tab !== "Books";
  const filters = signal<RouletteFilters>({});
  const tiles = signal<Title[]>([]);
  const landed = signal(-1);
  const spinning = signal(false);
  const empty = signal(false);
  // The pick is known before the reel stops: its picture loads during the spin.
  const coming = signal<Title | undefined>();
  useArt(() => {
    const t = coming();
    return t && landscape(t);
  });
  const gone = skipped.get(p.tab) ?? new Set<string>();
  skipped.set(p.tab, gone);

  // The reel's value is the strip's offset; its offset centers tile 0 under the marker.
  const reel = createAnimatedValue(0);
  const span = () => mainWidth() - inset() * 2;
  effect(() => reel.setOffset(span() / 2 - POSTER / 2));
  let turn = 0;

  const spin = async () => {
    const mine = ++turn;
    spinning.set(true);
    landed.set(-1);
    empty.set(false);
    let drawn: Title[] = [];
    try {
      drawn = (await p.draw(untracked(filters), DRAW)).filter((t) => !gone.has(t.id));
    } catch {
      drawn = [];
    }
    if (mine !== turn) return;
    if (!drawn.length) {
      tiles.set([]);
      empty.set(true);
      spinning.set(false);
      return;
    }
    // Enough tiles to blur past, and to fill the reel on both sides of the pick.
    const side = Math.ceil(untracked(span) / 2 / STEP) + 1;
    const strip: Title[] = [];
    while (strip.length < TILES + 2 * side) strip.push(...drawn);
    const pick = strip.length - side;
    tiles.set(strip);
    coming.set(strip[pick]);
    reel.set(-side * STEP);
    if (untracked(reduceMotion)) reel.set(-pick * STEP);
    else await reel.timing(-pick * STEP, { duration: SPIN_MS, easing: [0.12, 0.85, 0.22, 1] });
    if (mine !== turn) return;
    landed.set(pick);
    spinning.set(false);
  };
  // A visit starts with a spin.
  void spin();

  const pick = () => (landed() >= 0 ? tiles()[landed()] : undefined);
  const set = (change: RouletteFilters) => {
    filters.set({ ...filters(), ...change });
    void spin();
  };
  const chip = (id: string, label: string, selected: boolean, press: () => void) => (
    <Button id={"roulette-" + id} label={label} small selected={selected} press={press} />
  );
  const chips = (title: string, children: JSX.Element[]) => (
    <View style={compact() ? { gap: 6 } : [row, { gap: 6, alignItems: "flex-start" }]}>
      <Text
        style={[type.mono, {
          color: ink.muted,
          width: compact() ? undefined : 74,
          paddingTop: compact() ? 0 : 12,
        }]}
      >
        {title}
      </Text>
      <View
        style={[row, { flex: compact() ? undefined : 1, minWidth: 0, gap: 6, flexWrap: "wrap" }]}
      >
        {children}
      </View>
    </View>
  );

  return (
    <Page flush>
      <View style={{ paddingHorizontal: inset(), paddingTop: 26, gap: 8 }}>
        <Text style={[type.mono, { color: ink.accent }]}>
          {"ROULETTE  ·  " + p.tab.toUpperCase()}
        </Text>
        <Text style={compact() ? type.page : type.display}>
          {screen ? "What should we watch?" : "What should I read?"}
        </Text>
        <Text style={[type.meta, { color: ink.secondary }]}>
          A random pick from what you haven't started yet.
        </Text>
      </View>

      <View style={{ paddingHorizontal: inset(), paddingTop: 18, gap: 8 }}>
        {p.shared && maySeeActivity()
          ? chips("UNSEEN BY", [
            chip("unseen-me", "Me", !filters().everyone, () => set({ everyone: undefined })),
            chip(
              "unseen-everyone",
              "Everyone",
              !!filters().everyone,
              () => set({ everyone: true }),
            ),
          ])
          : null}
        {p.tab === "Movies"
          ? chips(
            "LENGTH",
            lengths.map((l) =>
              chip(
                "length-" + (l.minutes ?? "any"),
                l.label,
                filters().maxMinutes === l.minutes,
                () => set({ maxMinutes: l.minutes }),
              )
            ),
          )
          : null}
        {chips(
          "DECADE",
          decades.map((d) =>
            chip(
              "decade-" + (d ?? "any"),
              d === undefined ? "Any time" : d + "s",
              filters().decade === d,
              () => set({ decade: d }),
            )
          ),
        )}
        {screen
          ? chips(
            "RATING",
            ratings.map((r) =>
              chip(
                "rating-" + (r ?? "any"),
                r === undefined ? "Any rating" : r / 10 + "+",
                filters().minRating === r,
                () => set({ minRating: r }),
              )
            ),
          )
          : null}
        {p.genres().length
          ? chips("GENRE", [
            chip("genre-any", "Any genre", !filters().genre, () => set({ genre: undefined })),
            ...p.genres().slice(0, 10).map((g) =>
              chip("genre-" + g, g, filters().genre === g, () => set({ genre: g }))
            ),
          ])
          : null}
      </View>

      <View
        testID="roulette-reel"
        style={{ height: TALL + 32, marginTop: 20, marginHorizontal: inset(), overflow: "hidden" }}
      >
        <View style={[fill, { maskImage: EDGES }]}>
          <View
            style={[row, {
              position: "absolute",
              left: 0,
              top: 16,
              gap: STEP - POSTER,
              transform: [{ translateX: reel }],
            }]}
          >
            {tiles().map((t, i) => (
              <View
                style={{
                  width: POSTER,
                  height: TALL,
                  borderRadius: radius.card,
                  overflow: "hidden",
                  backgroundColor: ink.raised,
                  opacity: landed() >= 0 && i !== landed() ? 0.3 : 1,
                  transitionProperty: "opacity",
                  transitionDuration: 400,
                }}
              >
                <ArtView src={cover(t)} fallback={t.title} />
              </View>
            ))}
          </View>
        </View>
        {/* The marker the pick lands under. */}
        <View
          style={{
            position: "absolute",
            top: 8,
            left: span() / 2 - POSTER / 2 - 8,
            width: POSTER + 16,
            height: TALL + 16,
            borderRadius: radius.card + 6,
            borderWidth: 2,
            borderColor: ink.accent,
            opacity: empty() ? 0 : 1,
            pointerEvents: "none",
          }}
        />
        {empty()
          ? (
            <View
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                justifyContent: "center",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Text style={type.title}>Nothing fits</Text>
              <Text style={[type.meta, { color: ink.secondary }]}>
                Loosen a filter, or start fresh with Any.
              </Text>
            </View>
          )
          : null}
      </View>

      <View style={{ paddingHorizontal: inset(), paddingTop: 18, gap: 18 }}>
        {pick()
          ? (
            <PickCard
              title={pick()!}
              again={() => void spin()}
              skip={() => {
                gone.add(pick()!.id);
                void spin();
              }}
            />
          )
          : (
            <View style={[row, { justifyContent: "center" }]}>
              <Button
                id="roulette-spin"
                label={spinning() ? "Spinning…" : "Spin"}
                icon="shuffle"
                primary
                disabled={spinning()}
                press={() => void spin()}
              />
            </View>
          )}
      </View>
    </Page>
  );
}

/** The landed title: its backdrop and facts, and ways to start it. */
function PickCard(p: { title: Title; again: () => void; skip: () => void }) {
  const t = p.title;
  const video = screenTitle(t);
  const series = video && video.kind !== "movie" ? video : undefined;
  const summary = "summary" in t ? t.summary : undefined;
  // The caption already names the first genre.
  const genres = "genres" in t
    ? t.genres.filter((g) => !caption(t).includes(g)).slice(0, 2).join(", ")
    : "";
  const randomEpisode = () => {
    if (!series) return;
    if (series.server) return void playRandom(series);
    const all = seriesEpisodes(series);
    const pick = all[Math.floor(Math.random() * all.length)];
    if (pick) playVideo(series, movieItem(series, pick.episode), true);
  };
  return (
    <View
      testID="roulette-pick"
      style={[compact() ? { gap: 16 } : [row, { gap: 22, alignItems: "flex-start" }], {
        padding: 18,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }]}
    >
      <View
        style={{
          width: compact() ? "100%" : "40%",
          maxWidth: compact() ? undefined : 380,
          aspectRatio: 16 / 9,
          borderRadius: radius.card,
          overflow: "hidden",
          backgroundColor: ink.page,
        }}
      >
        <ArtView src={landscape(t)} fallback={t.title} />
      </View>
      <View style={{ flex: compact() ? undefined : 1, minWidth: 0, gap: 8 }}>
        <Text style={[type.mono, { color: ink.accent }]}>THE PICK</Text>
        <Text style={type.page}>{t.title}</Text>
        <Text style={[type.meta, { color: ink.secondary }]}>
          {[caption(t), genres].filter(Boolean).join("  ·  ")}
        </Text>
        {summary
          ? <Text style={[type.body, { color: ink.secondary, numberOfLines: 3 }]}>{summary}</Text>
          : null}
        <View style={[row, { gap: 8, flexWrap: "wrap", paddingTop: 6 }]}>
          {video
            ? (
              <Button
                id="roulette-play"
                label="Play"
                icon="play"
                primary
                press={() => playVideo(video, nextItem(video))}
              />
            )
            : null}
          {series
            ? (
              <Button
                id="roulette-episode"
                label="Random episode"
                icon="shuffle"
                press={randomEpisode}
              />
            )
            : null}
          <Button id="roulette-details" label="Details" icon="info" press={() => openTitle(t)} />
          {/* The two about the draw stay together when the row wraps. */}
          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
            <Button id="roulette-again" label="Spin again" icon="restart" press={p.again} />
            <Button id="roulette-skip" label="Not this one" icon="close" press={p.skip} />
          </View>
        </View>
      </View>
    </View>
  );
}

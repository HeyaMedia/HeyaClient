// MixRamp for the browser: where the next song starts so that both together are about as loud as
// one. The app does the same in ext/heya-native/src/audio/ramp.rs, which explains the numbers.

/** What the server measured of a song's ends. */
export interface Edges {
  /** A number for each tenth of a second: half a LUFS a step above -70. */
  opening: number[];
  ending: number[];
  endingStartMs: number;
  soundStartMs?: number | null;
  soundEndMs?: number | null;
  fadeOutStartMs?: number | null;
}

interface Side {
  /** Power against the song's own level, from its edge inwards. */
  power: number[];
  shared: number;
  /** Where the sound begins or ends, in seconds. */
  edge: number;
}

const SILENT = -60;
const LONGEST = 120;
const LONGEST_FADE = 200;
const EARLIER = 30;
const power = (db: number) => 10 ** (db / 10);
const OVER = power(1.5);
const COUNTS = power(-13);
const HOLE = power(-9);

function side(steps: number[], edge: (silent: number) => number, fades: boolean): Side | null {
  const levels = steps.map((n) => n / 2 - 70);
  const heard = levels.filter((l) => l > SILENT).sort((a, b) => a - b);
  if (!heard.length) return null;
  const own = heard[Math.floor((heard.length - 1) * 4 / 5)];
  const floor = Math.max(own - 45, SILENT);
  const silent = levels.findIndex((l) => l > floor);
  const raw = levels.slice(silent).map((l) => power(l - own));
  const smooth = raw.map((_, i) => {
    const near = raw.slice(Math.max(0, i - 1), i + 2);
    return near.reduce((sum, p) => sum + p, 0) / near.length;
  });
  const below = (db: number) => {
    const at = smooth.findIndex((p) => p >= power(db));
    return at < 0 ? smooth.length : at;
  };
  const meet = below(-6);
  const shared = fades
    ? Math.min(meet, LONGEST_FADE)
    : meet <= LONGEST
    ? meet
    : Math.min(below(-17), LONGEST);
  return { power: smooth, shared, edge: edge(silent) };
}

/** `at` in the present song, `from` in the next one, and how long both sound, in seconds. */
export function meet(song: Edges, next: Edges) {
  const end = side(
    [...song.ending].reverse(),
    // The curve has steps of a tenth, and a hard edge rings on in it.
    (silent) => {
      const curve = song.endingStartMs + (song.ending.length - silent) * 100;
      return Math.min(song.soundEndMs ?? curve, curve + 100) / 1000;
    },
    song.fadeOutStartMs != null,
  );
  const start = side(
    next.opening,
    (silent) => Math.max(next.soundStartMs ?? 0, silent * 100) / 1000,
    false,
  );
  if (!end || !start) return null;
  const tail = end.power;
  const head = start.power;
  const most = Math.min(tail.length, head.length);
  const tooLoud = (points: number) => {
    for (let i = 0; i < points; i++) {
      const a = tail[points - 1 - i];
      if (a + head[i] > OVER && a > COUNTS && head[i] > COUNTS) return true;
    }
    return false;
  };
  const dip = (points: number) => {
    let least = Math.min(tail[points] ?? 1, head[points] ?? 1);
    for (let i = 0; i < points; i++) least = Math.min(least, tail[points - 1 - i] + head[i]);
    return least;
  };
  let points = Math.min(end.shared + start.shared, most);
  while (points > 0 && tooLoud(points)) points--;
  let quietest = dip(points);
  const last = Math.min(points + EARLIER, most);
  for (let earlier = points + 1; earlier <= last; earlier++) {
    if (quietest >= HOLE || tooLoud(earlier)) break;
    const now = dip(earlier);
    if (now > quietest * 1.25) [points, quietest] = [earlier, now];
  }
  const overlap = points / 10;
  return { at: Math.max(0, end.edge - overlap), from: start.edge, overlap };
}

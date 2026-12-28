import { dice } from "../scenes/music";

/** What the cat does. It lies most of the time. */
export type Doing = "lie" | "look" | "sleep" | "wash" | "stretch";

/**
 * How it is held: places on the sill, which is at 0, with negative numbers
 * above it. The cat looks to the left and is about 300 long.
 */
export type Held = {
  /** Three round parts along the back: from behind to the chest. */
  rumpX: number;
  rumpY: number;
  rump: number;
  midX: number;
  midY: number;
  mid: number;
  chestX: number;
  chestY: number;
  chest: number;
  headX: number;
  headY: number;
  tilt: number;
  /** The front paws, the near one first, and the near hind foot with its knee. */
  pawX: number;
  pawY: number;
  farX: number;
  farY: number;
  kneeX: number;
  kneeY: number;
  footX: number;
  footY: number;
  /** 0 shut, 1 open. */
  eyes: number;
  mouth: number;
  /** Where it looks, from -1 to 1. */
  lookX: number;
  lookY: number;
  /** How much the tail hangs over the edge, lies round the body, or stands up. */
  hang: number;
  wrap: number;
  raise: number;
};

const lie: Held = {
  rumpX: 92,
  rumpY: -58,
  rump: 57,
  midX: 18,
  midY: -62,
  mid: 60,
  chestX: -56,
  chestY: -60,
  chest: 53,
  headX: -92,
  headY: -124,
  tilt: -0.03,
  pawX: -104,
  pawY: -12,
  farX: -76,
  farY: -11,
  kneeX: 52,
  kneeY: -44,
  footX: 38,
  footY: -11,
  eyes: 0.72,
  mouth: 0,
  lookX: -0.1,
  lookY: 0.1,
  hang: 1,
  wrap: 0,
  raise: 0,
};
const held: Record<Doing, Held> = {
  lie,
  look: {
    ...lie,
    midY: -64,
    chestX: -58,
    chestY: -72,
    chest: 52,
    headX: -84,
    headY: -154,
    tilt: 0.07,
    pawX: -98,
    farX: -68,
    eyes: 1,
    lookX: -0.75,
    lookY: -0.6,
  },
  sleep: {
    ...lie,
    rumpX: 84,
    rumpY: -53,
    rump: 54,
    midX: 14,
    midY: -57,
    mid: 58,
    chestX: -50,
    chestY: -47,
    chest: 47,
    headX: -106,
    headY: -54,
    tilt: -0.13,
    pawX: -146,
    farX: -112,
    eyes: 0,
    lookX: -0.15,
    lookY: 0.55,
    hang: 0,
    wrap: 1,
  },
  wash: {
    ...lie,
    chestY: -70,
    headX: -96,
    headY: -136,
    tilt: -0.14,
    pawX: -128,
    pawY: -104,
    farX: -74,
    eyes: 0.05,
    lookX: -0.35,
    lookY: 0.5,
  },
  stretch: {
    ...lie,
    rumpX: 96,
    rumpY: -126,
    rump: 47,
    midX: 20,
    midY: -92,
    mid: 43,
    chestX: -58,
    chestY: -52,
    chest: 41,
    headX: -112,
    headY: -88,
    tilt: -0.2,
    pawX: -188,
    farX: -164,
    kneeX: 88,
    kneeY: -68,
    footX: 106,
    footY: -11,
    eyes: 0,
    mouth: 0.9,
    lookX: -0.3,
    lookY: -0.3,
    hang: 0,
    raise: 1,
  },
};
const parts = Object.keys(lie) as (keyof Held)[];

/** Pieces of the tail. */
const TAIL = 11;
const hanging = [8, 30, 66, 88, 96, 97, 95, 90, 78, 56, 30];
const round = [58, 118, 160, 178, 183, 184, 183, 181, 180, 186, 200];
const standing = [-38, -62, -78, -86, -92, -98, -100, -92, -74, -50, -30];

/** A cat on the window sill. Everything in it has weight: nothing starts or stops at once. */
export class Cat {
  readonly held: Held = { ...lie };
  readonly tail: number[] = hanging.map((d) => d * Math.PI / 180);
  breath = 0;
  /** How much each ear turns, left and right. */
  ears: [number, number] = [0, 0];
  /** 1 while an eye is shut for a moment. */
  blink = 0;
  doing: Doing = "lie";
  private speed: Held = Object.fromEntries(parts.map((k) => [k, 0])) as Held;
  private swing: number[] = Array(TAIL).fill(0);
  private readonly roll: () => number;
  private time = 0;
  private left = 9;
  private tired = 0;
  private toBlink = 3;
  private toTwitch = 5;
  private twitch: [number, number] = [0, 0];
  private flick = 0;
  private side = 1;
  private nod = 0;

  constructor(seed: number) {
    this.roll = dice(seed);
  }

  /** A beat. Its tail follows, and awake it nods a little. */
  beat(much: number) {
    this.side = -this.side;
    this.flick = this.side * much;
    this.nod = much;
  }

  /** Something surprising, such as a drop. */
  wake() {
    if (this.doing === "sleep" && this.tired > 200) {
      // Deep asleep it only moves an ear.
      this.twitch = [1, 1];
      return;
    }
    this.begin("look", 7);
  }

  private begin(doing: Doing, left: number) {
    this.doing = doing;
    this.left = left;
  }

  /** What it does next. Calm music makes it sleepy. */
  private next(energy: number) {
    const sleepy = this.tired > 45 && energy < 0.6;
    const luck = this.roll();
    if (this.doing === "sleep") return this.begin("stretch", 4.2);
    if (this.doing === "stretch") {
      this.tired = 0;
      return this.begin("look", 6 + 5 * this.roll());
    }
    if (this.doing !== "lie") return this.begin("lie", 14 + 18 * this.roll());
    if (sleepy && luck < 0.6) return this.begin("sleep", 80 + 120 * this.roll());
    if (luck < 0.45) return this.begin("look", 5 + 7 * this.roll());
    if (luck < 0.75) return this.begin("wash", 7 + 5 * this.roll());
    this.begin("lie", 10 + 12 * this.roll());
  }

  /** `calm` leaves out the nodding and the swing of the tail. */
  step(dt: number, energy: number, playing: boolean, calm: boolean) {
    this.time += dt;
    this.left -= dt;
    this.tired += dt * (this.doing === "sleep" ? 1.5 : 1.2 - energy);
    if (this.left <= 0) this.next(playing ? energy : 0);
    const asleep = this.doing === "sleep";

    const want = { ...held[this.doing] };
    if (this.doing === "wash") {
      // The paw goes to the mouth and over the cheek, and the head meets it.
      const lick = Math.sin(this.time * 5.2);
      const turn = 0.5 + 0.5 * Math.sin(this.time * 0.9);
      want.pawY += 9 * lick - 20 * turn;
      want.pawX += 8 * turn;
      want.headY += 4 * lick;
      want.tilt += 0.05 * lick - 0.1 * turn;
      want.mouth = 0.12 * Math.max(0, lick) * (1 - turn);
    } else if (this.doing === "look") {
      // It follows something outside, now here and now there.
      const at = Math.floor(this.time / 2.3);
      const here = dice(at * 7919 + 13);
      want.lookX = -0.95 + 1.5 * here();
      want.lookY = -0.8 + 0.9 * here();
      want.tilt += want.lookX * 0.1;
      want.headX += want.lookX * 7;
    } else if (this.doing === "lie") {
      want.lookX += 0.3 * Math.sin(this.time * 0.21);
      want.headY += 3 * Math.sin(this.time * 0.33);
      want.eyes = 0.66 + 0.24 * Math.sin(this.time * 0.17);
    } else if (this.doing === "stretch") {
      // First it goes far down in front, and then it comes up again.
      const reach = Math.sin(Math.min(1, Math.max(0, (4.2 - this.left) / 4)) * Math.PI);
      want.pawX -= 16 * reach;
      want.rumpY -= 10 * reach;
      want.mouth = reach > 0.45 ? 1 : 0;
    }
    if (!asleep && !calm && this.doing !== "stretch") {
      want.headY += 7 * this.nod;
      want.tilt += 0.035 * this.nod * this.side;
    }
    this.nod *= Math.exp(-dt * 7);

    const stiff = this.doing === "stretch" ? 13 : asleep ? 6 : 20;
    for (const k of parts) {
      const quick = k === "lookX" || k === "lookY" || k === "eyes" ? 90 : stiff;
      const wash = this.doing === "wash" && (k === "pawY" || k === "pawX" || k === "mouth")
        ? 120
        : 0;
      const pull = quick + wash;
      this.speed[k] += ((want[k] - this.held[k]) * pull - this.speed[k] * 1.75 * Math.sqrt(pull)) *
        dt;
      this.held[k] += this.speed[k] * dt;
    }

    const pace = asleep ? 1.25 : 1.9;
    this.breath = 0.5 + 0.5 * Math.sin(this.time * pace);

    // Each piece of the tail follows the one before it, a little later.
    const { hang, wrap, raise } = this.held;
    this.flick *= Math.exp(-dt * 1.9);
    for (let i = 0; i < TAIL; i++) {
      const u = i / (TAIL - 1);
      const idle = 0.11 * Math.sin(this.time * 0.9 - i * 0.45) +
        0.05 * Math.sin(this.time * 2.1 - i * 0.6);
      const drive = calm ? 0 : this.flick * 0.42;
      const free = asleep ? 0.12 : 1;
      const rest = (hanging[i] * hang + round[i] * wrap + standing[i] * raise) /
        Math.max(0.3, hang + wrap + raise) * Math.PI / 180;
      const goal = rest + (idle + drive * (0.3 + u)) * u * free;
      const pull = 74 - 44 * u;
      this.swing[i] += ((goal - this.tail[i]) * pull - this.swing[i] * (9.5 - 4 * u)) * dt;
      this.tail[i] += this.swing[i] * dt;
    }

    this.toBlink -= dt;
    if (this.toBlink < 0) {
      this.toBlink = 2.2 + 5 * this.roll();
      this.blink = 1;
    }
    this.blink = Math.max(0, this.blink - dt * 4.2);
    this.toTwitch -= dt;
    if (this.toTwitch < 0) {
      this.toTwitch = 3 + 8 * this.roll();
      this.twitch[this.roll() < 0.5 ? 0 : 1] = 1;
    }
    for (const i of [0, 1] as const) {
      this.twitch[i] = Math.max(0, this.twitch[i] - dt * 2.6);
      const t = this.twitch[i];
      this.ears[i] = 0.24 * t * Math.sin(t * 17) + (this.doing === "stretch" ? -0.3 : 0);
    }
  }
}

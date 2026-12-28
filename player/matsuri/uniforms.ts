import { dice, type Rgb, SHELLS, type Show } from "./show";

/** What differs from one festival to the next. */
export type Place = {
  /** 0 a torii at the end of the street, 1 a tower of roofs. */
  end: number;
  hills: number;
  /** 0 clear, 1 rain, 2 snow. */
  weather: number;
  moon: number;
};

/** The festival of a song: the same song always has the same one. `month` runs from 0. */
export function place(seed: number, month: number): Place {
  const roll = dice(seed ^ 0x5f3759df);
  const winter = month === 11 || month < 2;
  const end = roll() < 0.6 ? 0 : 1;
  const hills = 0.7 + roll() * 0.7;
  const weather = roll() < 0.16 ? (winter ? 2 : 1) : 0;
  return { end, hills, weather, moon: weather || roll() < 0.4 ? 0 : 1 };
}

/** The values of the shader's uniforms. */
export function uniformsOf(show: Show, scene: {
  time: number;
  seed: number;
  place: Place;
  colors: readonly Rgb[];
  /** The slow drift of the eye, in meters. */
  sway: number;
}) {
  const shells: number[][] = [];
  for (let i = 0; i < SHELLS; i++) {
    const s = show.shells[i];
    if (!s) shells.push([0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]);
    else {
      shells.push(
        [s.x, s.y, s.age, s.size],
        [s.seed, s.from, s.life, Math.max(0.001, s.light)],
        [...s.color, s.kind],
      );
    }
  }
  const [cloth, other] = [scene.colors[0] ?? [0.8, 0.2, 0.15], scene.colors[1] ?? [1, 0.7, 0.3]];
  return {
    shells,
    now: [scene.time, scene.seed, show.calm ? 1 : 0, show.energy],
    sound: [show.bass, show.high, show.smoke, show.bob],
    light: [...show.light, show.side],
    place: [scene.place.end, scene.place.hills, scene.place.weather, scene.place.moon],
    cloth: [...cloth, 1],
    other: [...other, scene.sway],
  };
}

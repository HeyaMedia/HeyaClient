import type { Evening } from "./evening";
import { SHELLS } from "./show";

/** The values of the shader's uniforms. `sway` is the slow drift of the eye, in meters. */
export function uniformsOf(evening: Evening, sway: number) {
  const { show } = evening;
  const colors = evening.colors.now;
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
  const [cloth, other] = [colors[0] ?? [0.8, 0.2, 0.15], colors[1] ?? [1, 0.7, 0.3]];
  return {
    shells,
    now: [evening.time, evening.seed, show.calm ? 1 : 0, show.energy],
    sound: [show.bass, show.high, show.smoke, show.bob],
    light: [...show.light, show.side],
    place: [evening.way, evening.hills, evening.weather, evening.moon],
    cloth: [...cloth, 1],
    other: [...other, sway],
  };
}

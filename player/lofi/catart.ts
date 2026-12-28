import type { CanvasRenderingContext2D } from "nsh";
import { css, type Paint, trace } from "../train/ink";
import type { Cat } from "./cat";

type Spot = { x: number; y: number; r: number };
type Point = [number, number];

const FUR = [0.93, 0.6, 0.34];
const SHADE = [0.72, 0.38, 0.27];
const STRIPE = [0.76, 0.38, 0.2];
const CREAM = [1, 0.93, 0.83];
const CREAM_SHADE = [0.87, 0.71, 0.62];
const PINK = [0.95, 0.6, 0.57];
const LINE = [0.33, 0.14, 0.15];

/** The light in the room, that falls on every color of it. */
export type Light = { tint: readonly number[]; lamp: readonly number[]; window: readonly number[] };

/** Where a soft line through some round parts is, and how thick. */
function along(spots: readonly Spot[], u: number): Spot {
  const x = Math.min(spots.length - 1.0001, Math.max(0, u * (spots.length - 1)));
  const i = Math.floor(x);
  const f = x - i;
  const at = (k: number) => spots[Math.min(spots.length - 1, Math.max(0, k))];
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const soft = (k: keyof Spot) =>
    b[k] + 0.5 * f * (c[k] - a[k] +
        f * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + f * (3 * (b[k] - c[k]) + d[k] - a[k])));
  return { x: soft("x"), y: soft("y"), r: soft("r") };
}

/** The line round some round parts: along the top, round the end, below, and round the start. */
function around(spots: readonly Spot[], steps: number, floor = Infinity) {
  const top: Point[] = [];
  const low: Point[] = [];
  let first: Point = [0, 0];
  let last: Point = [0, 0];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const here = along(spots, u);
    const [a, b] = [along(spots, Math.max(0, u - 0.02)), along(spots, Math.min(1, u + 0.02))];
    const long = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const way: Point = [(b.x - a.x) / long, (b.y - a.y) / long];
    if (!i) first = way;
    last = way;
    top.push([here.x - way[1] * here.r, here.y + way[0] * here.r]);
    low.push([here.x + way[1] * here.r, here.y - way[0] * here.r]);
  }
  const cap = (at: Spot, way: Point, from: number) => {
    const out: Point[] = [];
    for (let i = 1; i < 6; i++) {
      const a = from + i / 6 * Math.PI;
      const [c, s] = [Math.cos(a) * at.r, Math.sin(a) * at.r];
      out.push([at.x - way[1] * c + way[0] * s, at.y + way[0] * c + way[1] * s]);
    }
    return out;
  };
  const all = [
    ...top,
    ...cap(along(spots, 1), last, 0),
    ...low.reverse(),
    ...cap(along(spots, 0), first, Math.PI),
  ];
  return all.map(([x, y]): Point => [x, Math.min(floor, y)]);
}

function soft(cx: CanvasRenderingContext2D, points: readonly Point[]) {
  const middle = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  cx.beginPath();
  cx.moveTo(...middle(points[points.length - 1], points[0]));
  points.forEach((p, i) =>
    cx.quadraticCurveTo(...p, ...middle(p, points[(i + 1) % points.length]))
  );
  cx.closePath();
}

/** Draws the cat. The sill is at 0. */
export function drawCat(cx: CanvasRenderingContext2D, cat: Cat, light: Light) {
  const h = cat.held;
  const ink = (c: readonly number[], a = 1) => css(c.map((v, i) => v * light.tint[i]), a);
  const line = ink(LINE);
  cx.lineJoin = "round";
  cx.lineCap = "round";
  const puff = 1 + 0.03 * cat.breath;
  const rump = { x: h.rumpX, y: h.rumpY, r: h.rump };
  const mid = { x: h.midX, y: h.midY - 2 * cat.breath, r: h.mid * puff };
  const chest = { x: h.chestX, y: h.chestY, r: h.chest * (1 + 0.015 * cat.breath) };
  const head = { x: h.headX, y: h.headY + 1.6 * cat.breath };

  const shape = (points: Point[], paint: Paint, width = 2.7) => {
    soft(cx, points);
    cx.strokeStyle = line;
    cx.lineWidth = width * 2;
    cx.stroke();
    cx.fillStyle = paint;
    cx.fill();
  };
  const leg = (spots: Spot[], paint: Paint, sock: string, toes: boolean) => {
    shape(around(spots, 9, 1), paint);
    const foot = spots[spots.length - 1];
    cx.save();
    soft(cx, around(spots, 9, 1));
    cx.clip();
    cx.fillStyle = sock;
    cx.beginPath();
    cx.ellipse(foot.x - 3, foot.y + 1, foot.r * 1.75, foot.r * 1.35, 0, 0, Math.PI * 2);
    cx.fill();
    cx.restore();
    if (!toes) return;
    cx.strokeStyle = line;
    cx.lineWidth = 2.6;
    for (const by of [-0.42, 0.12]) {
      cx.beginPath();
      cx.moveTo(foot.x + foot.r * (by - 0.5), foot.y + foot.r * 0.15);
      cx.quadraticCurveTo(
        foot.x + foot.r * (by - 0.62),
        foot.y + foot.r * 0.5,
        foot.x + foot.r * (by - 0.5),
        foot.y + foot.r * 0.85,
      );
      cx.stroke();
    }
  };

  // Its shadow on the sill.
  cx.fillStyle = "rgba(20,8,16,0.42)";
  cx.beginPath();
  cx.ellipse((h.rumpX + h.chestX) / 2, 3, 128, 9, 0, 0, Math.PI * 2);
  cx.fill();

  // The legs on the far side.
  leg(
    [
      { x: h.rumpX - 26, y: h.rumpY + 14, r: 26 },
      { x: h.kneeX - 24, y: h.kneeY, r: 18 },
      { x: h.footX - 25, y: h.footY, r: 12 },
    ],
    ink(SHADE),
    ink(CREAM_SHADE),
    false,
  );
  leg(
    [
      { x: h.chestX + 6, y: h.chestY + 10, r: 24 },
      { x: (h.chestX + h.farX) / 2 + 3, y: (h.chestY + h.farY) / 2 + 9, r: 17 },
      { x: h.farX, y: h.farY, r: 13 },
    ],
    ink(SHADE),
    ink(CREAM_SHADE),
    true,
  );

  // The body, with stripes that lie across the back and a light belly.
  const spine = [rump, mid, chest];
  const neck = [chest, { x: (chest.x + head.x) / 2 - 2, y: (chest.y + head.y) / 2 + 4, r: 40 }, {
    x: head.x,
    y: head.y + 6,
    r: 38,
  }];
  const body = around(spine, 12, 0);
  // Lighter on the back, darker where it lies.
  const coat = cx.createLinearGradient(0, Math.min(h.rumpY, h.midY) - 60, 0, 0);
  coat.addColorStop(0, ink([1, 0.7, 0.42]));
  coat.addColorStop(0.45, ink(FUR));
  coat.addColorStop(1, ink([0.8, 0.45, 0.28]));
  shape(around(neck, 7, 0), ink(FUR));
  shape(body, coat);
  cx.fillStyle = ink(FUR);
  soft(cx, around(neck, 7, 0));
  cx.fill();
  cx.save();
  soft(cx, body);
  cx.clip();
  cx.fillStyle = ink(SHADE, 0.5);
  const under = [rump, mid, chest].map((s) => ({ x: s.x + 7, y: s.y + s.r * 0.82, r: s.r * 0.6 }));
  soft(cx, around(under, 10));
  cx.fill();
  cx.fillStyle = ink(CREAM_SHADE);
  const belly = [mid, chest].map((s) => ({ x: s.x - 8, y: s.y + s.r * 1.02, r: s.r * 0.4 }));
  soft(cx, around(belly, 8));
  cx.fill();
  cx.fillStyle = ink(STRIPE);
  for (let i = 0; i < 7; i++) {
    const u = 0.02 + i * 0.125;
    const at = along(spine, u);
    const next = along(spine, u + 0.02);
    const long = Math.hypot(next.x - at.x, next.y - at.y) || 1;
    const [wx, wy] = [(next.x - at.x) / long, (next.y - at.y) / long];
    const spot = (side: number, up: number): Point => [
      at.x + wx * side - wy * up * at.r,
      at.y + wy * side + wx * up * at.r,
    ];
    const deep = i % 2 ? 0.12 : 0.36;
    cx.beginPath();
    cx.moveTo(...spot(-9, 1.06));
    cx.quadraticCurveTo(...spot(-1, 0.72), ...spot(6 + i, deep));
    cx.quadraticCurveTo(...spot(9, 0.75), ...spot(8, 1.06));
    cx.closePath();
    cx.fill();
  }
  cx.restore();
  // Soft fur on the chest.
  cx.save();
  soft(cx, around([...spine.slice(1), ...neck.slice(1)], 14, 0));
  cx.clip();
  cx.fillStyle = ink(CREAM);
  soft(
    cx,
    around([
      { x: head.x - 8, y: head.y + 34, r: 27 },
      { x: (head.x + chest.x) / 2 - 17, y: (head.y + chest.y) / 2 + 20, r: 27 },
      { x: chest.x - 27, y: chest.y + 21, r: 22 },
    ], 8),
  );
  cx.fill();
  cx.restore();

  // Light on its back: cold from the window, warm from the lamp.
  const glow = (points: Point[], color: readonly number[], dx: number, dy: number, a: number) => {
    cx.save();
    soft(cx, points);
    cx.clip();
    soft(cx, points.map(([x, y]): Point => [x + dx, y + dy]));
    cx.strokeStyle = css(color, a);
    cx.lineWidth = 7;
    cx.stroke();
    cx.restore();
  };
  glow(body, light.window, 0, 2, 0.5);

  // The near hind leg, round as a loaf.
  const thigh = Math.min(1, Math.max(0, (-h.rumpY - 70) / 50));
  const hind = [
    { x: h.rumpX - 8, y: h.rumpY + 12, r: 40 - 6 * thigh },
    { x: h.kneeX, y: h.kneeY + 4, r: 30 - 9 * thigh },
    { x: h.footX + 14, y: h.footY - 3, r: 14 },
    { x: h.footX - 10, y: h.footY, r: 12 },
  ];
  leg(hind, ink(FUR), ink(CREAM), true);
  cx.fillStyle = ink(FUR);
  cx.beginPath();
  cx.ellipse(h.rumpX + 8, h.rumpY + 2, 41 - 6 * thigh, 41 - 6 * thigh, 0, 0, Math.PI * 2);
  cx.fill();
  cx.save();
  soft(cx, around(hind, 9, 1));
  cx.clip();
  cx.strokeStyle = ink(STRIPE);
  cx.lineWidth = 9;
  for (const by of [0, 1, 2]) {
    cx.beginPath();
    cx.moveTo(h.rumpX + 40, h.rumpY - 8 + by * 21);
    cx.quadraticCurveTo(
      h.rumpX + 8,
      h.rumpY - 14 + by * 22,
      h.rumpX - 14 - by * 5,
      h.rumpY + 2 + by * 20,
    );
    cx.stroke();
  }
  cx.restore();

  // The tail comes over the edge, before everything.
  const tail: Spot[] = [];
  let [x, y] = [h.rumpX + 34, h.rumpY + 34 - 40 * h.raise];
  cat.tail.forEach((a, i) => {
    tail.push({ x, y, r: 14 - 0.28 * i });
    x += Math.cos(a) * 18.5;
    y += Math.sin(a) * 18.5;
    if (h.wrap > 0.3) y = Math.min(y, -11 + (1 - h.wrap) * 60);
  });
  tail.push({ x, y, r: 10.5 });
  const brush = around(tail, 24);
  shape(brush, ink(FUR));
  cx.save();
  soft(cx, brush);
  cx.clip();
  cx.strokeStyle = ink(STRIPE);
  cx.lineWidth = 9;
  for (let i = 1; i < 8; i++) {
    const at = along(tail, i / 9);
    const next = along(tail, i / 9 + 0.02);
    const a = Math.atan2(next.y - at.y, next.x - at.x) + Math.PI / 2;
    cx.beginPath();
    cx.moveTo(at.x - Math.cos(a) * 16, at.y - Math.sin(a) * 16);
    cx.lineTo(at.x + Math.cos(a) * 16, at.y + Math.sin(a) * 16);
    cx.stroke();
  }
  const tip = tail[tail.length - 1];
  cx.fillStyle = ink(CREAM);
  cx.beginPath();
  cx.ellipse(tip.x, tip.y, 25, 25, 0, 0, Math.PI * 2);
  cx.fill();
  cx.restore();
  cx.fillStyle = ink(FUR);
  cx.beginPath();
  cx.ellipse(tail[0].x - 8, tail[0].y - 4, 16, 16, 0, 0, Math.PI * 2);
  cx.fill();

  const front = [
    { x: h.chestX - 4, y: h.chestY + 12, r: 27 },
    {
      x: (h.chestX + h.pawX) / 2 + (h.pawY < -50 ? -16 : 4),
      y: (h.chestY + h.pawY) / 2 + (h.pawY < -50 ? 34 : 9),
      r: 18,
    },
    { x: h.pawX, y: h.pawY, r: 14 },
  ];
  const raised = h.pawY < -50;
  const near = () => {
    leg(front, ink(FUR), ink(CREAM), true);
    cx.fillStyle = ink(FUR);
    cx.beginPath();
    cx.ellipse(h.chestX + 5, h.chestY + 8, 29, 29, 0, 0, Math.PI * 2);
    cx.fill();
  };
  if (!raised) near();
  drawHead(cx, cat, head, light, ink, line);
  if (raised) near();
}

const EAR = "M-50 -8 C-56 -34 -55 -58 -48 -72 C-34 -64 -19 -52 -10 -38 Z";
const INNER = "M-44 -22 C-48 -40 -47 -52 -44 -60 C-34 -53 -26 -46 -20 -37 Z";
const FACE =
  "M0 -43 C18 -44 31 -38 39 -30 C53 -18 60 -2 57 13 C53 31 28 42 0 42 C-28 42 -53 31 -57 13 C-60 -2 -53 -18 -39 -30 C-31 -38 -18 -44 0 -43 Z";
const MASK =
  "M0 -20 C5 -14 6 -2 11 5 C23 5 33 13 31 24 C28 38 12 46 0 46 C-12 46 -28 38 -31 24 C-33 13 -23 5 -11 5 C-6 -2 -5 -14 0 -20 Z";

function drawHead(
  cx: CanvasRenderingContext2D,
  cat: Cat,
  at: { x: number; y: number },
  light: Light,
  ink: (c: readonly number[], a?: number) => string,
  line: string,
) {
  const h = cat.held;
  const [px, py] = [h.lookX * 9, h.lookY * 7];
  const path = (d: string) => {
    cx.beginPath();
    trace(cx, d);
  };
  cx.save();
  cx.translate(at.x, at.y);
  cx.rotate(h.tilt);
  cx.strokeStyle = line;
  for (const side of [-1, 1]) {
    cx.save();
    cx.scale(-side, 1);
    cx.translate(-32 - px * 0.35 * -side, -34 - py * 0.3);
    cx.rotate(cat.ears[side < 0 ? 0 : 1]);
    cx.translate(32, 34);
    path(EAR);
    cx.lineWidth = 5.6;
    cx.stroke();
    cx.fillStyle = ink(FUR);
    cx.fill();
    path(INNER);
    cx.fillStyle = ink(PINK, 0.85);
    cx.fill();
    cx.restore();
  }
  path(FACE);
  cx.lineWidth = 5.6;
  cx.stroke();
  cx.fillStyle = ink(FUR);
  cx.fill();
  cx.save();
  path(FACE);
  cx.clip();
  // Shade below, stripes on the forehead and the cheeks.
  cx.fillStyle = ink(SHADE, 0.35);
  cx.beginPath();
  cx.ellipse(16, 50, 66, 30, -0.12, 0, Math.PI * 2);
  cx.fill();
  cx.strokeStyle = ink(STRIPE);
  cx.lineWidth = 7;
  const mark = (d: string) => {
    path(d);
    cx.stroke();
  };
  cx.save();
  cx.translate(px * 0.7, py * 0.7);
  mark("M0 -50 L0 -27");
  mark("M-15 -50 Q-13 -36 -9 -28");
  mark("M15 -50 Q13 -36 9 -28");
  cx.lineWidth = 5.5;
  mark("M-64 2 Q-52 3 -44 7");
  mark("M-64 16 Q-53 14 -45 16");
  mark("M64 2 Q52 3 44 7");
  mark("M64 16 Q53 14 45 16");
  cx.restore();
  cx.translate(px, py);
  path(MASK);
  cx.fillStyle = ink(CREAM);
  cx.fill();
  cx.restore();
  // Warm light of the lamp on the one side.
  cx.save();
  path(FACE);
  cx.clip();
  cx.translate(3, 2.5);
  path(FACE);
  cx.strokeStyle = css(light.lamp, 0.5);
  cx.lineWidth = 7;
  cx.stroke();
  cx.restore();

  cx.translate(px, py);
  const open = h.eyes * (1 - cat.blink) * (1 - 0.9 * h.mouth);
  for (const side of [-1, 1]) {
    cx.save();
    // The eye that is turned away is a little narrower.
    cx.translate(side * 23, -1);
    cx.scale(1 - 0.1 * Math.max(0, side * h.lookX), 1);
    if (open < 0.14) {
      cx.strokeStyle = line;
      cx.lineWidth = 4.2;
      path("M-11 -1 Q0 8 11 -1");
      cx.stroke();
    } else {
      const tall = 13.5 * Math.min(1, open);
      cx.beginPath();
      cx.ellipse(0, 0, 12, tall, 0, 0, Math.PI * 2);
      cx.fillStyle = ink([0.72, 0.8, 0.36]);
      cx.fill();
      cx.save();
      cx.clip();
      cx.fillStyle = ink([0.45, 0.6, 0.25]);
      cx.beginPath();
      cx.ellipse(0, -11, 14, 12, 0, 0, Math.PI * 2);
      cx.fill();
      cx.fillStyle = ink([0.11, 0.06, 0.09]);
      cx.beginPath();
      cx.ellipse(h.lookX * 3, h.lookY * 2.4, 7.4, 10.5, 0, 0, Math.PI * 2);
      cx.fill();
      cx.fillStyle = "rgba(255,250,240,0.95)";
      cx.beginPath();
      cx.ellipse(-3.6 + h.lookX * 2, -4.6 + h.lookY * 2, 3.5, 4, 0, 0, Math.PI * 2);
      cx.fill();
      cx.fillStyle = "rgba(255,225,180,0.6)";
      cx.beginPath();
      cx.ellipse(3.8 + h.lookX * 2, 4.6 + h.lookY * 2, 2, 2.2, 0, 0, Math.PI * 2);
      cx.fill();
      cx.restore();
      cx.strokeStyle = line;
      cx.lineWidth = 3.8;
      cx.beginPath();
      cx.ellipse(0, 0, 12, tall, 0, Math.PI * 1.04, Math.PI * 1.96);
      cx.stroke();
      cx.lineWidth = 1.8;
      cx.beginPath();
      cx.ellipse(0, 0, 12, tall, 0, 0, Math.PI * 2);
      cx.stroke();
    }
    cx.restore();
  }
  if (h.mouth > 0.1) {
    cx.beginPath();
    cx.ellipse(0, 25 + 5 * h.mouth, 9 + 3 * h.mouth, 13 * h.mouth, 0, 0, Math.PI * 2);
    cx.fillStyle = ink([0.45, 0.13, 0.17]);
    cx.fill();
    cx.strokeStyle = line;
    cx.lineWidth = 3;
    cx.stroke();
    cx.beginPath();
    cx.ellipse(0, 29 + 9 * h.mouth, 6.5, 6 * h.mouth, 0, 0, Math.PI * 2);
    cx.fillStyle = ink(PINK);
    cx.fill();
  } else {
    cx.strokeStyle = line;
    cx.lineWidth = 2.8;
    path("M-10 23 Q-6 28 0 22 Q6 28 10 23");
    cx.stroke();
  }
  path("M-6 12 Q0 9 6 12 Q4 18 0 20 Q-4 18 -6 12 Z");
  cx.fillStyle = ink(PINK);
  cx.fill();
  cx.strokeStyle = line;
  cx.lineWidth = 1.8;
  cx.stroke();
  cx.strokeStyle = ink(CREAM, 0.75);
  cx.lineWidth = 1.7;
  const wave = 1.5 * Math.sin(cat.breath * 3);
  for (const side of [-1, 1]) {
    for (const by of [-1, 0, 1]) {
      cx.beginPath();
      cx.moveTo(side * 22, 21 + by * 4);
      cx.quadraticCurveTo(side * 46, 17 + by * 8, side * 72, 20 + by * 13 + wave);
      cx.stroke();
    }
  }
  cx.restore();
}

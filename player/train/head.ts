import type { CanvasRenderingContext2D } from "nsh";
import type { Pose } from "./figure";
import { blend, css, HAIR, LINE, mix, type Move, type Paint, SKIN, type Tools, under } from "./ink";

/** Her head, seen half from the front. The middle of the skull is 0,0 and the eyes lie near y 10. */
export function drawHead(cx: CanvasRenderingContext2D, { fill, line, shape }: Tools, pose: Pose) {
  const t = pose.time;
  // The lids move faster than the head, so that she never looks through half-shut eyes for long.
  const turned = Math.max(0, Math.min(1, (pose.look - 0.25) / 0.6));
  const open = (1 - pose.blink) * mix(0.02, 1, turned * turned * (3 - 2 * turned));
  const at = (closed: number, wide: number) => mix(closed, wide, open);
  /** Parts of a lowered and of an open eye, which come and go softly. */
  const lowered = Math.max(0, Math.min(1, (0.5 - open) / 0.35));
  const awake = Math.max(0, Math.min(1, (open - 0.45) / 0.35));
  const f = (v: number) => v.toFixed(2);
  const sway: Move = (x, y) => {
    const far = Math.max(0, y + 20) / 100;
    return [x + far * (1.6 * Math.sin(t * 1.1 + x * 0.06) + 0.8 * Math.sin(t * 2.3 + x * 0.1)), y];
  };
  /** A strand that runs from its root to a point. */
  const strand = (
    x0: number,
    y0: number,
    mx: number,
    my: number,
    x1: number,
    y1: number,
    w: number,
    paint = HAIR.base,
    edge = 1,
  ) => {
    const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l * w, ny = dx / l * w;
    const a = 0.45, b = 1.7;
    const d = `M ${f(x0 - nx * a)} ${f(y0 - ny * a)} Q ${f(mx - nx * b)} ${f(my - ny * b)} ${
      f(x1)
    } ${f(y1)} Q ${f(mx + nx * b)} ${f(my + ny * b)} ${f(x0 + nx * a)} ${f(y0 + ny * a)}`;
    fill(d + " Z", paint, sway);
    if (edge) line(d, edge, HAIR.shade, sway);
  };
  const blush = (x: number, y: number, r: number, a: number) => {
    const g = cx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, under(`rgba(255,120,110,${a})`));
    g.addColorStop(1, under("rgba(255,120,110,0)"));
    cx.fillStyle = g;
    cx.fillRect(x - r, y - r, 2 * r, 2 * r);
  };
  const iris = (x: number, y: number, rx: number, ry: number) => {
    const g = cx.createLinearGradient(0, y - ry, 0, y + ry);
    g.addColorStop(0, under("#3a2033"));
    g.addColorStop(0.5, under("#83505a"));
    g.addColorStop(1, under("#f0b48c"));
    const dot = (px: number, py: number, a: number, b: number, paint: Paint) => {
      cx.beginPath();
      cx.ellipse(px, py, a, b, 0, 0, 7);
      cx.fillStyle = paint;
      cx.fill();
    };
    dot(x, y, rx, ry, g);
    dot(x + rx * 0.08, y - ry * 0.05, rx * 0.42, ry * 0.45, under("#2a1428"));
    dot(x + rx * 0.3, y - ry * 0.45, rx * 0.34, ry * 0.27, "#ffffff");
    dot(x - rx * 0.4, y + ry * 0.48, rx * 0.19, ry * 0.13, "#ffffff");
  };
  const tone = blend(pose.cloth, [1, 0.96, 0.92], 0.3);
  const phones = (x: number, y: number, k: number, wide: number, band: string) => {
    line(band, 8, LINE);
    line(band, 5.4, "#f7ece2");
    cx.save();
    cx.translate(x, y);
    cx.rotate(-0.1);
    cx.scale(k * wide, k);
    for (
      const [rx, ry, dx, paint] of [[21, 28, 5, "#5a3444"], [
        20,
        27,
        0,
        css(blend(tone, [0.2, 0.05, 0.2], 0.28)),
      ], [15.5, 22, -2, css(tone)]] as const
    ) {
      cx.beginPath();
      cx.ellipse(dx, 0, rx, ry, 0, 0, 7);
      cx.fillStyle = under(paint);
      cx.fill();
      cx.lineWidth = 1.4;
      cx.strokeStyle = under(LINE);
      cx.stroke();
    }
    line("M -13 -9 C -11 -16 -6 -19 -1 -19", 2.2, "rgba(255,255,255,0.7)");
    cx.restore();
  };

  // Three-quarter view, towards us.
  const dx = mix(1, 4.5, pose.look), dy = mix(7, 0, pose.look);
  // The far lock grows out of the hair and lies along the cheek.
  const far_ =
    "M 50 -84 C 70 -66 76 -40 75 -14 C 74 14 80 40 72 70 C 70 82 66 92 58 102 C 61 84 60 66 60 46 L 56 -30 Z";
  shape(
    far_,
    HAIR.shade,
    HAIR.deep,
    () => line("M 66 -40 C 70 0 72 40 65 80", 1.4, HAIR.base, sway),
    sway,
    1.1,
  );
  const face =
    "M -48 -20 C -51 8 -47 30 -32 47 C -18 62 0 75 18 81.6 C 25 84 32 83.2 38 78.4 C 52 67 63 50 65.6 30 C 67 18 65.4 9 62.4 2 C 64.6 -12 66 -30 62 -46 C 40 -86 -32 -86 -48 -20 Z";
  shape(
    face,
    SKIN.base,
    SKIN.line,
    () => {
      // The shadow of the fringe and of the side hair.
      fill(
        "M -60 -90 L 70 -90 L 70 -8 C 62 -14 58 -4 52 -12 C 44 -18 40 -6 32 -12 C 24 -18 18 -4 8 -10 C -2 -14 -10 0 -18 4 C -32 20 -26 40 -12 56 L 8 76 L -60 70 Z",
        "rgba(236,140,132,0.34)",
      );
      blush(-5, 40, 13, 0.3);
      blush(56, 39, 9, 0.26);
    },
    undefined,
    1.3,
  );
  const eye = (l: number, r: number, x: number, rx: number, outer: number) => {
    const w = r - l;
    // Half way the corners stay low, so that the lid keeps its bow.
    const bow = 5 * Math.sin(Math.PI * open);
    const cl = at(12, outer < 0 ? 12 : 7) + bow,
      cr = at(12, outer < 0 ? 7 : 12) + bow,
      top = at(23, -10.5);
    const low = at(24, 27);
    cx.save();
    cx.beginPath();
    cx.moveTo(l, cl);
    cx.bezierCurveTo(l + w * 0.18, top, r - w * 0.22, top, r, cr);
    cx.bezierCurveTo(r - w * 0.02, low - 4, r - w * 0.26, low, l + w * 0.5, low);
    cx.bezierCurveTo(l + w * 0.2, low, l + w * 0.03, low - 5, l, cl);
    cx.clip();
    fill(`M ${l - 5} -30 L ${r + 5} -30 L ${r + 5} 40 L ${l - 5} 40 Z`, "#fff8f3");
    iris(x + dx, 11 + dy, rx, 17.5);
    fill(
      `M ${l - 5} -30 L ${r + 5} -30 L ${r + 2} ${f(cr + 5)} C ${f(r - w * 0.24)} ${f(top + 7)} ${
        f(l + w * 0.2)
      } ${f(top + 7)} ${l - 2} ${f(cl + 5)} Z`,
      "rgba(90,40,70,0.26)",
    );
    cx.restore();
    // The line of the lashes gets thicker towards the outer corner.
    const a = outer < 0 ? 3 : 1, b = outer < 0 ? 1 : 2.8;
    const lift = at(0.2, 1);
    fill(
      `M ${f(l - 1.6)} ${f(cl + 0.8)} C ${f(l + w * 0.16)} ${f(top - 2.4 * lift)} ${
        f(r - w * 0.22)
      } ${f(top - 2.4 * lift)} ${f(r + 1.4)} ${f(cr + 0.8)} C ${f(r - w * 0.22)} ${f(top + b)} ${
        f(l + w * 0.22)
      } ${f(top + a)} ${f(l - 1.6)} ${f(cl + 0.8)} Z`,
      "#3a1a2a",
    );
    const o = outer < 0 ? l : r, s = outer, oy = outer < 0 ? cl : cr;
    // Lashes: two at the outer corner, and some under a lowered lid.
    line(
      `M ${f(o - s * 1.5)} ${f(oy)} C ${o + s * 1.5} ${f(oy + at(2.4, 0.4))} ${o + s * 3.4} ${
        f(oy + at(3, 0))
      } ${o + s * 5.4} ${f(oy + at(2.4, -2))}`,
      1.7,
      "#3a1a2a",
    );
    line(
      `M ${f(o - s * w * 0.12)} ${f(mix(oy, top, 0.42))} L ${f(o + s * 3)} ${
        f(mix(oy, top, 0.42) + at(4, -2.4))
      }`,
      1.3,
      "#3a1a2a",
    );
    if (lowered > 0) {
      for (const k of [0.34, 0.52, 0.7]) {
        const kx = outer < 0 ? l + w * (1 - k) : l + w * k;
        const ky = mix(outer < 0 ? cr : cl, top, 0.62 + 0.14 * Math.sin(k * 3));
        line(
          `M ${f(kx)} ${f(ky)} L ${f(kx + s * 1.8 * lowered)} ${f(ky + 4.6 * lowered)}`,
          1.2 * lowered,
          "#3a1a2a",
        );
      }
    }
    if (awake > 0) {
      line(
        `M ${f(l + w * 0.28)} ${low} C ${f(l + w * 0.42)} ${low + 1.2} ${f(l + w * 0.6)} ${
          low + 1.2
        } ${f(l + w * 0.76)} ${low - 0.6}`,
        awake,
        "#a8625c",
      );
    }
    line(
      `M ${f(l + w * 0.14)} ${f(at(5, -5.5))} C ${f(l + w * 0.3)} ${f(at(3, -15))} ${
        f(l + w * 0.7)
      } ${f(at(3, -15))} ${f(l + w * 0.9)} ${f(at(5, -7))}`,
      0.9,
      "#c98274",
    );
  };
  eye(-13, 22, 5, 11.6, -1);
  eye(41, 61.5, 50, 8.4, 1);
  const brow = at(-16, -21);
  line(`M -11 ${brow + 4} C -3 ${brow - 2} 8 ${brow - 4} 19 ${brow - 2}`, 1.6, "#a0604c");
  line(`M 43 ${brow - 2} C 49 ${brow - 4.4} 55 ${brow - 3} 60 ${brow + 2.4}`, 1.4, "#a0604c");
  line("M 42.4 41 C 44 42 44.4 43 43 43.8", 1.1, SKIN.line);
  line("M 29.4 58.4 C 32.4 60.4 36 60.4 39 58", 1.4, "#a4433f");
  // Hair over the skull, long at the near side.
  shape(
    "M 69 -22 C 76 -76 40 -108 -6 -108 C -60 -108 -96 -70 -96 -10 C -96 44 -110 96 -106 150 C -104 180 -100 200 -104 224 C -90 206 -82 184 -78 160 C -74 176 -74 190 -78 204 C -62 184 -54 150 -50 112 C -46 60 -54 16 -40 -18 C -22 -58 40 -72 69 -22 Z",
    HAIR.base,
    LINE,
    () => {
      fill(
        "M -8 -112 C -74 -110 -104 -70 -100 -10 C -100 44 -116 96 -110 150 L -104 224 C -92 200 -90 160 -88 120 C -86 40 -84 -40 -40 -90 Z",
        HAIR.shade,
        sway,
      );
      for (
        const d of [
          "M 2 -107 C -50 -90 -80 -40 -80 30 C -80 80 -84 120 -78 160",
          "M 6 -107 C -34 -90 -62 -50 -62 0 C -60 50 -62 90 -66 130",
        ]
      ) line(d, 1, HAIR.shade, sway);
    },
    sway,
    1.3,
  );
  // The fringe: strands of different length, the long ones behind.
  for (
    const [a, b, c, d, e, g, w, light] of [
      [26, -92, 66, -62, 66, 18, 7, 0],
      [16, -96, 34, -56, 33, 7, 8, 0],
      [2, -96, -4, -52, -6, 10, 8, 0],
      [22, -95, 58, -62, 55, -6, 9, 1],
      [16, -97, 42, -62, 42, -10, 9, 1],
      [6, -97, 20, -56, 21, -4, 10, 1],
      [0, -96, 4, -56, 8, -13, 8, 1],
      [-6, -94, -18, -50, -16, 14, 10, 1],
    ]
  ) strand(a, b, c, d, e, g, w, light ? HAIR.base : HAIR.shade);
  // The near lock before the ear.
  fill(
    "M -14 -90 C -36 -62 -46 -22 -40 14 C -36 48 -40 80 -30 116 C -20 90 -18 60 -22 30 C -26 0 -22 -30 -6 -58 Z",
    HAIR.base,
    sway,
  );
  line(
    "M -30 -62 C -42 -36 -44 -10 -40 14 C -36 48 -40 80 -30 116 C -20 90 -18 60 -22 30 C -25 6 -22 -18 -14 -38",
    1.2,
    HAIR.shade,
    sway,
  );
  line("M -30 -40 C -36 0 -30 50 -30 92", 1.4, HAIR.light, sway);
  // A soft shine that follows the round of the head.
  const shine = cx.createLinearGradient(0, -80, 0, -38);
  shine.addColorStop(0, under("rgba(255,196,140,0.4)"));
  shine.addColorStop(0.45, under("rgba(255,196,140,0.36)"));
  shine.addColorStop(1, under("rgba(255,196,140,0)"));
  fill(
    "M -88 -30 C -72 -62 -44 -77 -10 -79 C 24 -80 48 -70 65 -48 C 58 -48 53 -46 48 -44 C 36 -54 20 -58 4 -56 C -14 -56 -30 -50 -44 -42 C -56 -40 -70 -36 -88 -30 Z",
    shine,
    sway,
  );
  strand(-20, -20, -18, 20, -14, 72, 2.4, HAIR.base, 0.8);
  line("M 60 -70 C 84 -44 88 -14 84 10", 1, HAIR.base, sway);
  line("M -70 -88 C -104 -70 -112 -30 -108 10", 1, HAIR.shade, sway);
  phones(-62, 14, 0.92, 0.78, "M -64 -4 C -80 -52 -60 -94 -6 -109");
}

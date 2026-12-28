import type { CanvasRenderingContext2D } from "nsh";

/** What she does now. All values go from 0 to 1, if nothing else is said. */
export type Pose = {
  /** Seconds, for the slow movements. */
  time: number;
  /** 0 reads, 1 looks out of the window. */
  look: number;
  /** 1 is a closed eye. */
  blink: number;
  /** A nod on the beat. */
  nod: number;
  /** How far a page is turned, or below 0. */
  page: number;
  /** The light of the lamp on her. */
  lamp: number;
  /** How dark it is around her. */
  dark: number;
  /** The light from the window, as red, green and blue. */
  sky: readonly number[];
  /** The colors of the cover, for the headphones and the blanket. */
  cloth: readonly number[];
  other: readonly number[];
  /** How the carriage rocks, in heights of the picture. */
  rock: readonly [number, number];
};

type Move = (x: number, y: number) => [number, number];
type Paint = string | ReturnType<CanvasRenderingContext2D["createLinearGradient"]>;

const known = new Map<string, (string | number)[]>();
/** Walks along a path of M, L, C, Q and Z, and may bend each of its points. */
function trace(cx: CanvasRenderingContext2D, d: string, bend?: Move) {
  let parts = known.get(d);
  if (!parts) {
    parts = (d.match(/[MLCQZ]|-?[\d.]+/g) ?? []).map((s) => /[MLCQZ]/.test(s) ? s : Number(s));
    known.set(d, parts);
  }
  let command = "M";
  let i = 0;
  const point = (): [number, number] => {
    const x = parts[i++] as number;
    const y = parts[i++] as number;
    return bend ? bend(x, y) : [x, y];
  };
  while (i < parts.length) {
    if (typeof parts[i] === "string") command = parts[i++] as string;
    if (command === "M") {
      cx.moveTo(...point());
      command = "L";
    } else if (command === "L") cx.lineTo(...point());
    else if (command === "Q") cx.quadraticCurveTo(...point(), ...point());
    else if (command === "C") cx.bezierCurveTo(...point(), ...point(), ...point());
    else cx.closePath();
  }
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const css = (c: readonly number[], a = 1) =>
  `rgba(${c.slice(0, 3).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",")},${a})`;
const blend = (a: readonly number[], b: readonly number[], k: number) =>
  a.map((v, i) => mix(v, b[i] ?? 0, k));

/** The light that falls on every color, and the colors that it gave. */
let tint: readonly number[] = [1, 1, 1];
const lit = new Map<string, string>();
/** The same color in the light of the hour. */
function under(color: string) {
  const known = lit.get(color);
  if (known) return known;
  const hex = color.startsWith("#");
  const part = hex
    ? [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    : (color.match(/[\d.]+/g) ?? []).map((v, i) => i < 3 ? Number(v) / 255 : Number(v));
  const out = css(part.slice(0, 3).map((v, i) => v * (tint[i] ?? 1)), hex ? 1 : part[3] ?? 1);
  if (lit.size > 400) lit.clear();
  lit.set(color, out);
  return out;
}

const LINE = "#4a2430";
const HAIR = {
  base: "#7a4038",
  shade: "#51283a",
  deep: "#3a1d30",
  light: "#b0694c",
  ring: "#e6a573",
};
const SKIN = { base: "#ffe3d2", shade: "#f0b3a4", line: "#a8574f" };
const KNIT = { base: "#f6e6d3", shade: "#d9b9ab", deep: "#b48f90", line: "#8d6266" };

/** Draws her in a space 1000 high, in which the sill lies at 720. */
export function drawTraveller(cx: CanvasRenderingContext2D, pose: Pose) {
  // By day the sky lights her, in the evening it colors her, and at night only the lamp does.
  const day = blend([1, 0.97, 0.95], pose.sky.map((v) => v / Math.max(0.2, ...pose.sky)), 0.45);
  const now = blend(day.map((v) => v * 0.98), [0.6, 0.43, 0.42], pose.dark).map((v) =>
    Math.round(v * 40) / 40
  );
  if (now.some((v, i) => v !== tint[i])) {
    tint = now;
    lit.clear();
  }
  const t = pose.time;
  const breath = Math.sin(t * 1.15);
  const fill = (d: string, paint: Paint, bend?: Move) => {
    cx.beginPath();
    trace(cx, d, bend);
    cx.fillStyle = typeof paint === "string" ? under(paint) : paint;
    cx.fill();
  };
  const line = (d: string, width: number, color: string, bend?: Move) => {
    cx.beginPath();
    trace(cx, d, bend);
    cx.lineWidth = width;
    cx.strokeStyle = under(color);
    cx.stroke();
  };
  /** A flat shape with a line round it, and what is drawn only inside it. */
  const shape = (
    d: string,
    paint: Paint,
    color: string,
    inside?: () => void,
    bend?: Move,
    width = 1.7,
  ) => {
    fill(d, paint, bend);
    if (inside) {
      cx.save();
      cx.beginPath();
      trace(cx, d, bend);
      cx.clip();
      inside();
      cx.restore();
    }
    line(d, width, color, bend);
  };
  // The carriage rocks with the shader, hardly to be seen.
  cx.translate(pose.rock[0] * -1000, pose.rock[1] * 1000);
  cx.lineCap = "round";
  cx.lineJoin = "round";

  // The draught moves hair more the farther it hangs from the head.
  const hang: Move = (x, y) => {
    const far = Math.max(0, y - 400) / 330;
    return [
      x + far * far * (5 * Math.sin(t * 0.9 + y * 0.012) + 2.5 * Math.sin(t * 1.7 + x * 0.05)),
      y + breath * 1.2,
    ];
  };
  const chest: Move = (x, y) => [
    x + breath * 1.3 * Math.max(0, 1 - Math.abs(y - 600) / 160),
    y - breath * 1.6 * Math.max(0, 1 - Math.max(0, y - 520) / 260),
  ];

  // ---- The long hair behind her ----
  shape(
    "M 262 330 C 205 350 186 430 190 510 C 192 575 168 625 158 690 C 152 735 164 775 150 812 C 176 800 186 782 190 764 C 192 790 186 812 176 834 C 204 816 216 792 220 768 C 226 790 224 806 220 822 C 246 796 258 750 262 700 C 270 620 296 560 318 500 L 340 380 Z",
    HAIR.shade,
    LINE,
    () => {
      fill(
        "M 250 380 C 214 440 226 530 214 600 C 206 660 186 700 192 764 C 220 700 236 650 244 590 C 252 530 262 470 290 430 Z",
        HAIR.base,
        hang,
      );
      line("M 226 420 C 206 500 216 580 196 660 C 186 700 180 730 184 770", 1.4, HAIR.deep, hang);
      line("M 206 470 C 200 560 178 620 172 690 C 170 730 172 750 166 780", 1.4, HAIR.deep, hang);
      line("M 262 470 C 250 560 240 640 226 700 C 220 730 222 750 220 768", 1.4, HAIR.deep, hang);
      line("M 244 440 C 232 530 232 590 218 650", 2, HAIR.light, hang);
    },
    hang,
  );

  // ---- Body: a wide knitted sweater ----
  const rib = (d: string, width = 1.3) => line(d, width, KNIT.shade, chest);
  shape(
    "M 268 498 C 232 510 206 540 196 592 C 182 660 176 760 182 860 L 430 880 C 420 800 428 730 420 660 C 414 600 402 544 376 516 C 350 498 300 490 268 498 Z",
    KNIT.base,
    KNIT.line,
    () => {
      fill(
        "M 268 498 C 232 510 206 540 196 592 C 182 660 176 760 182 860 L 300 880 C 268 790 262 700 276 620 C 282 570 270 530 290 500 Z",
        KNIT.shade,
        chest,
      );
      fill("M 360 690 C 340 760 340 820 360 890 L 440 890 L 440 700 Z", KNIT.shade, chest);
      for (let i = 0; i < 6; i++) {
        const x = 332 + i * 17;
        rib(`M ${x} 520 C ${x + 10} 600 ${x + 12} 700 ${x + 4} 840`);
      }
    },
    chest,
  );
  // The far arm comes out behind the book.
  shape(
    "M 392 556 C 420 588 446 650 490 684 L 476 716 C 440 712 408 690 388 650 Z",
    KNIT.shade,
    KNIT.line,
    undefined,
    chest,
  );

  // ---- The blanket on her lap ----
  const cloth = blend(pose.other, [0.36, 0.3, 0.5], 0.5);
  const plaid = css(blend(cloth, [1, 0.94, 0.88], 0.42));
  const cover =
    "M 172 838 C 220 800 300 782 380 780 C 440 776 500 758 556 756 C 606 754 640 776 652 818 C 664 868 664 940 672 1010 C 680 1130 670 1270 684 1420 L 140 1420 C 152 1270 146 1130 150 1010 C 148 940 154 872 172 838 Z";
  shape(cover, css(cloth), LINE, () => {
    // The pattern goes over the knee and falls with the cloth.
    for (let i = 0; i < 6; i++) {
      const x = 216 + i * 74;
      const top = 806 - i * 12;
      line(
        `M ${x} ${top} C ${x + 8} 850 ${x + 30} 930 ${x + 28 + i * 6} 1010 L ${
          x + 26 + i * 7
        } 1420`,
        i % 2 ? 3 : 10,
        plaid,
      );
    }
    line("M 150 884 C 260 840 440 838 550 806 C 600 796 636 812 662 850", 10, plaid);
    line("M 150 922 C 270 876 450 872 556 846 C 604 838 640 856 668 896", 3, plaid);
    line("M 150 968 C 280 918 450 912 560 892 C 610 884 646 904 672 944", 10, plaid);
    const dusk = "rgba(44,16,54,0.24)";
    fill(
      "M 172 838 C 240 850 330 856 420 850 C 510 846 566 880 588 1010 L 560 1420 L 130 1420 L 150 1010 Z",
      dusk,
    );
    fill("M 380 780 C 420 806 470 806 520 780 C 500 812 440 830 390 812 Z", dusk);
    fill("M 600 762 C 634 800 640 890 642 1010 L 640 1420 L 690 1420 L 670 790 Z", dusk);
    fill("M 300 1010 C 330 940 360 900 420 876 C 390 920 372 960 366 1010 Z", dusk);
    line("M 402 790 C 440 806 486 800 520 782", 1.5, "rgba(44,16,54,0.55)");
    line("M 420 876 C 380 900 340 940 322 990", 1.4, "rgba(44,16,54,0.5)");
    line("M 566 792 C 590 840 602 910 604 980", 1.4, "rgba(44,16,54,0.5)");
  });

  // ---- Neck, collar, and the hair that falls in front ----
  cx.save();
  cx.translate(318, 378 - breath * 1.4);
  shape(
    "M -22 40 C -18 70 -22 100 -40 128 C -10 150 40 146 58 128 C 40 112 34 92 34 66 Z",
    SKIN.base,
    SKIN.line,
    () => fill("M -30 30 L 60 60 L 40 92 C 20 96 4 108 -6 136 L -50 136 Z", SKIN.shade),
    undefined,
    1.4,
  );
  cx.restore();
  shape(
    "M 258 508 C 262 488 280 480 300 484 C 326 494 352 494 372 484 C 386 486 392 500 386 514 C 360 534 296 536 262 526 C 256 522 256 514 258 508 Z",
    KNIT.base,
    KNIT.line,
    () => {
      fill("M 256 510 C 290 528 350 526 392 502 L 392 540 L 250 540 Z", KNIT.shade, chest);
      for (let i = 0; i < 11; i++) {
        line(`M ${268 + i * 11} 486 L ${266 + i * 11.4} 532`, 1.1, KNIT.deep, chest);
      }
    },
    chest,
  );
  shape(
    "M 268 440 C 250 500 268 560 262 620 C 260 650 254 670 262 690 C 276 684 296 670 302 640 C 304 590 296 540 306 480 Z",
    HAIR.base,
    LINE,
    () => {
      fill(
        "M 268 440 C 250 500 268 560 262 620 C 260 660 250 680 256 700 L 268 690 C 264 660 282 600 276 540 L 284 460 Z",
        HAIR.shade,
        hang,
      );
      line("M 290 480 C 284 550 296 610 286 670", 2, HAIR.light, hang);
      line("M 280 470 C 272 550 284 600 274 690", 1.2, HAIR.deep, hang);
    },
    hang,
  );

  // ---- The head ----
  const tilt = mix(0.13, -0.05, pose.look) + pose.nod * 0.03 + 0.008 * Math.sin(t * 0.4);
  cx.save();
  cx.translate(306, 470 - breath * 1.4);
  cx.rotate(tilt);
  cx.translate(12, -92);

  // The face from the side.
  const face =
    "M 40 -84 C 58 -70 66 -44 64.5 -18 C 63.5 -7 62.5 -1 64 6 C 65.6 13 70.5 19.5 74.6 25 C 76 28 73.4 30.8 68.6 32 C 67 33.5 67.5 37 69.5 40 C 71 42.8 69.5 44.6 67 45.8 C 68.8 47.4 69 50.4 67 52.6 C 64.6 54.6 63.6 57 64 61 C 64.8 68 63 75.5 56.5 80 C 49 84 39 80.4 29 74 C 13 64 -1 54 -12 40 L -30 -20 L 0 -90 Z";
  shape(
    face,
    SKIN.base,
    SKIN.line,
    () => {
      fill(
        "M -30 -90 L 70 -90 L 66 -26 C 52 -22 40 -16 30 -2 C 24 18 20 40 26 60 C 32 72 44 80 58 82 L 20 96 L -40 40 Z",
        "rgba(240,150,140,0.34)",
      );
      const blush = cx.createRadialGradient(42, 33, 0, 42, 33, 17);
      blush.addColorStop(0, under("rgba(255,110,110,0.5)"));
      blush.addColorStop(1, under("rgba(255,110,110,0)"));
      cx.fillStyle = blush;
      cx.fillRect(20, 14, 46, 40);
    },
    undefined,
    1.5,
  );
  // The light of the window runs along her profile.
  cx.save();
  cx.beginPath();
  trace(cx, face);
  cx.clip();
  cx.beginPath();
  trace(
    cx,
    "M 64.5 -30 C 63.5 -7 62.5 -1 64 6 C 65.6 13 70.5 19.5 74.6 25 C 76 28 73.4 30.8 68.6 32 C 67 33.5 67.5 37 69.5 40 C 71 42.8 69.5 44.6 67 45.8 C 68.8 47.4 69 50.4 67 52.6 C 64.6 54.6 63.6 57 64 61 C 64.8 68 63 75.5 56.5 80",
  );
  cx.lineWidth = 6;
  cx.strokeStyle = css(blend(pose.sky, [1, 1, 1], 0.35), 0.55 * (1 - 0.7 * pose.dark));
  cx.stroke();
  cx.restore();
  // Mouth.
  line("M 66.6 46 C 63 47.6 60 47.4 56.6 45.6", 1.5, "#a4433f");

  // The eye. Open, the lashes make an arch; over the book or in a blink they sink into a soft bow.
  const open = (1 - pose.blink) * mix(0.2, 1, pose.look);
  const at = (closed: number, wide: number) => mix(closed, wide, open).toFixed(2);
  const back = at(16, 6);
  const middle = at(21, -8);
  const front = at(15, -4);
  cx.save();
  cx.beginPath();
  trace(
    cx,
    `M 31 ${back} C 36 ${middle} 48 ${middle} 57 ${front} C 59 12 57 18 53 22 C 46 24 37 22 31 ${back} Z`,
  );
  cx.clip();
  fill("M 20 -20 L 70 -20 L 70 40 L 20 40 Z", "#fffaf6");
  const down = mix(5, 0, pose.look);
  const iris = cx.createLinearGradient(0, -8 + down, 0, 24 + down);
  iris.addColorStop(0, under("#3b2238"));
  iris.addColorStop(0.45, under("#7b4a5c"));
  iris.addColorStop(1, under("#f0b090"));
  const dot = (x: number, y: number, rx: number, ry: number, paint: Paint) => {
    cx.beginPath();
    cx.ellipse(x, y + down, rx, ry, 0, 0, 7);
    cx.fillStyle = paint;
    cx.fill();
  };
  dot(48.5, 8, 7.8, 15, iris);
  dot(49.5, 7, 3.4, 7.5, under("#2a1428"));
  dot(50.8, 0.8, 2.8, 4.2, "#ffffff");
  dot(45, 15.5, 1.7, 2.2, "#ffffff");
  fill(
    `M 28 -24 L 64 -24 L 62 ${Number(front) + 8} C 50 ${Number(middle) + 7} 38 ${
      Number(middle) + 7
    } 28 ${Number(back) + 5} Z`,
    "rgba(90,40,70,0.26)",
  );
  cx.restore();
  // The skin of the lid, the upper lashes with their tips to the front, and a thin line below.
  if (open < 0.95) {
    fill(
      `M 31 ${back} C 36 ${middle} 48 ${middle} 57 ${front} C 56 -8 34 -10 31 ${back} Z`,
      SKIN.base,
    );
  }
  fill(
    `M 27 ${Number(back) + 0.5} C 35 ${Number(middle) - 1.5} 48 ${Number(middle) - 2.5} 58 ${
      Number(front) - 1.5
    } C 61 ${Number(front) - 1} 64 ${Number(front) - 2.5} 67 ${at(18, -9)} C 66 ${
      at(20.5, -4)
    } 62 ${Number(front) + 3} 58 ${Number(front) + 2.6} C 48 ${Number(middle) + 2.8} 37 ${
      Number(middle) + 2
    } 30 ${Number(back) + 1.5} Z`,
    "#3a1a2a",
  );
  line(`M 53 ${at(18.5, -5)} L 59 ${at(25, -10)}`, 1.5, "#3a1a2a");
  line(
    `M 32 ${Number(back) + 0.5} C 29 ${Number(back) + 1.5} 27 ${Number(back) + 1} 25 ${
      Number(back) - 1
    }`,
    1.5,
    "#3a1a2a",
  );
  if (open > 0.5) line("M 38 21.6 C 43 23.6 48 23.4 52 21.4", 1.1, "#8a4a4a");
  line(`M 34 ${at(3, -9)} C 41 ${at(4, -13)} 49 ${at(3, -13)} 56 ${at(1, -10)}`, 1, SKIN.line);
  const brow = -26 - 4 * pose.look;
  line(`M 29 ${brow + 5} C 36 ${brow - 3} 47 ${brow - 7} 59 ${brow - 5}`, 1.9, HAIR.shade);

  // ---- Hair over the head ----
  const sway: Move = (x, y) => {
    const far = Math.max(0, y + 20) / 100;
    return [x + far * (1.6 * Math.sin(t * 1.1 + x * 0.06) + 0.8 * Math.sin(t * 2.3 + x * 0.1)), y];
  };
  const cap =
    "M 66 -44 C 62 -92 24 -122 -26 -118 C -80 -112 -110 -66 -108 -8 C -108 46 -118 96 -112 150 C -108 180 -104 200 -108 224 C -92 206 -84 184 -80 160 C -76 176 -76 190 -80 204 C -62 184 -52 150 -46 112 C -40 128 -36 140 -36 156 C -22 130 -16 100 -14 70 C -10 40 -4 20 6 0 C 24 -14 44 -34 66 -44 Z";
  shape(cap, HAIR.base, LINE, () => {
    fill(
      "M -26 -120 C -84 -114 -114 -66 -110 -8 C -110 46 -122 96 -114 150 L -108 224 C -94 200 -92 160 -90 120 C -90 40 -86 -50 -34 -100 Z",
      HAIR.shade,
      sway,
    );
    fill(
      "M -46 112 C -52 60 -40 10 -10 -20 L 10 -4 C -6 30 -12 60 -14 80 L -36 160 Z",
      HAIR.shade,
      sway,
    );
    // The ring of light.
    fill(
      "M -90 -40 C -76 -66 -50 -82 -14 -84 L -14 -66 L -22 -74 L -32 -56 L -42 -68 L -54 -46 L -62 -56 L -72 -34 L -78 -44 L -88 -24 Z",
      HAIR.ring,
      sway,
    );
    for (
      const d of [
        "M -20 -116 C -64 -90 -88 -40 -86 30 C -86 80 -88 120 -82 160",
        "M -14 -117 C -48 -90 -66 -46 -62 20 C -60 60 -62 90 -66 130",
        "M -8 -117 C -20 -90 -34 -56 -34 -20",
        "M 0 -116 C 10 -96 14 -70 8 -36",
        "M 4 -115 C 30 -100 44 -80 46 -54",
      ]
    ) line(d, 1.2, HAIR.deep, sway);
  }, sway);
  // The fringe in strands that end in points.
  for (
    const [d, paint] of [
      [
        "M -2 -100 C 26 -96 58 -70 68 -44 C 73 -30 73 -14 68 2 C 64 -14 56 -26 44 -36 C 48 -26 50 -14 47 -1 C 38 -18 26 -28 12 -36 Z",
        HAIR.base,
      ],
      ["M -10 -98 C 16 -80 30 -50 30 -22 C 30 -12 28 -2 24 8 C 16 -10 2 -30 -14 -44 Z", HAIR.base],
      [
        "M -22 -92 C -2 -70 10 -36 10 0 C 11 40 6 76 16 118 C -2 98 -12 64 -14 30 C -16 -6 -24 -40 -40 -62 Z",
        HAIR.base,
      ],
    ] as const
  ) shape(d, paint, HAIR.deep, undefined, sway, 1.2);
  fill(
    "M 14 -76 C 28 -72 42 -62 52 -50 L 46 -47 L 42 -50 L 38 -42 L 32 -54 L 25 -48 L 21 -60 L 12 -54 L 9 -66 L 1 -58 L -2 -76 Z",
    HAIR.ring,
    sway,
  );
  line("M 20 -82 C 40 -68 56 -48 60 -26", 1.1, HAIR.deep, sway);
  line("M 4 -60 C 16 -44 22 -28 23 -8", 1.1, HAIR.deep, sway);
  line("M -8 -40 C -2 0 -4 50 6 92", 1.1, HAIR.deep, sway);
  line("M 38 -58 C 48 -48 54 -40 57 -32", 2, HAIR.light, sway);
  line("M -4 -20 C 2 10 0 40 4 62", 2, HAIR.light, sway);

  // Loose single hairs, which the draught takes first.
  const loose: Move = (x, y) => {
    const [a, b] = sway(x, y);
    return [a + Math.max(0, y + 40) / 60 * 1.5 * Math.sin(t * 1.9 + x), b];
  };
  line("M 34 -90 C 62 -78 80 -52 78 -18", 1, HAIR.base, loose);
  line("M 58 -56 C 70 -30 66 0 58 14", 1, HAIR.shade, loose);
  line("M 8 -10 C 22 30 20 80 30 112", 1, HAIR.base, loose);
  line("M -100 -50 C -122 10 -118 90 -134 150", 1, HAIR.shade, loose);
  line("M -40 -114 C -76 -118 -104 -90 -116 -50", 1, HAIR.shade, loose);

  // ---- Headphones ----
  const tone = blend(pose.cloth, [1, 0.96, 0.92], 0.3);
  line("M -28 6 C -44 -44 -40 -92 -8 -119", 9, LINE);
  line("M -28 6 C -44 -44 -40 -92 -8 -119", 6, "#f7ece2");
  line("M -33 -4 C -45 -46 -41 -90 -14 -115", 1.4, "#cdb5b0");
  cx.save();
  cx.translate(-26, 20);
  cx.rotate(-0.12);
  for (
    const [rx, ry, dx, paint] of [
      [22, 29, 4, "#5a3444"],
      [21, 28, -1, css(blend(tone, [0.2, 0.05, 0.2], 0.28))],
      [16.5, 23, -3, css(tone)],
    ] as const
  ) {
    cx.beginPath();
    cx.ellipse(dx, 0, rx, ry, 0, 0, 7);
    cx.fillStyle = under(paint);
    cx.fill();
    cx.lineWidth = 1.5;
    cx.strokeStyle = under(LINE);
    cx.stroke();
  }
  line("M -14 -10 C -12 -17 -7 -20 -2 -20", 2.4, "rgba(255,255,255,0.75)");
  cx.restore();
  cx.restore();

  // ---- The book, the near arm and the hands ----
  book(cx, pose, fill, line, shape);
  shape(
    "M 250 560 C 226 580 216 630 226 690 C 236 744 270 776 320 778 C 370 778 420 764 462 742 C 470 730 466 710 454 702 C 414 712 372 716 344 706 C 330 690 330 640 320 600 C 310 566 280 546 250 560 Z",
    KNIT.base,
    KNIT.line,
    () => {
      fill(
        "M 250 560 C 226 580 216 630 226 690 C 236 744 270 776 320 778 C 370 778 420 764 462 742 L 462 730 C 400 752 330 752 292 720 C 262 692 262 610 280 556 Z",
        KNIT.shade,
        chest,
      );
      for (let i = 0; i < 5; i++) {
        rib(
          `M ${270 + i * 11} 572 C ${276 + i * 11} 630 ${274 + i * 13} 690 ${318 + i * 10} ${
            742 - i * 6
          }`,
        );
      }
      line("M 344 706 C 326 712 316 722 310 736", 1.5, KNIT.line, chest);
      line("M 334 690 C 318 694 306 702 300 712", 1.5, KNIT.line, chest);
    },
    chest,
  );
  // The cuff.
  shape(
    "M 440 702 C 450 698 462 700 468 708 C 476 720 476 734 468 744 C 458 750 446 750 440 746 C 446 732 446 716 440 702 Z",
    KNIT.base,
    KNIT.line,
    () => {
      for (let i = 0; i < 4; i++) {
        line(`M 440 ${710 + i * 9} L 474 ${707 + i * 9.5}`, 1.1, KNIT.deep);
      }
    },
  );
  // The hand: the thumb on the page, the fingers under the cover.
  shape(
    "M 466 712 C 478 706 490 700 500 692 C 506 686 512 684 515 688 C 517 693 511 702 502 709 C 512 710 524 712 532 716 C 537 720 534 725 528 725 C 532 729 528 734 522 733 C 523 738 517 741 511 739 C 498 744 480 744 468 738 Z",
    SKIN.base,
    SKIN.line,
    () => fill("M 466 728 C 490 736 510 734 534 722 L 534 746 L 466 746 Z", SKIN.shade),
    undefined,
    1.4,
  );
  line("M 502 709 C 496 712 490 713 485 713", 1.2, SKIN.line);
  line("M 528 725 C 518 726 510 725 504 722", 1.1, SKIN.line);
  line("M 522 733 C 514 734 508 732 503 729", 1.1, SKIN.line);

  light(cx, pose);
}

type Fill = (d: string, paint: Paint, bend?: Move) => void;
type Line = (d: string, width: number, color: string, bend?: Move) => void;
type Shape = (
  d: string,
  paint: Paint,
  color: string,
  inside?: () => void,
  bend?: Move,
  width?: number,
) => void;

function book(cx: CanvasRenderingContext2D, pose: Pose, fill: Fill, line: Line, shape: Shape) {
  cx.save();
  cx.translate(526, 712);
  cx.rotate(-0.12);
  const jacket = css(blend(pose.cloth, [0.45, 0.2, 0.35], 0.35));
  shape(
    "M -62 -34 C -40 -44 -16 -40 0 -26 C 18 -42 46 -46 74 -38 L 82 22 C 54 14 26 18 6 32 C -14 20 -38 18 -58 26 Z",
    jacket,
    LINE,
  );
  shape(
    "M -58 -38 C -38 -47 -14 -43 1 -29 L 5 26 C -12 14 -36 12 -55 20 Z",
    "#fff4e2",
    LINE,
    () => {
      fill("M 1 -29 L 5 26 L -14 16 L -16 -40 Z", "#e6c9b6");
      for (let i = 0; i < 7; i++) {
        line(
          `M -50 ${-32 + i * 7} C -38 ${-36 + i * 7} -26 ${-36 + i * 7} -16 ${-31 + i * 7}`,
          1.1,
          "#b3918a",
        );
      }
    },
    undefined,
    1.3,
  );
  shape(
    "M 1 -29 C 18 -45 46 -49 72 -41 L 78 16 C 52 8 24 12 5 26 Z",
    "#fff9ec",
    LINE,
    () => {
      fill("M 1 -29 L 5 26 L 16 18 L 13 -38 Z", "#ecd2bf");
      for (let i = 0; i < 7; i++) {
        line(
          `M ${18 + i * 0.6} ${-34 + i * 7} C 32 ${-41 + i * 7} 48 ${-41 + i * 7} ${64 + i * 0.6} ${
            -36 + i * 7
          }`,
          1.1,
          "#b3918a",
        );
      }
    },
    undefined,
    1.3,
  );
  if (pose.page >= 0) {
    // A page goes over from right to left.
    const a = Math.PI * pose.page;
    const x = 72 * Math.cos(a);
    const up = 46 * Math.sin(a);
    shape(
      `M 1 -29 C ${x * 0.3} ${-44 - up * 0.7} ${x * 0.7} ${-46 - up} ${x} ${-39 - up} L ${
        x * 1.06
      } ${17 - up} C ${x * 0.7} ${10 - up * 0.8} ${x * 0.3} ${12 - up * 0.4} 5 26 Z`,
      "#fffdf4",
      LINE,
      undefined,
      undefined,
      1.2,
    );
  }
  cx.restore();
}

/** Lays the light of the hour and of the lamp over all that is drawn. */
function light(cx: CanvasRenderingContext2D, pose: Pose) {
  cx.save();
  cx.globalCompositeOperation = "source-atop";
  const all = (paint: Paint) => {
    cx.fillStyle = paint;
    cx.fillRect(100, 200, 640, 1230);
  };
  // Her back and her lap lie in the shade of the compartment.
  const away = cx.createLinearGradient(400, 0, 150, 0);
  away.addColorStop(0, "rgba(46,12,30,0)");
  away.addColorStop(1, `rgba(46,12,30,${mix(0.34, 0.3, pose.dark)})`);
  all(away);
  const low = cx.createLinearGradient(0, 640, 0, 1000);
  low.addColorStop(0, "rgba(24,7,16,0)");
  low.addColorStop(0.45, `rgba(24,7,16,${mix(0.3, 0.46, pose.dark)})`);
  low.addColorStop(1, "rgba(24,7,16,0.86)");
  const window_ = cx.createLinearGradient(600, 520, 330, 470);
  window_.addColorStop(0, css(pose.sky, 0.3 * (1 - pose.dark * 0.5)));
  window_.addColorStop(1, css(pose.sky, 0));
  all(window_);
  const lamp = cx.createRadialGradient(160, 250, 10, 160, 250, 400);
  lamp.addColorStop(0, `rgba(255,170,80,${0.52 * pose.lamp})`);
  lamp.addColorStop(0.45, `rgba(255,140,60,${0.17 * pose.lamp})`);
  lamp.addColorStop(1, "rgba(255,130,50,0)");
  all(lamp);
  all(low);
  cx.restore();
}

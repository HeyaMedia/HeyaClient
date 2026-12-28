import type { CanvasRenderingContext2D } from "nsh";
import { drawHead } from "./head";
import {
  blend,
  css,
  type Fill,
  HAIR,
  KNIT,
  lightUp,
  LINE,
  type Line,
  mix,
  type Move,
  type Paint,
  type Shape,
  SKIN,
  trace,
  under,
} from "./ink";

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

/** Draws her in a space 1000 high, in which the sill lies at 720. */
export function drawTraveller(cx: CanvasRenderingContext2D, pose: Pose) {
  // By day the sky lights her, in the evening it colors her, and at night only the lamp does.
  const day = blend([1, 0.97, 0.95], pose.sky.map((v) => v / Math.max(0.2, ...pose.sky)), 0.45);
  const now = blend(day.map((v) => v * 0.98), [0.6, 0.43, 0.42], pose.dark).map((v) =>
    Math.round(v * 40) / 40
  );
  lightUp(now);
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
  // The far arm lies behind her body, and comes out at the book.
  shape(
    "M 340 520 C 392 526 416 566 432 606 C 446 644 464 668 492 686 L 476 718 C 440 716 400 700 372 660 Z",
    KNIT.shade,
    KNIT.line,
    undefined,
    chest,
  );

  shape(
    "M 276 498 C 250 512 226 534 216 584 C 204 654 196 760 198 860 L 430 880 C 420 800 428 730 420 660 C 414 600 402 544 376 516 C 350 498 300 490 268 498 Z",
    KNIT.base,
    KNIT.line,
    () => {
      fill(
        "M 276 498 C 250 512 226 534 216 584 C 204 654 196 760 198 860 L 300 880 C 268 790 262 700 276 620 C 282 570 270 530 290 500 Z",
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

  const arm = () => {
    shape(
      "M 256 552 C 236 588 228 640 234 694 C 242 744 274 774 322 776 C 372 776 420 764 462 742 C 470 730 466 710 454 702 C 414 712 376 716 350 706 C 334 686 326 640 312 598 C 302 568 282 544 256 552 Z",
      KNIT.base,
      // Its top runs into the shoulder without a line.
      "rgba(0,0,0,0)",
      () => {
        fill(
          "M 256 540 C 236 588 228 640 234 694 C 242 744 274 774 322 776 C 372 776 420 764 462 742 L 462 730 C 400 752 334 752 298 720 C 270 692 266 620 280 540 Z",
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
    line(
      "M 246 580 C 234 616 230 656 234 694 C 242 744 274 774 322 776 C 372 776 420 764 462 742",
      1.7,
      KNIT.line,
      chest,
    );
    line(
      "M 454 702 C 414 712 376 716 350 706 C 334 686 326 640 312 598 C 309 589 305 581 300 574",
      1.7,
      KNIT.line,
      chest,
    );
  };
  arm();

  // ---- Neck, collar, and the hair that falls in front ----
  cx.save();
  cx.translate(318, 378 - breath * 1.4);
  shape(
    "M -20 30 C -14 66 -18 100 -34 128 C -10 150 36 146 50 128 C 36 112 29 92 30 56 Z",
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
    "M 262 390 C 248 470 266 550 260 616 C 257 646 250 664 254 688 C 274 672 290 654 295 624 C 300 576 288 520 300 390 Z",
    HAIR.base,
    LINE,
    () => {
      fill(
        "M 262 390 C 248 470 266 550 260 616 C 257 650 246 680 252 700 L 262 690 C 262 660 280 600 274 540 L 278 390 Z",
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

  drawHead(cx, { fill, line, shape }, pose);
  cx.restore();

  // ---- The book, the near arm and the hands ----
  book(cx, pose, fill, line, shape);
  // The forearm lies before the book, the rest of the arm behind the hair.
  cx.save();
  cx.beginPath();
  cx.rect(200, 692, 300, 120);
  cx.clip();
  arm();
  cx.restore();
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

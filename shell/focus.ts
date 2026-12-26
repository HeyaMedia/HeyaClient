import { cleanup, effect, signal, untracked, type ViewRef, windowSize } from "nsh";
import { current, type Entry } from "../store";
import { reduceMotion } from "../theme";

// The ten-foot layout moves the keyboard focus with the arrow keys to the
// nearest control in that direction: along a rail, down a grid, up to the bar.
// Controls register here; the shell binds the keys while the layout is on.
// A page that the bar, a menu or a sidebar opens takes the focus the same way.

export type Direction = "left" | "right" | "up" | "down";
interface Target {
  node?: ViewRef;
  enabled: () => boolean;
  start?: () => boolean;
  area?: () => ViewRef | undefined;
}
const targets = new Set<Target>();
let focused: Target | null = null;
let bar: ViewRef | undefined;

/**
 * Lets the arrow keys reach a control: give its view `ref`, `onFocus` and
 * `onBlur`. `start` marks the control a newly opened page focuses first,
 * such as the selected sidebar item. `area` is the group that stands for the
 * control when the keys look for the nearest one.
 */
export function focusTarget(
  enabled: () => boolean = () => true,
  start?: () => boolean,
  area?: () => ViewRef | undefined,
) {
  const target: Target = { enabled, start, area };
  targets.add(target);
  cleanup(() => {
    targets.delete(target);
    if (focused === target) focused = null;
  });
  return {
    ref: (node: ViewRef) => {
      target.node = node;
    },
    onFocus: () => {
      focused = target;
      wanted = undefined;
    },
    onBlur: () => {
      if (focused === target) focused = null;
    },
  };
}

type Box = { x: number; y: number; w: number; h: number };
/**
 * The best box from `from` towards `direction`: ahead of it, nearest along
 * the direction, and close to its row or column. Without `from`, the first
 * box in reading order within `view`.
 */
export function nearest(from: Box | null, boxes: Box[], direction: Direction, view?: Box): number {
  let best = -1;
  let score = Infinity;
  boxes.forEach((b, i) => {
    let s: number;
    if (!from) {
      if (
        view &&
        (b.y + b.h <= view.y || b.y >= view.y + view.h || b.x + b.w <= view.x ||
          b.x >= view.x + view.w)
      ) return;
      // Rows of about a control's height, then left to right.
      s = Math.floor(b.y / 32) * 100000 + b.x;
    } else {
      const across = direction === "left" || direction === "right";
      // How far ahead the box starts, and how far it sits off the line of travel.
      const ahead = direction === "right"
        ? b.x - (from.x + from.w)
        : direction === "left"
        ? from.x - (b.x + b.w)
        : direction === "down"
        ? b.y - (from.y + from.h)
        : from.y - (b.y + b.h);
      const middle = (n: number, size: number) => n + size / 2;
      const moved = across
        ? middle(b.x, b.w) - middle(from.x, from.w)
        : middle(b.y, b.h) - middle(from.y, from.h);
      const forward = direction === "right" || direction === "down" ? moved > 1 : moved < -1;
      if (ahead < -Math.min(across ? from.w : from.h, across ? b.w : b.h) / 2 || !forward) return;
      const overlap = across
        ? Math.min(from.y + from.h, b.y + b.h) - Math.max(from.y, b.y)
        : Math.min(from.x + from.w, b.x + b.w) - Math.max(from.x, b.x);
      const off = across
        ? Math.abs(middle(b.y, b.h) - middle(from.y, from.h))
        : Math.abs(middle(b.x, b.w) - middle(from.x, from.w));
      // A box in line with the focus wins over a nearer one off to the side.
      s = Math.max(0, ahead) + off * (overlap > 0 ? 1 : 3);
    }
    if (s < score) {
      score = s;
      best = i;
    }
  });
  return best;
}

type Measured = Awaited<ReturnType<ViewRef["measure"]>>;
const box = (m: Measured): Box | null =>
  m &&
  { x: m.pagePosition.x, y: m.pagePosition.y, w: m.bounds.size.width, h: m.bounds.size.height };
const shows = (b: Box | null): b is Box => !!b && b.w > 0 && b.h > 0;

/** The top bar's view: the focus that enters a page skips its controls. */
export function topBar(node: ViewRef) {
  bar = node;
}

/**
 * Runs `open` and moves the keyboard focus into the page it opens: onto the
 * control marked `start`, else the first control below the bar in reading
 * order. Tab then continues from there, not from the window's start. A page
 * that keeps its route, or restores a focus of its own, keeps its focus.
 */
export function enterPage(open: () => void) {
  const before = untracked(current);
  open();
  const page = untracked(current);
  if (page === before) return;
  entered = page;
  void land(page);
}

// A page that a card, a row or a link opens takes the focus as a whole. Tab continues at its
// first control, and Space still pauses the music, as no control has the focus.
const areas: { take: () => void; box: () => Promise<Box | null> }[] = [];
let entered: Entry | undefined;
/** The page whose area waits for the focus, until someone moves it. */
let wanted: Entry | undefined;

/**
 * The part of the window that holds a page beside its menus. It is a stop of the Tab key only
 * while it has the focus. The innermost area on screen counts.
 */
export function pageArea() {
  const stop = signal(false);
  let node: ViewRef | undefined;
  const area = {
    box: async () => box((await node?.measure()) ?? null),
    take: () => {
      if (!node) return;
      stop.set(true);
      queueMicrotask(() => {
        if (wanted === untracked(current)) node?.focus();
        else stop.set(false);
      });
    },
  };
  areas.push(area);
  cleanup(() => {
    areas.splice(areas.indexOf(area), 1);
    node = undefined;
  });
  return {
    ref: (view: ViewRef) => {
      node = view;
      // The page's content can come after the page.
      if (wanted && wanted === untracked(current)) queueMicrotask(area.take);
    },
    focusable: stop,
    onBlur: () => {
      stop.set(false);
      // An area that goes away with its loading page leaves the focus to the next one.
      if (areas.at(-1) === area) setTimeout(() => areas.includes(area) && (wanted = undefined), 0);
    },
  };
}

/** Gives each page that opens the focus, unless a control on it takes it. Call it once. */
export function followPages() {
  let shown = untracked(current);
  effect(() => {
    const page = current();
    if (page === shown) return;
    shown = page;
    const before = focused;
    wanted = undefined;
    // A reader and a search field see to their own focus.
    const { route } = page;
    if (route.page === "reader" || page.area === "Search") return;
    if (route.page === "section" && route.name === "Search") return;
    setTimeout(() => {
      // After Back, the control that opened the other page gets the focus again.
      if (untracked(current) !== page || entered === page || page.focus) return;
      if (focused && focused !== before) return;
      wanted = page;
      areas.at(-1)?.take();
    }, 0);
  });
}
async function land(page: Entry) {
  // Measuring waits for the new page to mount and lay out.
  const top = box((await bar?.measure()) ?? null);
  // The outermost area leaves out what stands beside every page, such as the queue.
  const side = await areas[0]?.box();
  const list = [...targets].filter((t) => t.node && t.enabled());
  const shown = (await Promise.all(list.map((t) => t.node!.measure()))).map(box);
  if (untracked(current) !== page || page.focus) return;
  const marked = list.findIndex((t, i) => t.start?.() && shows(shown[i]));
  const below = top ? top.y + top.h : 0;
  const view = {
    x: side?.x ?? 0,
    y: below,
    w: side?.w || windowSize().width,
    h: windowSize().height - below,
  };
  const candidates = list.filter((_, i) => shows(shown[i]));
  const next = marked >= 0
    ? list[marked]
    : candidates[nearest(null, shown.filter(shows), "down", view)];
  if (!next?.node) return;
  next.node.focus();
  next.node.reveal({ vertical: "nearest", horizontal: "nearest", animated: false });
}

const place = (t: Target) => t.area?.() ?? t.node;

/** Moves the keyboard focus to the nearest control towards `direction`; `view` bounds the first pick. */
export async function moveFocus(direction: Direction, view: Box) {
  const from = focused;
  const list = [...targets].filter((t) => t.node && t !== from && t.enabled());
  const [origin, ...boxes] = await Promise.all([
    from && place(from)?.measure() || null,
    ...list.map((t) => place(t)!.measure()),
  ]);
  const shown = boxes.map(box);
  const candidates = list.filter((_, i) => shows(shown[i]));
  const at = nearest(box(origin), shown.filter(shows), direction, view);
  const next = candidates[at]?.node;
  if (!next) return;
  next.focus();
  next.reveal({ vertical: "nearest", horizontal: "nearest", animated: !reduceMotion() });
}

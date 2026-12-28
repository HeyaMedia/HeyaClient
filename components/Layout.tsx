import {
  type AnimatedValue,
  cleanup,
  computed,
  effect,
  type JSX,
  Scroll,
  type ScrollRef,
  signal,
  Storage,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { toneScope } from "./ArtTone";
import { capitals, number, said, t } from "../i18n";
import { sameCard } from "../api/alike";
import { current, type Entry, horizontal } from "../store";
import {
  compact,
  gap,
  handheld,
  ink,
  inset,
  radius,
  reduceMotion,
  rounding,
  row,
  slab,
  spill,
  type,
  width,
} from "../theme";
import { Button, Circle, Tap } from "./Controls";
import { Icon } from "./Icon";
import { StripArrows, stripStop } from "./StripArrows";

// A screen that loads more as its page nears the end registers here.
const ends = new WeakMap<Entry, () => void>();
export function onPageEnd(page: Entry, load: () => void) {
  ends.set(page, load);
  cleanup(() => {
    if (ends.get(page) === load) ends.delete(page);
  });
}
/**
 * What scrolls fades out toward the bars above and below it. A list that starts right under
 * its own tools fades only below, so its first row stays clear.
 */
export const softEnds = (above = true) => {
  // A mask takes only parts of its height, and the bars leave about this much of the window.
  const part = (points: number) => (points / Math.max(300, windowSize().height - 150)) * 100;
  return "linear-gradient(to bottom, " +
    (above ? "#00000000 0%, #000000 " + part(34).toFixed(2) + "%" : "#000000 0%") +
    ", #000000 " + (100 - part(36)).toFixed(2) + "%, #00000000 100%)";
};

export function Page(p: {
  children: JSX.Element;
  id?: string;
  flush?: boolean;
  scrollValue?: AnimatedValue;
  onOffset?: (y: number) => void;
  restoreAfterLayout?: boolean;
  /** Where the scroll place is kept, for a column that looks the same on several pages. */
  places?: Record<string, number>;
}) {
  const page = untracked(current);
  const id = p.id ?? "page";
  const places = p.places ?? page.offsets;
  const offset = places[id] ?? 0;
  const padTop = p.flush ? 0 : 30;
  const padBottom = 46;
  const waitForContent = !!p.restoreAfterLayout && offset > 0;
  let restoring = waitForContent;
  let viewport = 0;
  let content = 0;
  let scroll: ScrollRef | undefined;
  function restore() {
    if (!restoring || !scroll || !viewport || content + padTop + padBottom < viewport + offset) {
      return;
    }
    restoring = false;
    scroll.scrollTo({ y: offset, animated: false });
  }
  return (
    <Scroll
      testID={id}
      style={{ flex: 1, minWidth: 0, maskImage: softEnds() }}
      scrollValue={p.scrollValue}
      contentOffset={{ y: offset }}
      ref={waitForContent
        ? (node) => {
          scroll = node;
          restore();
        }
        : undefined}
      onLayout={waitForContent
        ? (e) => {
          viewport = e.bounds.size.height;
          restore();
        }
        : undefined}
      onWheel={waitForContent
        ? () => {
          restoring = false;
        }
        : undefined}
      onScrollDragStart={waitForContent
        ? () => {
          restoring = false;
        }
        : undefined}
      onScroll={(e) => {
        if (restoring && Math.abs(e.offset.y - offset) < 1) restoring = false;
        if (!restoring) places[id] = e.offset.y;
        p.onOffset?.(e.offset.y);
        if (e.offset.y + e.size.height * 2 >= e.contentSize.height) ends.get(page)?.();
      }}
      // The end of a fast scroll falls within the pause between two events.
      onScrollEnd={(e) => {
        if (!restoring) places[id] = e.offset.y;
      }}
      // A column on several pages takes over the exact place, so it reads each step.
      scrollEventThrottle={p.places ? 1 : 64}
      keyboardShouldPersistTaps="handled"
      contentStyle={{
        paddingHorizontal: p.flush ? 0 : inset(),
        paddingTop: padTop,
        paddingBottom: padBottom,
      }}
    >
      {waitForContent
        ? (
          <View
            onLayout={(e) => {
              content = e.bounds.size.height;
              restore();
            }}
          >
            {p.children}
          </View>
        )
        : p.children}
    </Scroll>
  );
}
export function scrollGuard() {
  const key = {};
  cleanup(() => horizontal.delete(key));
  return { onMouseEnter: () => horizontal.add(key), onMouseLeave: () => horizontal.delete(key) };
}
// Rails that someone opened to a grid, or closed to a row, by ID.
const openKey = "heya.rails.open";
const chosen = signal<Readonly<Record<string, boolean>>>({});
void Storage.getItem(openKey).catch(() => null).then((saved) => {
  try {
    const kept: unknown = JSON.parse(saved ?? "null");
    if (!kept || typeof kept !== "object") return;
    chosen.set(
      Object.fromEntries(Object.entries(kept).filter(([, on]) => typeof on === "boolean")),
    );
  } catch { /* A damaged value leaves every rail as it starts. */ }
});
/** Whether a rail shows all of its items in rows below each other. `usual` holds until someone chooses. */
export const isOpen = (id: string, usual = false) => chosen()[id] ?? usual;
/** Shows all items of a rail in rows below each other, or goes back to one row. */
export function OpenButton(p: { id: string; title: string; usual?: boolean }) {
  const tone = toneScope();
  const open = () => isOpen(p.id, p.usual);
  return (
    <Circle
      id={p.id + "-open"}
      label={open()
        ? t("Show {title} in one row", { title: p.title })
        : t("Show all of {title}", { title: p.title })}
      icon="grid"
      selected={open()}
      color={open() ? tone().accent : ink.secondary}
      press={() => {
        const all = { ...untracked(chosen), [p.id]: !untracked(open) };
        chosen.set(all);
        void Storage.setItem(openKey, JSON.stringify(all)).catch(() => {});
      }}
      size={17}
    />
  );
}

const firstCells = 24;
const moreCells = 40;
/** The items of an open rail. Many cards come in parts, so the page answers meanwhile. */
export function OpenRail<T>(p: {
  id: string;
  items: readonly T[];
  itemWidth: number;
  keyOf: (t: T) => string;
  cell: (t: T) => JSX.Element;
  end?: JSX.Element;
  /** Reads more items. The button below the rows asks for them. */
  more?: () => void;
}) {
  const page = untracked(current);
  const key = "open-" + untracked(() => p.id);
  // Whoever opens a card and comes back finds the same rows.
  const count = signal(Math.max(firstCells, page.offsets[key] ?? 0));
  const shown = computed(() => p.items.slice(0, count()));
  effect(() => {
    const now = count();
    if (now >= p.items.length) return;
    const timer = setTimeout(() => count.set(page.offsets[key] = now + moreCells), 30);
    return () => clearTimeout(timer);
  });
  // The cards grow a little, so that the rows end where the page does.
  const room = signal(0);
  const cell = () => {
    const across = Math.floor((room() + gap() + 1) / (p.itemWidth + gap()));
    return across > 0 ? Math.floor((room() - gap() * (across - 1)) / across) : p.itemWidth;
  };
  const ended = computed(() => !!p.end && shown().length === p.items.length);
  const asks = computed(() => !!p.more && !!p.end);
  return (
    <View style={{ gap: 14 }}>
      <View
        testID={p.id}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: gap(),
          rowGap: gap() + 4,
          paddingVertical: 6,
        }}
        onLayout={(e) => room.set(e.bounds.size.width)}
      >
        <Each of={shown()} key={p.keyOf}>
          {(entry) => <View style={{ width: cell() }}>{p.cell(entry())}</View>}
        </Each>
        {ended() ? <View style={{ width: cell() }}>{p.end}</View> : null}
      </View>
      {asks()
        ? (
          <View style={row}>
            <Button small id={p.id + "-more"} label={t("Show more")} press={() => p.more?.()} />
          </View>
        )
        : null}
    </View>
  );
}

// A rail longer than this draws only the cells near the view.
const drawnAll = 48;
export function Rail<T>(p: {
  title: string;
  id: string;
  items: readonly T[];
  itemWidth: number;
  cell: (t: T) => JSX.Element;
  keyOf: (t: T) => string;
  /** Fields of an item that its card does not show. A change there keeps the card. */
  unseen?: readonly string[];
  more?: () => void;
  /** Sit inside a padded column instead of spanning the page. */
  flush?: boolean;
  /** A control beside the scroll buttons, such as a filter. */
  extra?: JSX.Element;
  /** The old client's heading: mono uppercase with an accent note and a rule. Default on. */
  mono?: boolean;
  note?: string;
  /** The scroll came within a viewport of the end, or the items fit: read more. */
  onEnd?: () => void;
  /** A cell after the items, such as a tile for those on their way. */
  end?: JSX.Element;
  /** The items are on their way: empty tiles hold their place until the first one is here. */
  waiting?: boolean;
}) {
  // A phone swipes its rows.
  const open = computed(() => !handheld() && isOpen(p.id));
  const mono = p.mono ?? true;
  const page = untracked(current);
  const guard = scrollGuard();
  let scroll: ScrollRef | undefined;
  const x = signal(page.offsets[p.id] ?? 0);
  const viewport = signal(width());
  const step = () => p.itemWidth + gap();
  const pad = () => (p.flush ? 0 : inset());
  const count = () => p.items.length + (p.end ? 1 : 0);
  const max = computed(() => Math.max(0, count() * step() - gap() + pad() * 2 - viewport()));
  // A long rail draws the cells from a viewport before the view to two past
  // it, moving a viewport at a time; padding stands in for the others.
  const per = computed(() => Math.max(1, Math.ceil(viewport() / step())));
  const at = computed(() => Math.max(0, Math.floor((x() - pad()) / step() / per()) - 1) * per());
  const long = computed(() => p.items.length > drawnAll);
  const from = computed(() => (long() ? Math.min(at(), p.items.length) : 0));
  const to = computed(() => (long() ? Math.min(p.items.length, at() + 4 * per()) : p.items.length));
  // A refresh brings new copies of the same items. Their cards stay as they are.
  let cards = new Map<string, T>();
  const drawn = computed(() => {
    const items = (long() ? p.items.slice(from(), to()) : p.items).map((item) => {
      const before = cards.get(p.keyOf(item));
      return before !== undefined && sameCard(before, item, p.unseen) ? before : item;
    });
    cards = new Map(items.map((item) => [p.keyOf(item), item]));
    return items;
  });
  const last = computed(() => !!p.end && to() === p.items.length);
  const waiting = computed(() => !!p.waiting && !p.items.length);
  effect(() => {
    if (p.onEnd && !open() && (x() > 0 || !max()) && max() - x() < viewport()) untracked(p.onEnd);
  });
  function move(direction: number) {
    const next = stripStop({
      x: x(),
      max: max(),
      step: step(),
      room: viewport() - pad() * 2 + gap(),
      direction,
    });
    scroll?.scrollTo({ x: next, animated: !reduceMotion() });
  }
  return (
    <View style={{ marginTop: p.flush ? 0 : compact() ? 14 : 20, gap: 7 }}>
      <View
        style={[row, {
          paddingLeft: pad(),
          paddingRight: p.flush ? 0 : Math.max(8, inset() - 10),
          minHeight: 45,
          gap: 4,
          // On a phone the controls go below a title that needs the row.
          flexWrap: handheld() ? "wrap" : undefined,
        }]}
      >
        {p.more
          ? (
            <Tap
              id={p.id + "-heading"}
              label={p.title}
              press={() => p.more?.()}
              style={[row, {
                gap: 5,
                flexShrink: handheld() ? 0 : 1,
                maxWidth: "100%",
                borderRadius: 5,
                minHeight: 42,
              }]}
              hover={{ opacity: 0.8 }}
            >
              <Heading title={p.title} mono={mono} note={p.note} />
              {/* In a narrow row "See all" says it already, and the title needs the room. */}
              {p.extra && compact() ? null : <Icon name="right" color={ink.muted} size={16} />}
            </Tap>
          )
          : (
            <View
              testID={p.id + "-heading"}
              style={{
                flexShrink: handheld() ? 0 : 1,
                maxWidth: "100%",
                // As high as a heading with a link: a row that wraps does not center it.
                ...(handheld() && { minHeight: 42, justifyContent: "center" as const }),
              }}
            >
              <Heading title={p.title} mono={mono} note={p.note} />
            </View>
          )}
        {handheld()
          ? p.extra ? <View style={[row, { marginLeft: "auto" }]}>{p.extra}</View> : null
          : (
            <>
              <View style={{ flex: 1 }} />
              {p.extra ?? null}
            </>
          )}
        {max() > 1 && !open() && !handheld()
          ? <StripArrows id={p.id} title={p.title} x={x()} max={max()} move={move} />
          : null}
        {(max() > 1 || open()) && !handheld() ? <OpenButton id={p.id} title={p.title} /> : null}
      </View>
      {mono
        ? (
          <View
            style={{
              height: 1,
              backgroundColor: ink.rule,
              marginHorizontal: pad(),
              marginBottom: 8,
            }}
          />
        )
        : null}
      {open() && !waiting()
        ? (
          <View style={{ paddingHorizontal: pad() }}>
            <OpenRail
              id={p.id}
              items={p.items}
              itemWidth={p.itemWidth}
              keyOf={p.keyOf}
              cell={p.cell}
              end={p.end}
              more={p.onEnd}
            />
          </View>
        )
        : waiting()
        ? (
          <View
            accessible
            accessibilityLabel={t("Loading {title}", { title: p.title })}
            accessibilityState={{ busy: true }}
            style={{
              flexDirection: "row",
              gap: gap(),
              paddingLeft: pad(),
              paddingVertical: 6,
              overflow: "hidden",
            }}
          >
            <Each of={Array.from({ length: per() + 1 }, (_, i) => i)}>
              {() => (
                <View
                  style={{
                    width: p.itemWidth,
                    aspectRatio: 1,
                    flexShrink: 0,
                    ...rounding.card,
                    backgroundColor: ink.surface,
                    ...slab(),
                  }}
                />
              )}
            </Each>
          </View>
        )
        : (
          <Scroll
            {...guard}
            testID={p.id}
            ref={(v) => {
              scroll = v;
            }}
            horizontal
            scrollbar={false}
            snapToInterval={step()}
            contentOffset={{ x: page.offsets[p.id] ?? 0 }}
            onLayout={(e) => viewport.set(e.bounds.size.width)}
            onScroll={(e) => {
              x.set(e.offset.x);
              page.offsets[p.id] = e.offset.x;
            }}
            scrollEventThrottle={48}
            style={spill.row}
            contentStyle={{
              flexDirection: "row",
              gap: gap(),
              paddingLeft: pad() + from() * step(),
              paddingRight: pad() + (count() - to() - (last() ? 1 : 0)) * step(),
              paddingTop: spill.content.paddingTop + 6,
              paddingBottom: spill.content.paddingBottom + 6,
              alignItems: "flex-start",
            }}
          >
            <Each of={drawn()} key={p.keyOf}>
              {(entry) => <View style={{ width: p.itemWidth }}>{p.cell(entry())}</View>}
            </Each>
            {last() ? <View style={{ width: p.itemWidth }}>{p.end}</View> : null}
          </Scroll>
        )}
    </View>
  );
}
export function Heading(p: { title: string; mono?: boolean; note?: string; count?: number }) {
  const tone = toneScope();
  // In a narrow row the note moves below the title, and a long title wraps,
  // so neither runs under the controls beside the heading.
  return p.mono
    ? (
      <View
        style={[row, {
          flexWrap: "wrap",
          columnGap: 12,
          rowGap: 3,
          flexShrink: 1,
          paddingVertical: compact() ? 4 : 0,
        }]}
      >
        <Text
          role="header"
          style={[
            type.mono,
            {
              flexShrink: 1,
              fontSize: 12.5,
              letterSpacing: compact() ? 2 : 2.8,
              fontWeight: 650,
              color: ink.text,
            },
          ]}
        >
          {capitals(p.title)}
        </Text>
        {p.count != null
          ? <Text style={[type.mono, { color: tone().accent, fontSize: 12.5 }]}>{p.count}</Text>
          : null}
        {p.note
          ? (
            <Text style={[type.mono, { color: tone().accent, letterSpacing: 0.4, fontSize: 12 }]}>
              {p.note}
            </Text>
          )
          : null}
      </View>
    )
    : (
      <Text role="header" style={[type.section, { flexShrink: 1, fontSize: compact() ? 19 : 22 }]}>
        {p.title}
      </Text>
    );
}
/**
 * A row of chips. `keys`, parallel to `items`, tells chips with the same label
 * apart: `active`, the chip's ID and `choose` then use the key, not the label.
 */
export function FilterBar(
  p: {
    items: string[];
    keys?: string[];
    /** How much each choice finds, by key. */
    counts?: Record<string, number | string>;
    active: string;
    choose: (s: string) => void;
  },
) {
  const tone = toneScope();
  // Scroll only this row to the active chip. `reveal` would also move the
  // page, which jumps a detail page down to its season picker.
  let scroll: ScrollRef | undefined;
  const found = (key: string) => p.counts?.[key];
  const shownCount = (n: number | string) => typeof n === "number" ? number(n) : n;
  let viewport = 0;
  let chip = { x: 0, width: 0 };
  const show = () => {
    if (!scroll || !viewport || chip.x + chip.width <= viewport - 8) return;
    scroll.scrollTo({ x: Math.max(0, chip.x + chip.width - viewport + 24), animated: false });
  };
  return (
    <Scroll
      {...scrollGuard()}
      ref={(v) => {
        scroll = v;
      }}
      onLayout={(e) => {
        viewport = e.bounds.size.width;
        show();
      }}
      horizontal
      scrollbar={false}
      contentStyle={{
        flexDirection: "row",
        gap: 6,
        padding: handheld() ? 4 : 5,
        alignItems: "center",
      }}
      style={{ flexShrink: 0 }}
    >
      <Each
        of={p.items.map((label, i) => ({
          label: p.keys ? label : said(label),
          key: p.keys?.[i] ?? label,
        }))}
      >
        {(opt) => (
          <View
            onLayout={(e) => {
              if (opt().key !== p.active) return;
              chip = { x: e.bounds.origin.x, width: e.bounds.size.width };
              show();
            }}
          >
            <Tap
              label={opt().label +
                (found(opt().key) === undefined ? "" : ", " + shownCount(found(opt().key)!))}
              id={"filter-" + opt().key}
              selected={opt().key === p.active}
              press={() => p.choose(opt().key)}
              style={[
                row,
                {
                  height: handheld() ? 44 : 40,
                  borderRadius: radius.round,
                  paddingHorizontal: 16,
                  backgroundColor: opt().key === p.active ? ink.selected : ink.surface,
                },
              ]}
            >
              <Text
                style={[type.label, {
                  color: opt().key === p.active ? tone().accent : ink.secondary,
                  maxWidth: 220,
                  numberOfLines: 1,
                }]}
              >
                {opt().label}
              </Text>
              {found(opt().key) === undefined
                ? null
                : (
                  <Text style={[type.time, { marginLeft: 7, color: ink.muted }]}>
                    {shownCount(found(opt().key)!)}
                  </Text>
                )}
            </Tap>
          </View>
        )}
      </Each>
    </Scroll>
  );
}

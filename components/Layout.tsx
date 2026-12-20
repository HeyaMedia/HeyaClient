import {
  Scroll,
  Text,
  View,
  cleanup,
  computed,
  signal,
  untracked,
  type AnimatedValue,
  type JSX,
  type ScrollRef,
} from "nsh";
import { current, horizontal, type Entry } from "../store";
import { compact, gap, ink, inset, radius, reduceMotion, row, type, width } from "../theme";
import { Circle, Tap } from "./Controls";
import { Icon } from "./Icon";

// A screen that loads more as its page nears the end registers here.
const ends = new WeakMap<Entry, () => void>();
export function onPageEnd(page: Entry, load: () => void) {
  ends.set(page, load);
  cleanup(() => {
    if (ends.get(page) === load) ends.delete(page);
  });
}
export function Page(p: {
  children: JSX.Element;
  id?: string;
  flush?: boolean;
  scrollValue?: AnimatedValue;
  onOffset?: (y: number) => void;
}) {
  const page = untracked(current);
  const id = p.id ?? "page";
  return (
    <Scroll
      testID={id}
      style={{ flex: 1, minWidth: 0 }}
      scrollValue={p.scrollValue}
      contentOffset={{ y: page.offsets[id] ?? 0 }}
      onScroll={(e) => {
        page.offsets[id] = e.offset.y;
        p.onOffset?.(e.offset.y);
        if (e.offset.y + e.size.height * 2 >= e.contentSize.height) ends.get(page)?.();
      }}
      scrollEventThrottle={64}
      keyboardShouldPersistTaps="handled"
      contentStyle={{
        paddingHorizontal: p.flush ? 0 : inset(),
        paddingTop: p.flush ? 0 : 30,
        paddingBottom: 46,
      }}
    >
      {p.children}
    </Scroll>
  );
}
export function scrollGuard() {
  const key = {};
  cleanup(() => horizontal.delete(key));
  return { onMouseEnter: () => horizontal.add(key), onMouseLeave: () => horizontal.delete(key) };
}
export function Rail<T>(p: {
  title: string;
  id: string;
  items: readonly T[];
  itemWidth: number;
  cell: (t: T, index: number) => JSX.Element;
  keyOf: (t: T) => string;
  more?: () => void;
  /** Sit inside a padded column instead of spanning the page. */
  flush?: boolean;
  /** A control beside the scroll buttons, such as a collapse toggle. */
  extra?: JSX.Element;
  /** The old client's heading: mono uppercase with an accent note and a rule. Default on. */
  mono?: boolean;
  note?: string;
}) {
  const mono = p.mono ?? true;
  const page = untracked(current);
  const guard = scrollGuard();
  let scroll: ScrollRef | undefined;
  const x = signal(page.offsets[p.id] ?? 0);
  const viewport = signal(width());
  const step = () => p.itemWidth + gap();
  const pad = () => (p.flush ? 0 : inset());
  const max = computed(() => Math.max(0, p.items.length * step() - gap() + pad() * 2 - viewport()));
  function move(direction: number) {
    const n = Math.max(1, Math.floor((viewport() - pad() * 2 + gap()) / step()));
    const next = Math.max(0, Math.min(max(), (Math.round(x() / step()) + direction * n) * step()));
    scroll?.scrollTo({ x: next, animated: !reduceMotion() });
  }
  return (
    <View style={{ marginTop: p.flush ? 0 : compact() ? 14 : 20, gap: 7 }}>
      <View
        style={[row, { paddingLeft: pad(), paddingRight: p.flush ? 0 : Math.max(8, inset() - 10), minHeight: 45, gap: 4 }]}
      >
        {p.more ? (
          <Tap
            id={p.id + "-heading"}
            label={p.title}
            press={() => p.more?.()}
            style={[row, { gap: 5, flexShrink: 1, borderRadius: 5, minHeight: 42 }]}
            hover={{ opacity: 0.8 }}
          >
            <Heading title={p.title} mono={mono} note={p.note} />
            <Icon name="right" color={ink.muted} size={16} />
          </Tap>
        ) : (
          <View testID={p.id + "-heading"} style={{ flexShrink: 1 }}>
            <Heading title={p.title} mono={mono} note={p.note} />
          </View>
        )}
        <View style={{ flex: 1 }} />
        {p.extra ?? null}
        {max() > 1 ? (
          <View style={row}>
            <Circle
              id={p.id + "-prev"}
              label={"Previous " + p.title}
              icon="left"
              disabled={x() < 2}
              press={() => move(-1)}
              size={18}
            />
            <Circle
              id={p.id + "-next"}
              label={"More " + p.title}
              icon="right"
              disabled={x() >= max() - 2}
              press={() => move(1)}
              size={18}
            />
          </View>
        ) : null}
      </View>
      {mono ? <View style={{ height: 1, backgroundColor: ink.rule, marginHorizontal: pad(), marginBottom: 8 }} /> : null}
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
        contentStyle={{
          flexDirection: "row",
          gap: gap(),
          paddingHorizontal: pad(),
          paddingVertical: 6,
          alignItems: "flex-start",
        }}
      >
        <Each of={p.items} key={p.keyOf}>
          {(t, i) => <View style={{ width: p.itemWidth }}>{p.cell(t(), i())}</View>}
        </Each>
      </Scroll>
    </View>
  );
}
export function Heading(p: { title: string; mono?: boolean; note?: string; count?: number }) {
  // In a narrow row the note moves below the title, and a long title wraps,
  // so neither runs under the controls beside the heading.
  return p.mono ? (
    <View style={[row, { flexWrap: "wrap", columnGap: 12, rowGap: 3, flexShrink: 1, paddingVertical: compact() ? 4 : 0 }]}>
      <Text
        role="header"
        style={[
          type.mono,
          { flexShrink: 1, fontSize: 12.5, letterSpacing: compact() ? 2 : 2.8, fontWeight: 650, color: ink.text },
        ]}
      >
        {p.title.toUpperCase()}
      </Text>
      {p.count != null ? <Text style={[type.mono, { color: ink.accent, fontSize: 12.5 }]}>{p.count}</Text> : null}
      {p.note ? <Text style={[type.mono, { color: ink.accent, letterSpacing: 0.4, fontSize: 12 }]}>{p.note}</Text> : null}
    </View>
  ) : (
    <Text role="header" style={[type.section, { flexShrink: 1, fontSize: compact() ? 19 : 22 }]}>
      {p.title}
    </Text>
  );
}
/**
 * A row of chips. `keys`, parallel to `items`, tells chips with the same label
 * apart: `active`, the chip's ID and `choose` then use the key, not the label.
 */
export function FilterBar(p: { items: string[]; keys?: string[]; active: string; choose: (s: string) => void }) {
  // Scroll only this row to the active chip. `reveal` would also move the
  // page, which jumps a detail page down to its season picker.
  let scroll: ScrollRef | undefined;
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
      contentStyle={{ flexDirection: "row", gap: 6, padding: 5, alignItems: "center" }}
      style={{ flexShrink: 0 }}
    >
      <Each of={p.items.map((label, i) => ({ label, key: p.keys?.[i] ?? label }))}>
        {(opt) => (
          <View
            onLayout={(e) => {
              if (opt().key !== p.active) return;
              chip = { x: e.bounds.origin.x, width: e.bounds.size.width };
              show();
            }}
          >
            <Tap
              label={opt().label}
              id={"filter-" + opt().key}
              selected={opt().key === p.active}
              press={() => p.choose(opt().key)}
              style={[
                row,
                {
                  height: 40,
                  borderRadius: radius.round,
                  paddingHorizontal: 16,
                  backgroundColor: opt().key === p.active ? ink.selected : ink.surface,
                },
              ]}
            >
              <Text style={[type.label, { color: opt().key === p.active ? ink.accent : ink.secondary }]}>
                {opt().label}
              </Text>
            </Tap>
          </View>
        )}
      </Each>
    </Scroll>
  );
}

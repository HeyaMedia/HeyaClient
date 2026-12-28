import { type JSX, keymap, PanResponder, Text, untracked, View } from "nsh";
import { capitals, inside, plain, said, t, tx } from "../../i18n";
import { closeReader, current, selectView } from "../../store";
import type { Book } from "../../model";
import {
  center,
  compact,
  curve,
  fill,
  handheld,
  ink,
  radius,
  rounding,
  row,
  type,
} from "../../theme";
import { Circle, Tap } from "../Controls";

export function readerPanel() {
  const route = untracked(current).route;
  return {
    tab: () => {
      const page = current();
      return page.route === route ? page.views?.["reader-panel"] || undefined : undefined;
    },
    choose: (value: string | undefined) => {
      selectView(
        "reader-panel",
        value ?? "",
        "",
        value ? "panel-" + value.toLowerCase() : "reader-panel",
        true,
      );
    },
    scroll: () => {
      const page = untracked(current);
      return {
        contentOffset: { y: page.offsets["reader-panel"] ?? 0 },
        onScroll: (event: { offset: { y: number } }) => {
          page.offsets["reader-panel"] = event.offset.y;
        },
      };
    },
  };
}

/**
 * The reader around a book's pages: a bar with the title and the reader's tools,
 * the pages with a side panel (contents, bookmarks, display), and a footer with
 * the place and page turns. The panel covers the pages in a compact window.
 */
export function Frame(p: {
  book: Book;
  kind: string;
  /** The place in words: "Page 3 of 9". */
  place: string;
  fraction: number;
  tools?: JSX.Element;
  marked: boolean;
  mark: () => void;
  /** The panel's tabs and the open one; none open hides it. */
  tabs: string[];
  tab: string | undefined;
  choose: (tab: string | undefined) => void;
  panel: JSX.Element;
  previous: () => void;
  next: () => void;
  /** The page turn buttons' names: "Previous page", "Next chapter"… */
  turns?: [string, string];
  canPrevious: boolean;
  canNext: boolean;
  /** Under the pages, above the footer: a comic's page strip. */
  strip?: JSX.Element;
  /** The pages' background. */
  stage: string;
  children: JSX.Element;
}) {
  const turns = () => p.turns ?? [t("Previous page"), t("Next page")];
  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: ink.page }}>
      <View
        style={[
          row,
          {
            gap: compact() ? 4 : 10,
            minHeight: 58,
            paddingHorizontal: compact() ? 6 : 14,
            borderBottomWidth: 1,
            borderColor: ink.rule,
            backgroundColor: ink.nav,
          },
        ]}
      >
        <Circle id="close-book" label={t("Close book")} icon="back" press={closeReader} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={[type.title, { numberOfLines: 1 }]}>{p.book.title}</Text>
          <Text style={[type.mono, { fontSize: 10, numberOfLines: 1 }]}>
            {capitals(p.kind)}
            {"  ·  "}
            {p.book.author.toUpperCase()}
          </Text>
        </View>
        {p.tools ?? null}
        <Circle
          id="reader-bookmark"
          label={p.marked ? t("Remove bookmark") : t("Add bookmark")}
          icon={p.marked ? "check" : "bookmark"}
          selected={p.marked}
          press={p.mark}
        />
        <Each of={[current().key]} key={String}>
          {() => (
            <Circle
              id="reader-panel"
              label={p.tab
                ? t("Hide {tab}", { tab: inside(said(p.tab)) })
                : t("Show {tabs}", { tabs: inside(said(p.tabs[0])) })}
              icon="queue"
              selected={!!p.tab}
              press={() => p.choose(p.tab ? undefined : p.tabs[0])}
            />
          )}
        </Each>
      </View>
      <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
        <View
          {...(untracked(handheld) ? swipes(p) : {})}
          style={{ flex: 1, minWidth: 0, backgroundColor: p.stage }}
        >
          {p.children}
        </View>
        {p.tab
          ? (
            <View
              style={[
                compact() ? fill : { width: 340 },
                {
                  backgroundColor: compact() ? ink.page : ink.sidebar,
                  borderLeftWidth: 1,
                  borderColor: ink.rule,
                  paddingTop: 8,
                },
              ]}
            >
              <View style={[row, { paddingRight: 6 }]}>
                <View style={{ flex: 1, minWidth: 0, paddingLeft: 10, paddingVertical: 4 }}>
                  <Each of={[current().key]} key={String}>
                    {() => (
                      <Segments
                        id="panel"
                        label={t("Panel")}
                        items={p.tabs}
                        active={p.tab ?? ""}
                        choose={p.choose}
                      />
                    )}
                  </Each>
                </View>
                <Circle
                  id="close-panel"
                  label={t("Close {tab}", { tab: inside(said(p.tab)) })}
                  icon="close"
                  size={16}
                  press={() => p.choose(undefined)}
                />
              </View>
              <View style={{ flex: 1, minHeight: 0 }}>{p.panel}</View>
            </View>
          )
          : null}
      </View>
      {p.strip ?? null}
      <View
        style={[
          row,
          {
            gap: 12,
            minHeight: 54,
            paddingHorizontal: compact() ? 6 : 14,
            borderTopWidth: 1,
            borderColor: ink.rule,
            backgroundColor: ink.nav,
          },
        ]}
      >
        <Circle
          id="turn-previous"
          label={turns()[0]}
          icon="left"
          disabled={!p.canPrevious}
          press={p.previous}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
          <View style={[row, { gap: 10 }]}>
            <Text
              testID="reader-place"
              style={[type.mono, {
                flex: 1,
                color: ink.secondary,
                letterSpacing: 0.8,
                numberOfLines: 1,
              }]}
            >
              {p.place}
            </Text>
            <Text style={[type.mono, { color: ink.accent }]}>{Math.round(p.fraction * 100)}%</Text>
          </View>
          <Meter fraction={p.fraction} />
        </View>
        <Circle
          id="turn-next"
          label={turns()[1]}
          icon="right"
          disabled={!p.canNext}
          press={p.next}
        />
      </View>
    </View>
  );
}

function Meter(p: { fraction: number }) {
  return (
    <View
      accessible
      role="progressbar"
      accessibilityLabel={tx("how much of the book is read", "Read")}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(p.fraction * 100) }}
      style={{ height: 3, borderRadius: 2, backgroundColor: ink.track, overflow: "hidden" }}
    >
      <View
        style={{
          width: `${Math.min(1, Math.max(0, p.fraction)) * 100}%` as const,
          height: 3,
          backgroundColor: ink.primary,
        }}
      />
    </View>
  );
}

/** A row in a reader panel: an entry of contents, a bookmark, a page. */
export function PanelRow(p: {
  id: string;
  label: string;
  note?: string;
  depth?: number;
  current?: boolean;
  press: () => void;
  extra?: JSX.Element;
}) {
  return (
    <View style={row}>
      <Tap
        id={p.id}
        label={p.label}
        selected={p.current}
        press={p.press}
        style={[
          row,
          {
            flex: 1,
            minWidth: 0,
            gap: 10,
            minHeight: 44,
            paddingVertical: 8,
            paddingLeft: 12 + (p.depth ?? 0) * 16,
            paddingRight: 10,
            ...rounding.button,
            backgroundColor: p.current ? ink.selected : ink.clear,
          },
        ]}
      >
        <Text
          style={[type.label, {
            flex: 1,
            color: p.current ? ink.accent : ink.text,
            numberOfLines: 2,
          }]}
        >
          {p.label}
        </Text>
        {p.note ? <Text style={[type.mono, { fontSize: 10.5 }]}>{p.note}</Text> : null}
      </Tap>
      {p.extra ?? null}
    </View>
  );
}

/** What a reader panel says when a list has nothing in it. */
export function PanelNote(p: { text: string }) {
  return <Text style={[type.body, { paddingHorizontal: 16, paddingVertical: 12 }]}>{p.text}</Text>;
}

/** A labelled group of choices in the display panel. */
export function Setting(p: { label: string; children: JSX.Element }) {
  return (
    <View style={{ gap: 8, paddingHorizontal: 14, alignItems: "flex-start" }}>
      <Text style={[type.mono, { fontSize: 10 }]}>{capitals(p.label)}</Text>
      {p.children}
    </View>
  );
}

/** One choice of a few, side by side: a panel's tabs, a theme, a page fit. */
export function Segments(p: {
  id: string;
  label: string;
  items: string[];
  active: string;
  choose: (item: string) => void;
}) {
  return (
    <View
      accessibilityLabel={p.label}
      style={[row, {
        alignSelf: "flex-start",
        gap: 2,
        padding: 2,
        ...rounding.button,
        backgroundColor: ink.surface,
      }]}
    >
      <Each of={p.items}>
        {(item) => (
          <Tap
            id={p.id + "-" + plain(item()).toLowerCase().replace(/ /g, "-")}
            label={said(item())}
            selected={item() === p.active}
            press={() => p.choose(item())}
            style={[
              center,
              {
                minHeight: 40,
                paddingHorizontal: 12,
                borderRadius: radius.button - 2,
                borderCurve: curve(),
                backgroundColor: item() === p.active ? ink.selected : ink.clear,
              },
            ]}
          >
            <Text
              style={[type.label, {
                fontSize: 13,
                color: item() === p.active ? ink.accent : ink.secondary,
              }]}
            >
              {said(item())}
            </Text>
          </Tap>
        )}
      </Each>
    </View>
  );
}

/** A tool shown as a glyph, such as the zoom buttons: its label is its accessible name. */
export function Glyph(
  p: { id: string; label: string; glyph: string; press: () => void; disabled?: boolean },
) {
  return (
    <Tap
      id={p.id}
      label={p.label}
      press={p.press}
      disabled={p.disabled}
      style={[center, { width: 40, height: 44, ...rounding.button }]}
    >
      <Text style={[type.label, { fontSize: 19, fontWeight: 500 }]}>{p.glyph}</Text>
    </Tap>
  );
}

/** On a phone a swipe turns the page: to the left for the page on the right. */
const swipes = (p: {
  previous: () => void;
  next: () => void;
  canPrevious: boolean;
  canNext: boolean;
}) =>
  PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 40) return;
      if (g.dx < 0) {
        if (p.canNext) p.next();
      } else if (p.canPrevious) p.previous();
    },
  }).panHandlers;

/**
 * Turns pages from a pointer: a press on the left or right edge of the pages.
 * The zones are hidden from assistive technology and the Tab order, which use
 * the footer's buttons and the page keys.
 */
export function TurnZones(p: { left: () => void; right: () => void }) {
  const zone = (side: "left" | "right") => (
    <View
      testID={"zone-" + side}
      accessibilityElementsHidden
      onPress={side === "left" ? p.left : p.right}
      style={[
        { position: "absolute", top: 0, bottom: 0, width: "16%", cursor: "pointer" },
        side === "left" ? { left: 0 } : { right: 0 },
      ]}
    />
  );
  return (
    <>
      {zone("left")}
      {zone("right")}
    </>
  );
}

/**
 * Binds the page keys while the reader shows: the arrows turn the way they point
 * (`left` and `right`), Space and Page Down go on, Shift+Space and Page Up go back,
 * Home and End go to the first and last page. Inactive while a field has the focus.
 */
export function pageKeys(h: {
  left: () => void;
  right: () => void;
  next: () => void;
  previous: () => void;
  first: () => void;
  last: () => void;
  extra?: Record<string, () => void>;
}) {
  keymap.bind(
    {
      left: () => h.left(),
      right: () => h.right(),
      space: () => h.next(),
      pagedown: () => h.next(),
      "shift+space": () => h.previous(),
      pageup: () => h.previous(),
      home: () => h.first(),
      end: () => h.last(),
      ...h.extra,
    },
    { when: "notEditing", repeat: true, overFocused: "pointer" },
  );
}

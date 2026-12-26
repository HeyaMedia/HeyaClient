import {
  computed,
  effect,
  Image,
  List,
  type ListRef,
  Scroll,
  type ScrollRef,
  signal,
  Text,
  View,
} from "nsh";
import { capitals, later, t } from "../../i18n";
import type { Book } from "../../model";
import { bookmarks, readingPlace, toggleBookmark } from "../../reading";
import { center, compact, curve, ink, rounding, row, type } from "../../theme";
import { Tap } from "../Controls";
import { Heading } from "../Layout";
import { type OpenedBook, pageImages, pageStart, type ReaderPlace } from "./file";
import {
  Frame,
  pageKeys,
  PanelNote,
  PanelRow,
  readerPanel,
  Segments,
  Setting,
  TurnZones,
} from "./Frame";
import { direction, fit, spread } from "./settings";

/**
 * Groups pages into what shows at once: each page alone, or pairs after the
 * cover, with a wide page (already a spread) alone.
 */
const single = later("Single", "one page at a time");

export function spreads(pages: { width: number; height: number }[], double: boolean): number[][] {
  if (!double) return pages.map((_, i) => [i]);
  const wide = (i: number) => pages[i].width > pages[i].height;
  const out: number[][] = [];
  for (let i = 0; i < pages.length;) {
    if (i === 0 || wide(i) || i + 1 >= pages.length || wide(i + 1)) out.push([i++]);
    else {
      out.push([i, i + 1]);
      i += 2;
    }
  }
  return out;
}

const STRIP = 86;

/**
 * A comic archive: one page or a two-page spread, fit to the window's height or
 * width, read left to right or right to left (manga), with a strip of pages.
 * The native module reads each page image out of the archive.
 */
export function ComicReader(
  p: { book: Book; file: OpenedBook; save: (place: ReaderPlace) => void },
) {
  const file = p.file;
  const pages = file.pages;
  const count = pages.length;
  const index = signal(pageStart(p.book, count));
  const view = signal({ width: 0, height: 0 });
  const { tab, choose } = readerPanel();
  const images = pageImages(file);
  // Small copies of their own. Full pages in the strip would push each other out of memory.
  const thumbs = pageImages(file);
  let scroll: ScrollRef | undefined;
  let strip: ListRef | undefined;

  const rtl = () => direction()[p.book.id] ?? file.rtl;
  const groups = computed(() => spreads(pages, spread() === "double"));
  const current = computed(() => Math.max(0, groups().findIndex((g) => g.includes(index()))));
  const shownPages = () => groups()[current()];
  const last = () => shownPages()[shownPages().length - 1];

  function go(group: number) {
    const g = groups()[Math.max(0, Math.min(groups().length - 1, group))];
    if (!g || g[0] === index()) return;
    index.set(g[0]);
    scroll?.scrollTo({ y: 0, animated: false });
  }
  const next = () => go(current() + 1);
  const previous = () => go(current() - 1);
  const left = () => (rtl() ? next() : previous());
  const right = () => (rtl() ? previous() : next());
  pageKeys({
    left,
    right,
    next,
    previous,
    first: () => go(0),
    last: () => go(groups().length - 1),
  });

  // Page heights and widths for the fit, the pages side by side.
  const layout = () => {
    const v = view();
    const aspects = shownPages().map((
      i,
    ) => (pages[i].width && pages[i].height ? pages[i].width / pages[i].height : 0.7));
    const sum = aspects.reduce((a, b) => a + b, 0);
    const room = { width: Math.max(80, v.width - 32), height: Math.max(80, v.height - 32) };
    let height = fit() === "height" ? room.height : room.width / sum;
    if (fit() === "height" && height * sum > room.width) height = room.width / sum;
    return aspects.map((a) => ({ width: Math.floor(a * height), height: Math.floor(height) }));
  };

  const place = () =>
    shownPages().length > 1
      ? t("Pages {index}–{last} of {count}", { index: index() + 1, last: last() + 1, count })
      : t("Page {index} of {count}", { index: index() + 1, count });
  effect(() => {
    const [at, end] = [index(), last() + 1];
    queueMicrotask(() =>
      p.save({ at, fraction: end / count, label: t("Page {end} of {count}", { end, count }) })
    );
    const ahead = groups()[current() + 1] ?? [];
    for (const i of ahead) images.load(i, 0);
  });
  effect(() => {
    const at = rtl() ? count - 1 - index() : index();
    strip?.scrollToIndex({ index: at, viewPosition: 0.5, animated: false });
  });

  const marks = () => bookmarks()[p.book.id] ?? [];
  const here = () => marks().find((m) => shownPages().includes(m.at));
  const mark = () =>
    toggleBookmark(
      p.book.id,
      here() ?? { at: index(), label: t("Page {index}", { index: index() + 1 }) },
    );

  const fitChoice = () => (
    <Segments
      id="fit"
      label={t("Fit pages to")}
      items={[later("Height"), later("Width")]}
      active={fit() === "height" ? "Height" : "Width"}
      choose={(f) => fit.set(f === "Height" ? "height" : "width")}
    />
  );
  const spreadChoice = () => (
    <Segments
      id="spread"
      label={t("Pages at once")}
      items={[single, later("Double")]}
      active={spread() === "double" ? "Double" : single}
      choose={(s) => spread.set(s === "Double" ? "double" : "single")}
    />
  );
  const setDirection = (right: boolean) =>
    direction.update((all) => ({ ...all, [p.book.id]: right }));
  const tools = () => (
    <View style={[row, { gap: 8 }]}>
      {fitChoice()}
      {spreadChoice()}
      <Tap
        id="direction-toggle"
        label={t("Read right to left")}
        selected={rtl()}
        press={() => setDirection(!rtl())}
        style={[
          center,
          {
            minHeight: 44,
            paddingHorizontal: 12,
            ...rounding.button,
            backgroundColor: rtl() ? ink.selected : ink.surface,
          },
        ]}
      >
        <Text style={[type.label, { fontSize: 13, color: rtl() ? ink.accent : ink.secondary }]}>
          {t("Right to left")}
        </Text>
      </Tap>
    </View>
  );

  const panel = () =>
    tab() === "Display"
      ? (
        <View style={{ gap: 18, paddingVertical: 16 }}>
          <Setting label={t("Fit pages to")}>{fitChoice()}</Setting>
          <Setting label={t("Pages at once")}>{spreadChoice()}</Setting>
          <Setting label={t("Reading direction")}>
            <Segments
              id="direction"
              label={t("Reading direction")}
              items={[later("Left to right"), later("Right to left")]}
              active={rtl() ? "Right to left" : "Left to right"}
              choose={(d) => setDirection(d === "Right to left")}
            />
          </Setting>
        </View>
      )
      : (
        <View style={{ gap: 8, paddingTop: 14, paddingHorizontal: 6 }}>
          <View style={{ paddingHorizontal: 8 }}>
            <Heading mono title={t("Bookmarks")} count={marks().length} />
          </View>
          {marks().length
            ? (
              <Each of={marks()} key={(m) => String(m.at)}>
                {(m) => (
                  <PanelRow
                    id={"mark-" + m().at}
                    label={m().label}
                    current={shownPages().includes(m().at)}
                    press={() => go(groups().findIndex((g) => g.includes(m().at)))}
                  />
                )}
              </Each>
            )
            : (
              <PanelNote
                text={t("Add a bookmark with the bookmark button to return to a page.")}
              />
            )}
        </View>
      );

  const order = () => (rtl() ? pages.map((_, i) => count - 1 - i) : pages.map((_, i) => i));

  return (
    <Frame
      book={p.book}
      kind={rtl() ? t("Comic · right to left") : t("Comic")}
      place={place()}
      fraction={p.book.server && count > 1 ? readingPlace(p.book).fraction : (last() + 1) / count}
      tools={compact() ? undefined : tools()}
      marked={!!here()}
      mark={mark}
      tabs={[later("Bookmarks"), later("Display")]}
      tab={tab()}
      choose={choose}
      panel={panel()}
      previous={left}
      next={right}
      turns={rtl() ? [t("Next page"), t("Previous page")] : [t("Previous page"), t("Next page")]}
      canPrevious={rtl() ? current() < groups().length - 1 : current() > 0}
      canNext={rtl() ? current() > 0 : current() < groups().length - 1}
      stage={ink.stage}
      strip={
        <View
          style={{
            height: STRIP + 22,
            backgroundColor: ink.nav,
            borderTopWidth: 1,
            borderColor: ink.rule,
          }}
        >
          <List
            ref={(v) => {
              strip = v;
            }}
            testID="page-strip"
            horizontal
            each={order()}
            style={{ flex: 1 }}
            estimatedItemSize={70}
            scrollbar={false}
            contentStyle={{ paddingHorizontal: 10, paddingVertical: 8 }}
          >
            {(i) => (
              <Tap
                id={"strip-" + i()}
                label={t("Page {value}", { value: i() + 1 })}
                selected={shownPages().includes(i())}
                press={() => go(groups().findIndex((g) => g.includes(i())))}
                style={[center, {
                  gap: 3,
                  paddingHorizontal: 5,
                  borderRadius: 6,
                  borderCurve: curve(),
                }]}
              >
                <View
                  style={{
                    height: STRIP - 16,
                    width: Math.round(
                      ((STRIP - 16) * (pages[i()].width || 7)) / (pages[i()].height || 10),
                    ),
                    borderWidth: 2,
                    borderRadius: 4,
                    overflow: "hidden",
                    borderColor: shownPages().includes(i()) ? ink.accent : ink.clear,
                    backgroundColor: ink.surface,
                  }}
                >
                  {thumbs.url(i(), STRIP * 2)
                    ? (
                      <Image
                        src={thumbs.url(i(), STRIP * 2)}
                        style={{ width: "100%", height: "100%" }}
                      />
                    )
                    : null}
                </View>
                <Text
                  style={[type.mono, {
                    fontSize: 10,
                    color: shownPages().includes(i()) ? ink.accent : ink.muted,
                  }]}
                >
                  {i() + 1}
                </Text>
              </Tap>
            )}
          </List>
        </View>
      }
    >
      <View
        style={{ flex: 1 }}
        onLayout={(e) => view.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      >
        <Scroll
          testID="comic-page"
          ref={(v) => {
            scroll = v;
          }}
          style={{ flex: 1 }}
          contentStyle={{
            flexGrow: 1,
            justifyContent: "center",
            alignItems: "center",
            padding: 16,
          }}
        >
          <View style={{ flexDirection: rtl() ? "row-reverse" : "row" }}>
            <Each of={shownPages()} key={(i) => i}>
              {(i, k) => (
                <View
                  accessible
                  accessibilityLabel={t("Page {value} of {count}", { value: i() + 1, count })}
                  style={[
                    center,
                    {
                      width: layout()[k()]?.width ?? 0,
                      height: layout()[k()]?.height ?? 0,
                      backgroundColor: ink.surface,
                    },
                  ]}
                >
                  {images.url(i())
                    ? (
                      <Image
                        src={images.url(i())}
                        fadeDuration={0}
                        style={{ width: "100%", height: "100%" }}
                      />
                    )
                    : (
                      <Text style={[type.mono, { color: ink.muted }]}>
                        {images.error(i())
                          ? images.error(i())
                          : capitals(t("Opening page {value}…", { value: i() + 1 }))}
                      </Text>
                    )}
                </View>
              )}
            </Each>
          </View>
        </Scroll>
        <TurnZones
          left={left}
          right={right}
        />
      </View>
    </Frame>
  );
}

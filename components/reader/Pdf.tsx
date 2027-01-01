import { effect, Image, List, pixelRatio, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { capitals, later, t } from "../../i18n";
import type { Book } from "../../model";
import { bookmarks, readingPlace, toggleBookmark } from "../../reading";
import { center, compact, ink, paper, rounding, row, type } from "../../theme";
import { Tap } from "../Controls";
import { Heading } from "../Layout";
import { type OpenedBook, pageImages, pageStart, type ReaderPlace } from "./file";
import { Frame, Glyph, pageKeys, PanelNote, PanelRow, readerPanel, TurnZones } from "./Frame";
import { zooms } from "./settings";

/** Rounds a pixel width up to a step, so small layout changes reuse a drawn page. */
const bucket = (pixels: number) => Math.min(3000, Math.max(160, Math.ceil(pixels / 160) * 160));
const THUMB = 240;

/**
 * A PDF, a page at a time: the native module draws each page with PDFKit at
 * the width it shows at, and the reader zooms from the whole page in view.
 */
export function PdfReader(p: { book: Book; file: OpenedBook; save: (place: ReaderPlace) => void }) {
  const file = p.file;
  const count = file.pages.length;
  const index = signal(pageStart(p.book, count));
  const zoom = signal(1);
  const view = signal({ width: 0, height: 0 });
  const { tab, choose, scroll: panelScroll } = readerPanel();
  const draft = signal<string | undefined>();
  const images = pageImages(file);

  const size = () => file.pages[index()];
  const scale = () => {
    const v = view();
    if (!v.width) return 1;
    return Math.max(0.1, Math.min((v.width - 48) / size().width, (v.height - 48) / size().height));
  };
  const shown = () => ({
    width: Math.round(size().width * scale() * zoom()),
    height: Math.round(size().height * scale() * zoom()),
  });
  const pixels = () => bucket(shown().width * pixelRatio());

  function go(i: number) {
    index.set(Math.max(0, Math.min(count - 1, i)));
  }
  function stepZoom(by: number) {
    const at = zooms.indexOf(zoom());
    zoom.set(zooms[Math.max(0, Math.min(zooms.length - 1, (at < 0 ? 2 : at) + by))]);
  }
  pageKeys({
    left: () => go(index() - 1),
    right: () => go(index() + 1),
    next: () => go(index() + 1),
    previous: () => go(index() - 1),
    first: () => go(0),
    last: () => go(count - 1),
    extra: {
      zoomIn: () => stepZoom(1),
      zoomOut: () => stepZoom(-1),
      zoomPage: () => zoom.set(1),
    },
  });

  effect(() => {
    const i = index();
    queueMicrotask(() =>
      p.save({
        at: i,
        fraction: (i + 1) / count,
        label: t("Page {value} of {count}", { value: i + 1, count }),
      })
    );
    // Draw the neighbors ahead of a page turn.
    const width = pixels();
    images.load(i + 1, width);
    images.load(i - 1, width);
  });

  const marks = () => bookmarks()[p.book.id] ?? [];
  const here = () => marks().find((m) => m.at === index());
  const mark = () =>
    toggleBookmark(
      p.book.id,
      here() ?? { at: index(), label: t("Page {index}", { index: index() + 1 }) },
    );

  const panel = () =>
    tab() === "Bookmarks"
      ? (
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
                    current={m().at === index()}
                    press={() => go(m().at)}
                  />
                )}
              </Each>
            )
            : (
              <PanelNote text={t("Add a bookmark with the bookmark button to return to a page.")} />
            )}
        </View>
      )
      : (
        <View style={{ flex: 1, minHeight: 0, gap: 10, paddingTop: 14 }}>
          <View style={{ paddingHorizontal: 14 }}>
            <Heading mono title={t("Pages")} count={count} />
          </View>
          <List
            {...panelScroll()}
            each={file.pages.map((_, i) => i)}
            numColumns={2}
            style={{ flex: 1 }}
            estimatedItemSize={210}
            contentStyle={{ paddingHorizontal: 10, paddingBottom: 20 }}
          >
            {(i) => (
              <View style={{ flex: 1, padding: 6 }}>
                <Tap
                  id={"thumb-" + i()}
                  label={t("Page {value}", { value: i() + 1 })}
                  selected={i() === index()}
                  press={() => {
                    go(i());
                    if (compact()) choose(undefined);
                  }}
                  style={[
                    center,
                    {
                      gap: 6,
                      padding: 6,
                      ...rounding.button,
                      backgroundColor: i() === index() ? ink.selected : ink.clear,
                    },
                  ]}
                >
                  <View
                    style={{
                      width: "100%",
                      aspectRatio: file.pages[i()].width / file.pages[i()].height,
                      backgroundColor: paper.light.page,
                      borderWidth: 2,
                      borderColor: i() === index() ? ink.accent : ink.rule,
                      overflow: "hidden",
                    }}
                  >
                    {images.url(i(), THUMB)
                      ? (
                        <Image
                          src={images.url(i(), THUMB)}
                          style={{ width: "100%", height: "100%" }}
                        />
                      )
                      : null}
                  </View>
                  <Text style={[type.mono, { color: i() === index() ? ink.accent : ink.muted }]}>
                    {i() + 1}
                  </Text>
                </Tap>
              </View>
            )}
          </List>
        </View>
      );

  const tools = (
    <View style={[row, { gap: 2 }]}>
      <Glyph
        id="zoom-out"
        label={t("Zoom out")}
        glyph="−"
        disabled={zoom() <= zooms[0]}
        press={() => stepZoom(-1)}
      />
      <Tap
        id="zoom-reset"
        label={t("Zoom {zoom}%, show the whole page", { zoom: Math.round(zoom() * 100) })}
        press={() => zoom.set(1)}
        style={[center, { minWidth: 54, height: 44, ...rounding.button }]}
      >
        <Text style={[type.mono, { color: ink.text }]}>{Math.round(zoom() * 100)}%</Text>
      </Tap>
      <Glyph
        id="zoom-in"
        label={t("Zoom in")}
        glyph="+"
        disabled={zoom() >= zooms[zooms.length - 1]}
        press={() => stepZoom(1)}
      />
      {compact() ? null : (
        <View style={[row, { gap: 8, marginLeft: 8 }]}>
          <Input
            testID="page-jump"
            accessibilityLabel={t("Page number, 1 to {count}", { count })}
            value={draft() ?? String(index() + 1)}
            onChange={(e) => draft.set(e.value)}
            onSubmit={() => {
              const n = Number.parseInt(draft() ?? "", 10);
              if (n >= 1 && n <= count) go(n - 1);
              draft.set(undefined);
            }}
            onBlur={() => draft.set(undefined)}
            style={{
              width: 52,
              height: 36,
              paddingHorizontal: 8,
              textAlign: "center",
              fontSize: 14,
              color: ink.text,
              backgroundColor: ink.surface,
              ...rounding.button,
              caretColor: ink.accent,
            }}
          />
          <Text style={[type.mono, { color: ink.muted }]}>{t("OF {count}", { count })}</Text>
        </View>
      )}
    </View>
  );

  return (
    <Frame
      book={p.book}
      kind="PDF"
      place={t("Page {index} of {count}", { index: index() + 1, count })}
      fraction={p.book.server && count > 1 ? readingPlace(p.book).fraction : (index() + 1) / count}
      tools={tools}
      marked={!!here()}
      mark={mark}
      tabs={[later("Pages"), later("Bookmarks")]}
      tab={tab()}
      choose={choose}
      panel={panel()}
      previous={() => go(index() - 1)}
      next={() => go(index() + 1)}
      canPrevious={index() > 0}
      canNext={index() < count - 1}
      stage={ink.stage}
    >
      <View
        style={{ flex: 1 }}
        onLayout={(e) => view.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      >
        <Scroll
          testID="pdf-page"
          style={{ flex: 1 }}
          contentStyle={{ flexGrow: 1, justifyContent: "center", paddingVertical: 24 }}
        >
          <Scroll
            horizontal
            style={{ width: "100%", height: shown().height }}
            contentStyle={{
              paddingHorizontal: Math.max(24, Math.floor((view().width - shown().width) / 2)),
            }}
          >
            <View
              accessible
              accessibilityLabel={t("Page {index} of {count}", { index: index() + 1, count })}
              style={[center, {
                width: shown().width,
                height: shown().height,
                backgroundColor: paper.light.page,
              }]}
            >
              {images.url(index(), pixels())
                ? (
                  <Image
                    src={images.url(index(), pixels())}
                    fadeDuration={0}
                    style={{ width: shown().width, height: shown().height }}
                  />
                )
                : images.error(index(), pixels())
                ? (
                  <Text style={[type.body, { color: paper.light.muted, padding: 20 }]}>
                    {images.error(index(), pixels())}
                  </Text>
                )
                : (
                  <Text style={[type.mono, { color: paper.light.muted }]}>
                    {capitals(t("Drawing page {index}…", { index: index() + 1 }))}
                  </Text>
                )}
            </View>
          </Scroll>
        </Scroll>
        <TurnZones
          left={() => go(index() - 1)}
          right={() => go(index() + 1)}
        />
      </View>
    </Frame>
  );
}

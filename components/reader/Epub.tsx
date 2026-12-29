import { computed, List, openUrl, Scroll, type ScrollRef, signal, Text, View } from "nsh";
import { TextView } from "nsh/base";
import { capitals, later, plural, t, tx } from "../../i18n";
import type { Book } from "../../model";
import { bookmarks, readingPlace, toggleBookmark } from "../../reading";
import { bookFonts, compact, ink, paper, reduceMotion, rounding, row, type } from "../../theme";
import { Button, Tap } from "../Controls";
import { MediaFacts } from "../Details";
import { Heading } from "../Layout";
import { Icon } from "../Icon";
import { chapterHtml, epubStart, type OpenedBook, type ReaderPlace } from "./file";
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
import { flow, leading, leadings, paperName, textSize, textSizes, typeface } from "./settings";
import { Retry } from "../Retry";

/**
 * An EPUB book, a chapter at a time: the native module gives each chapter as
 * simple HTML, which a `TextView` lays out in the chosen type and theme. Pages
 * are screens of the chapter; scroll mode moves freely through it.
 */
export function EpubReader(
  p: { book: Book; file: OpenedBook; save: (place: ReaderPlace) => void },
) {
  const file = p.file;
  const chapters = file.chapters;
  const count = chapters.length;
  const total = Math.max(1, chapters.reduce((n, c) => n + c.chars, 0));
  const before = chapters.map((_, i) => chapters.slice(0, i).reduce((n, c) => n + c.chars, 0));
  const name = (i: number) =>
    chapters[i]?.title ||
    (i === 0 && !chapters[i]?.chars ? t("Cover") : t("Section {value}", { value: i + 1 }));
  const start = epubStart(p.book, file);
  const chapter = signal(start.index);
  // The part of the chapter to show once it is laid out; null once shown.
  let pending: number | null = start.progression;
  const within = signal(pending);
  const html = computed(async () => chapterHtml(file, chapter()));
  const offset = signal(0);
  const viewport = signal(0);
  const height = signal(0);
  const { tab, choose, scroll: panelScroll } = readerPanel();
  let scroll: ScrollRef | undefined;

  const colors = () => paper[paperName()];
  const line = () => Math.round(textSize() * leading());
  const range = () => Math.max(0, height() - viewport());
  const step = () => Math.max(120, viewport() - line() * 2);
  const pages = () => 1 + Math.ceil(range() / step() - 0.02);
  const page =
    () => (offset() >= range() - 2
      ? pages()
      : Math.min(pages(), 1 + Math.floor((offset() + 2) / step())));
  const fraction = () =>
    p.book.server
      ? readingPlace(p.book).fraction
      : Math.min(1, (before[chapter()] + within() * chapters[chapter()].chars) / total);
  const percent = () => Math.round(fraction() * 100);

  function show(y: number, animated = false) {
    scroll?.scrollTo({ y, animated: animated && !reduceMotion() });
  }
  // Applies the pending part, or keeps the same part after the text reflowed.
  function settle() {
    if (!viewport() || !height()) return;
    const part = pending ?? within();
    pending = null;
    const y = part * range();
    show(y);
    offset.set(y);
    within.set(part);
    save();
  }
  function go(index: number, part: 0 | 1) {
    if (index < 0 || index >= count) return;
    if (index === chapter()) {
      pending = part;
      return settle();
    }
    pending = part;
    within.set(part);
    chapter.set(index);
  }
  function turn(direction: 1 | -1) {
    const y = offset();
    if (direction > 0) {
      if (y >= range() - 2) go(chapter() + 1, 0);
      else show(Math.min(range(), y + step()), true);
    } else if (y <= 2) go(chapter() - 1, 1);
    else show(Math.max(0, y - step()), true);
  }
  const paged = () => flow() === "paged";
  const forward = () => (paged() ? turn(1) : go(chapter() + 1, 0));
  const backward = () => (paged() ? turn(-1) : go(chapter() - 1, 0));
  pageKeys({
    left: () => (file.rtl ? forward() : backward()),
    right: () => (file.rtl ? backward() : forward()),
    next: () => turn(1),
    previous: () => turn(-1),
    first: () => go(0, 0),
    last: () => go(count - 1, 1),
  });

  // Saves the place once it shows: after a chapter settles and as the reader scrolls.
  function save() {
    if (pending !== null) return;
    const at = chapter() + Math.min(within(), 0.999);
    p.save({
      at,
      fraction: fraction(),
      label: t("{percent}% · Chapter {chapter} of {count}", {
        percent: percent(),
        chapter: chapter() + 1,
        count,
      }),
      locator: p.book.server
        ? { href: chapters[chapter()].href, progression: within() }
        : undefined,
    });
  }

  const marks = () => bookmarks()[p.book.id] ?? [];
  const here = () =>
    marks().find(
      (m) =>
        Math.floor(m.at) === chapter() &&
        Math.abs((m.at % 1) - within()) * range() < viewport() / 2 + 1,
    );
  function mark() {
    const existing = here();
    if (existing) return toggleBookmark(p.book.id, existing);
    toggleBookmark(p.book.id, {
      at: Math.round((chapter() + Math.min(within(), 0.999)) * 1000) / 1000,
      label: `${name(chapter())} · ${percent()}%`,
    });
  }

  const styles = () => {
    const c = colors();
    const size = textSize();
    const font = bookFonts[typeface()];
    const heading = (scale: number) => ({
      fontFamily: font,
      fontSize: Math.round(size * scale),
      lineHeight: Math.round(size * scale * 1.25),
      color: c.text,
      fontWeight: 650 as const,
    });
    return {
      root: { fontFamily: font, fontSize: size, lineHeight: line(), color: c.text },
      paragraph: { fontFamily: font, fontSize: size, lineHeight: line(), color: c.text },
      heading1: heading(1.6),
      heading2: heading(1.35),
      heading3: heading(1.18),
      heading4: heading(1.05),
      link: { color: c.link },
      blockquote: { borderColor: c.rule },
      rule: { backgroundColor: c.rule },
      tableCell: { borderColor: c.rule, color: c.text },
      // A full-page picture, such as the cover, fits the screen.
      image: { maxHeight: Math.max(200, viewport() - 120) },
    };
  };

  const panel = () => {
    switch (tab()) {
      case "Contents":
        return (
          <View style={{ flex: 1, minHeight: 0, gap: 10, paddingTop: 10 }}>
            <MediaFacts
              cells={[
                {
                  label: tx("how much of the book is read", "Read"),
                  value: percent() + "%",
                  color: ink.accent,
                },
                { label: t("Chapter"), value: chapter() + 1 + " / " + count },
              ]}
            />
            <View style={{ paddingHorizontal: 14 }}>
              <Heading mono title={t("Contents")} count={file.toc.length || count} />
            </View>
            <List
              {...panelScroll()}
              each={file.toc.length
                ? file.toc
                : chapters.map((_, i) => ({ title: name(i), chapter: i, depth: 0 }))}
              style={{ flex: 1 }}
              estimatedItemSize={48}
              contentStyle={{ paddingHorizontal: 6, paddingBottom: 20 }}
            >
              {(entry, i) => (
                <PanelRow
                  id={"toc-" + i()}
                  label={entry().title || name(entry().chapter)}
                  depth={entry().depth}
                  current={entry().chapter === chapter()}
                  press={() => {
                    go(entry().chapter, 0);
                    if (compact()) choose(undefined);
                  }}
                />
              )}
            </List>
          </View>
        );
      case "Bookmarks":
        return (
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
                      current={m() === here()}
                      press={() => {
                        pending = m().at % 1;
                        if (Math.floor(m().at) === chapter()) settle();
                        else chapter.set(Math.floor(m().at));
                      }}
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
      default:
        return (
          <Scroll
            {...panelScroll()}
            style={{ flex: 1 }}
            contentStyle={{ gap: 18, paddingVertical: 16 }}
          >
            <Setting label={t("Theme")}>
              <Segments
                id="theme"
                label={t("Theme")}
                items={[later("Dark"), later("Sepia"), later("Light")]}
                active={paperName()[0].toUpperCase() + paperName().slice(1)}
                choose={(item) => paperName.set(item.toLowerCase() as "dark" | "sepia" | "light")}
              />
            </Setting>
            <Setting label={t("Typeface")}>
              <Segments
                id="typeface"
                label={t("Typeface")}
                items={[later("Serif"), later("Sans")]}
                active={typeface() === "serif" ? "Serif" : "Sans"}
                choose={(item) => typeface.set(item === "Serif" ? "serif" : "sans")}
              />
            </Setting>
            <Setting label={plural(textSize(), "Text size  ·  {n} pt", "Text size  ·  {n} pt")}>
              <View style={[row, { gap: 8 }]}>
                <Button
                  id="text-smaller"
                  label={t("Smaller")}
                  small
                  disabled={textSize() <= textSizes.min}
                  press={() => textSize.update((n) => n - 1)}
                />
                <Button
                  id="text-larger"
                  label={t("Larger")}
                  small
                  disabled={textSize() >= textSizes.max}
                  press={() => textSize.update((n) => n + 1)}
                />
              </View>
            </Setting>
            <Setting label={t("Line spacing")}>
              <Segments
                id="spacing"
                label={t("Line spacing")}
                items={leadings.map((l) => l.label)}
                active={leadings.find((l) => l.value === leading())?.label ?? "Normal"}
                choose={(item) => leading.set(leadings.find((l) => l.label === item)?.value ?? 1.6)}
              />
            </Setting>
            <Setting label={t("Layout")}>
              <Segments
                id="layout"
                label={t("Layout")}
                items={[later("Pages"), later("Scroll")]}
                active={paged() ? "Pages" : "Scroll"}
                choose={(item) => flow.set(item === "Pages" ? "paged" : "scroll")}
              />
            </Setting>
          </Scroll>
        );
    }
  };

  return (
    <Frame
      book={p.book}
      kind="EPUB"
      place={paged()
        ? t("{chapter}  ·  page {page} of {pages}", {
          chapter: name(chapter()),
          page: page(),
          pages: pages(),
        })
        : t("{chapter}  ·  chapter {chapter2} of {count}", {
          chapter: name(chapter()),
          chapter2: chapter() + 1,
          count,
        })}
      fraction={fraction()}
      marked={!!here()}
      mark={mark}
      tabs={[later("Contents"), later("Bookmarks"), later("Display")]}
      tab={tab()}
      choose={choose}
      panel={panel()}
      previous={backward}
      next={forward}
      turns={paged()
        ? [t("Previous page"), t("Next page")]
        : [t("Previous chapter"), t("Next chapter")]}
      canPrevious={chapter() > 0 || (paged() && offset() > 2)}
      canNext={chapter() < count - 1 || (paged() && offset() < range() - 2)}
      stage={colors().page}
    >
      <Scroll
        testID="epub-page"
        ref={(v) => {
          scroll = v;
        }}
        style={{ flex: 1 }}
        scrollbar={!paged()}
        scrollEventThrottle={48}
        onLayout={(e) => {
          viewport.set(e.bounds.size.height);
          settle();
        }}
        onScroll={(e) => {
          offset.set(e.offset.y);
          if (pending !== null || range() <= 0) return;
          within.set(Math.min(1, Math.max(0, e.offset.y / range())));
          save();
        }}
      >
        <Each of={[html() ?? ""]}>
          {(text) => (
            <View
              onLayout={(e) => {
                height.set(e.bounds.size.height);
                settle();
              }}
              style={{
                alignItems: "center",
                paddingHorizontal: compact() ? 22 : 48,
                paddingVertical: compact() ? 26 : 44,
              }}
            >
              <View style={{ width: "100%", maxWidth: Math.round(textSize() * 34) }}>
                {html.state() === "errored"
                  ? (
                    <View style={{ gap: 14, alignItems: "flex-start" }}>
                      <Text style={[type.section, { color: colors().text }]}>
                        {t("This chapter could not be opened.")}
                      </Text>
                      <Text style={[type.body, { color: colors().muted }]}>
                        {String(html.error())}
                      </Text>
                      <Retry label={t("Try again")} press={() => html.refetch()} />
                    </View>
                  )
                  : text()
                  ? (
                    <TextView
                      testID="epub-text"
                      html={text()}
                      styles={styles()}
                      onLinkPress={(e) => {
                        const target = /^heya-chapter:(\d+)/.exec(e.url);
                        if (target) go(Number(target[1]), 0);
                        else if (/^(https?|mailto):/.test(e.url)) void openUrl(e.url);
                      }}
                    />
                  )
                  : (
                    <Text style={[type.mono, { color: colors().muted }]}>
                      {capitals(t("Opening chapter…"))}
                    </Text>
                  )}
                {text() && chapter() < count - 1
                  ? (
                    <View
                      style={[row, {
                        marginTop: 36,
                        paddingTop: 18,
                        borderTopWidth: 1,
                        borderColor: colors().rule,
                      }]}
                    >
                      <Tap
                        id="next-chapter"
                        label={t("Next: {chapter}", { chapter: name(chapter() + 1) })}
                        press={() => go(chapter() + 1, 0)}
                        hover={{ backgroundColor: colors().hover }}
                        style={[row, {
                          gap: 8,
                          minHeight: 44,
                          paddingHorizontal: 12,
                          ...rounding.button,
                        }]}
                      >
                        <Text style={[type.label, { color: colors().link }]}>
                          {t("Next: {chapter}", { chapter: name(chapter() + 1) })}
                        </Text>
                        <Icon name="right" size={15} color={colors().link} />
                      </Tap>
                    </View>
                  )
                  : null}
              </View>
            </View>
          )}
        </Each>
      </Scroll>
      {paged()
        ? (
          <TurnZones
            left={() => (file.rtl ? turn(1) : turn(-1))}
            right={() => (file.rtl ? turn(-1) : turn(1))}
          />
        )
        : null}
    </Frame>
  );
}

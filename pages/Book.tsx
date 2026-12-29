import { computed, createAnimatedValue, Text, untracked, View } from "nsh";
import { ArtTone, useArtTone } from "../components/ArtTone";
import { capitals, number, plural, t, tx } from "../i18n";
import { rowTitle } from "../i18n/server";
import type { Book } from "../model";
import { latest } from "../api/catalog";
import { useBrowseRecords } from "../api/browseList";
import { current, openLibrary, readBook } from "../store";
import { readingPlace } from "../reading";
import {
  cardWidth,
  compact,
  handheld,
  headline,
  inset,
  mainWidth,
  radius,
  row,
  type,
  within,
} from "../theme";
import { BookCover } from "../components/BookCover";
import { Button } from "../components/Controls";
import { type Cell, MediaFacts } from "../components/Details";
import { collapseBar } from "../components/Hero";
import { Path, PathBar, sectionPart } from "../components/Path";
import { Page, Rail } from "../components/Layout";
import { TitleCard } from "../components/Cards";
import { ListButton } from "../components/ListButton";
import { Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

export function BookPage(p: { book: Book }) {
  const { book } = p;
  const scope = untracked(current).libraryScope;
  const detail = useBrowseRecords(() =>
    book.server ? { view: "detail", id: book.id, library_id: scope } : undefined
  );
  const view = () => detail.model()?.page?.reading;
  const selected = computed(() => detail.model()?.reading.find((b) => b.id === book.id) ?? book);
  const place = () => readingPlace(selected());
  const readable = () => book.server ? !!view()?.primary && !!selected().serverFile : !!book.file;
  // The reader's own place counts at once, before the server's next answer.
  const reading = () => latest(selected().server)?.watch_state;
  const resume = () =>
    !book.server
      ? !!place().label
      : reading()
      ? reading() === "in_progress"
      : view()?.primary === "continue";
  const readLabel = () =>
    readable() ? (resume() ? t("Continue reading") : t("Read")) : t("Read excerpt");
  const y = createAnimatedValue(untracked(current).offsets.page ?? 0);
  const bar = collapseBar({
    y,
    at: 380,
    children: (
      <>
        <PathBar
          parts={[sectionPart("Books"), { id: "go-to-title", label: book.title }]}
          art={book.cover}
        />
        {readable() || book.excerpt
          ? (
            <Button
              small
              primary
              icon="book"
              label={readLabel()}
              press={() => readBook(selected())}
            />
          )
          : null}
      </>
    ),
  });
  const facts = [
    book.author,
    book.year,
    book.pages ? plural(book.pages, "{n} pages", "{n} pages") : "",
  ].filter(Boolean)
    .join("  ·  ");
  // The strip every detail page has under its hero.
  const cells = (): Cell[] => [
    ...(book.pages
      ? [{
        label: tx("the pages of a book", "Length"),
        value: plural(book.pages, "{n} pages", "{n} pages"),
      }]
      : []),
    place().fraction > 0
      ? {
        label: t("Progress"),
        value: Math.round(place().fraction * 100) + "%",
        note: place().label,
        color: tone().accent,
      }
      : { label: t("Progress"), value: t("Not started") },
    ...(book.year ? [{ label: t("Published"), value: String(book.year) }] : []),
  ];
  const tone = useArtTone(() => [book.cover]);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Page scrollValue={y} onOffset={bar.onOffset}>
        <ArtTone from={[book.cover]}>
          <View style={{ gap: 30 }}>
            <View
              style={{
                flexDirection: compact() ? "column" : "row",
                gap: compact() ? 24 : 40,
                alignItems: "center",
                paddingVertical: 16,
              }}
            >
              <View style={{ width: compact() ? 177 : 246, aspectRatio: 2 / 3 }}>
                <BookCover
                  cover={book.cover}
                  title={book.title}
                  author={book.author}
                  radius={radius.card}
                />
              </View>
              <View
                style={{
                  flexShrink: 1,
                  minWidth: 0,
                  width: compact() ? "100%" : undefined,
                  gap: 14,
                  maxWidth: 650,
                  alignItems: "flex-start",
                }}
              >
                <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
                  <Path parts={[sectionPart("Books")]} />
                  {book.genres[0]
                    ? (
                      <Text style={[type.mono, { fontSize: 10 }]}>
                        {book.genres[0].toUpperCase()}
                      </Text>
                    )
                    : null}
                </View>
                <Text style={headline(book.title, type.page)}>{book.title}</Text>
                {facts ? <Text style={[type.title, within]}>{facts}</Text> : null}
                {book.summary ? <Text style={type.body}>{book.summary}</Text> : null}
                {detail.problem()
                  ? (
                    <Notice
                      text={detail.problem()}
                      action={<Retry small label={t("Retry")} press={detail.retry} />}
                    />
                  )
                  : detail.loading()
                  ? <Text style={type.meta}>{t("Loading book…")}</Text>
                  : !readable() && !book.excerpt
                  ? (
                    <Text style={type.meta}>
                      {t("No readable file is available for this book yet.")}
                    </Text>
                  )
                  : null}
                <View
                  style={[row, {
                    gap: 10,
                    flexWrap: "wrap",
                    width: handheld() ? "100%" : undefined,
                  }]}
                >
                  {readable() || book.excerpt
                    ? (
                      <Button
                        id="read"
                        wide
                        label={readLabel()}
                        detail={capitals(place().label)}
                        icon="book"
                        primary
                        press={() => readBook(selected())}
                      />
                    )
                    : null}
                  <ListButton titleId={book.id} titleName={book.title} />
                </View>
              </View>
            </View>
            <View style={{ marginHorizontal: -inset(), marginTop: handheld() ? 0 : -14 }}>
              <MediaFacts cells={cells()} />
            </View>
            <Each of={view()?.sections ?? []} key={(s) => s.shelf}>
              {(s) => (
                <Rail
                  id={s().shelf}
                  title={rowTitle(s())}
                  note={number(s().total)}
                  more={() => openLibrary(s().more)}
                  items={detail.model()?.titlesOn(s().shelf) ?? []}
                  keyOf={(item) => item.id}
                  itemWidth={cardWidth(mainWidth())}
                  cell={(item) => <TitleCard item={item} prefix="more" />}
                />
              )}
            </Each>
          </View>
        </ArtTone>
      </Page>
      {bar.view}
    </View>
  );
}

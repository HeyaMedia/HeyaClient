import { computed, Text, untracked, View } from "nsh";
import type { Book } from "../model";
import { resolve } from "../api/catalog";
import { useBrowseRecords } from "../api/browseList";
import { current, openLibrary, readBook, readingPlace } from "../store";
import {
  cardWidth,
  compact,
  headline,
  ink,
  inset,
  mainWidth,
  radius,
  row,
  type,
  within,
} from "../theme";
import { BookCover } from "../components/BookCover";
import { Button } from "../components/Controls";
import { type Cell, Ledger } from "../components/Details";
import { Page, Rail } from "../components/Layout";
import { TitleCard } from "../components/Cards";
import { ListButton } from "../components/ListButton";
import { Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

export function BookPage(p: { book: Book }) {
  const book = p.book.server ? p.book : resolve(p.book);
  const scope = untracked(current).libraryScope;
  const detail = useBrowseRecords(() =>
    book.server ? { view: "detail", id: book.id, library_id: scope } : undefined
  );
  const view = () => detail.model()?.page?.reading;
  const selected = computed(() => detail.model()?.reading.find((b) => b.id === book.id) ?? book);
  const place = () => readingPlace(selected());
  const readable = () => book.server ? !!view()?.primary && !!selected().serverFile : !!book.file;
  const resume = () => book.server ? view()?.primary === "continue" : !!place().label;
  const facts = [book.author, book.year, book.pages ? book.pages + " pages" : ""].filter(Boolean)
    .join("  ·  ");
  // The strip every detail page has under its hero.
  const cells = (): Cell[] => [
    ...(book.pages ? [{ label: "Length", value: book.pages + " pages" }] : []),
    place().fraction > 0
      ? {
        label: "Progress",
        value: Math.round(place().fraction * 100) + "%",
        note: place().label,
        color: ink.accent,
      }
      : { label: "Progress", value: "Not started" },
    ...(book.year ? [{ label: "Published", value: String(book.year) }] : []),
  ];
  return (
    <Page>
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
            <Text style={type.eyebrow}>
              {["BOOK", book.genres[0]?.toUpperCase()].filter(Boolean).join("  ·  ")}
            </Text>
            <Text style={headline(book.title, type.page)}>{book.title}</Text>
            {facts ? <Text style={[type.title, within]}>{facts}</Text> : null}
            {book.summary ? <Text style={type.body}>{book.summary}</Text> : null}
            {detail.problem()
              ? (
                <Notice
                  text={detail.problem()}
                  action={<Retry small label="Retry" press={detail.retry} />}
                />
              )
              : detail.loading()
              ? <Text style={type.meta}>Loading book…</Text>
              : !readable() && !book.excerpt
              ? <Text style={type.meta}>No readable file is available for this book yet.</Text>
              : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              {readable() || book.excerpt
                ? (
                  <Button
                    id="read"
                    label={readable() ? (resume() ? "Continue reading" : "Read") : "Read excerpt"}
                    detail={place().label.toUpperCase()}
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
        <View style={{ marginHorizontal: -inset(), marginTop: -14 }}>
          <Ledger cells={cells()} />
        </View>
        <Each of={view()?.sections ?? []} key={(s) => s.shelf}>
          {(s) => (
            <Rail
              id={s().shelf}
              title={s().title}
              note={s().total.toLocaleString()}
              more={() => openLibrary(s().more)}
              items={detail.model()?.titlesOn(s().shelf) ?? []}
              keyOf={(item) => item.id}
              itemWidth={cardWidth(mainWidth())}
              cell={(item) => <TitleCard item={item} prefix="more" />}
            />
          )}
        </Each>
      </View>
    </Page>
  );
}

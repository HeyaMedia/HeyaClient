import { cleanup, computed, Text, untracked, View } from "nsh";
import { capitals, sentences, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { playbackNotice, type ReadingObservation, saveReading, serverDetail } from "../api/library";
import { sessionVersion } from "../api/client";
import { noteItem } from "../api/catalog";
import { savePlace } from "../reading";
import type { Book } from "../model";
import { center, ink, type } from "../theme";
import { ArtView } from "../components/Controls";
import { ComicReader } from "../components/reader/Comic";
import { EpubReader } from "../components/reader/Epub";
import { Excerpt } from "../components/reader/Excerpt";
import {
  bookByteLimit,
  closeFile,
  type OpenedBook,
  openFile,
  type ReaderPlace,
  Unavailable,
} from "../components/reader/file";
import { PdfReader } from "../components/reader/Pdf";

/**
 * The reader route: a book's file in the reader for its format (EPUB, PDF or a
 * comic archive), or its excerpt. The excerpt also shows, with the reason, when
 * the file cannot open here, such as a PDF outside the macOS app.
 */
export function Reader(p: { book: Book }) {
  const book = p.book;
  const id = book.serverItem;
  const version = untracked(sessionVersion);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: ReadingObservation | undefined;
  let last = "";
  let closed = false;
  function flush() {
    if (id && pending && version === untracked(sessionVersion)) saveReading(id, pending);
    pending = undefined;
  }
  function save(place: ReaderPlace) {
    if (closed || version !== untracked(sessionVersion)) return;
    if (!id) return savePlace(book.id, place);
    const unit = place.locator ? "chapter" : "page";
    const position = Math.floor(place.at) + (unit === "page" ? 1 : 0);
    const key = JSON.stringify([unit, position, place.locator]);
    if (key === last) return;
    last = key;
    pending = {
      unit,
      position,
      locator: place.locator,
      file_id: untracked(opened)?.selected.serverFile,
      observed_at: new Date().toISOString(),
    };
    clearTimeout(timer);
    timer = setTimeout(flush, 650);
  }
  if (!id && (!book.file || !book.format || book.format === "text")) {
    return <Excerpt book={book} />;
  }
  const opened = computed(async (info) => {
    let selected = book;
    if (id) {
      const { item, sources } = await serverDetail(id);
      if (info.signal.aborted || version !== untracked(sessionVersion)) {
        throw new Error(t("The reader closed."));
      }
      const reader = item.reader;
      if (!reader) throw new Unavailable(t("No readable file is available for this book."));
      const source = sources.find((file) => file.id === reader.file_id);
      if (source && source.size_bytes > bookByteLimit) {
        throw new Unavailable(t("This book exceeds the 256 MiB reader limit."));
      }
      noteItem(item);
      selected = { ...book, server: item, serverFile: reader.file_id, format: reader.format };
    }
    return { selected, file: await openFile(selected, info.signal) };
  });
  cleanup(() => {
    closed = true;
    clearTimeout(timer);
    flush();
    const current = untracked(opened);
    if (current) closeFile(current.file);
  });
  const failure = () => {
    const error = opened.error();
    if (error instanceof Unavailable) {
      return sentences(error.message, id ? "" : t("The excerpt shows here instead."));
    }
    const reason = fromServer(error instanceof Error ? error.message : String(error));
    return t("{title} could not be opened: {reason}", { title: book.title, reason });
  };
  const show = ({ selected, file }: { selected: Book; file: OpenedBook }) =>
    selected.format === "epub"
      ? <EpubReader book={selected} file={file} save={save} />
      : selected.format === "pdf"
      ? <PdfReader book={selected} file={file} save={save} />
      : <ComicReader book={selected} file={file} save={save} />;
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {opened.state() === "errored"
        ? (
          <Excerpt
            book={book}
            notice={failure()}
            retry={opened.error() instanceof Unavailable ? undefined : () => opened.refetch()}
          />
        )
        : opened()
        ? (
          show(opened()!)
        )
        : (
          <View style={[center, { flex: 1, gap: 18, backgroundColor: ink.page }]}>
            <View style={{ width: 120, height: 180 }}>
              <ArtView src={book.cover} radius={8} fallback={book.title} />
            </View>
            <Text style={[type.mono, { color: ink.accent }]}>
              {capitals(t("Opening {title}…", { title: capitals(book.title) }))}
            </Text>
          </View>
        )}
      {id && playbackNotice(id)
        ? <Text style={type.meta} accessibilityLiveRegion="polite">{playbackNotice(id)}</Text>
        : null}
    </View>
  );
}

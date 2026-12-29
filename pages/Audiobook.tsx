import { cleanup, computed, effect, List, signal, Text, untracked, View } from "nsh";
import { useArtTone } from "../components/ArtTone";
import { capitals, later, plural, t } from "../i18n";
import { rowTitle } from "../i18n/server";
import { audiobookChapter, minutes, nextAudiobookChapter, type Playable, time } from "../library";
import { describe, sessionVersion } from "../api/client";
import { audiobooks, latest, noteItem } from "../api/catalog";
import { useBrowseRecords } from "../api/browseList";
import {
  type ChapterRecord,
  chapterRevision,
  markAudiobook,
  readChapters,
  serverDetail,
  undoAudiobook,
} from "../api/library";
import { finishAudiobookSave } from "../api/music";
import type { Audiobook } from "../model";
import {
  chooseRate,
  current,
  openLibrary,
  openSection,
  paused,
  playing,
  position,
  rate,
  sleep,
  spokenRates,
  start,
  stop,
  togglePause,
} from "../store";
import { addAudioBookmark, audioBookmarks, removeAudioBookmark } from "../reading";
import {
  cardWidth,
  compact,
  handheld,
  headline,
  ink,
  inset,
  mainWidth,
  phoneCover,
  radius,
  rounding,
  row,
  type,
  within,
} from "../theme";
import { BookCover } from "../components/BookCover";
import { Button, Circle, Empty, Tap } from "../components/Controls";
import { type Cell, Facts, LinkChip, MediaFacts, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { PathBar } from "../components/Path";
import { FilterBar, Rail } from "../components/Layout";
import { speedLabel } from "../components/ListeningControls";
import { notify } from "../components/Toast";
import { SeeAll } from "../components/BrowseControls";
import { ListButton } from "../components/ListButton";
import { AudiobookCard, EpisodeRow } from "./podcasts/Cards";
import { ListenFrame } from "./podcasts/Frame";
import { Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

const sleepChoices = () => [
  later("Off"),
  later("15 min"),
  later("30 min"),
  later("45 min"),
  later("60 min"),
  later("End of chapter"),
];
function sleepChoice() {
  const entry = sleep();
  if (!entry) return "Off";
  if (entry.kind === "track") return "End of chapter";
  return sleepChoices().find((c) => c === Math.ceil(entry.left / 60) + " min") ?? "";
}
function setSleep(choice: string) {
  if (choice === "Off") sleep.set(null);
  else if (choice === "End of chapter") sleep.set({ kind: "track" });
  else sleep.set({ kind: "minutes", left: parseInt(choice, 10) * 60 });
}

export function AudiobookPage(p: { book: Audiobook }) {
  const book = p.book.server ? p.book : audiobooks().find((b) => b.id === p.book.id) ?? p.book;
  const scope = untracked(current).libraryScope;
  const detail = useBrowseRecords(() => ({ view: "detail", id: book.id, library_id: scope }));
  const view = () => detail.model()?.page?.reading;
  const record = () =>
    latest(detail.model()?.spoken.find((b) => b.id === book.id)?.server ?? book.server);
  const version = untracked(sessionVersion);
  const shelf = signal<
    {
      items: ChapterRecord[];
      next: number | null;
      total?: number;
      busy: boolean;
      error?: string;
      reload?: boolean;
    }
  >({
    items: [],
    next: 0,
    busy: false,
  });
  let reading = 0;
  cleanup(() => {
    reading++;
  });
  async function load(reload = false) {
    const before = untracked(shelf);
    if (!reload && (before.busy || before.next === null)) return;
    const read = ++reading;
    const current = () => read === reading && version === untracked(sessionVersion);
    shelf.set({ ...before, busy: true, error: undefined, reload });
    const items = new Map((reload ? [] : before.items).map((chapter) => [chapter.id, chapter]));
    let offset = reload ? 0 : before.next!;
    // A second reading takes what is loaded in as few requests as the server allows.
    const limit = reload ? Math.min(200, Math.max(30, before.items.length)) : 30;
    try {
      for (;;) {
        const page = await readChapters(book.id, offset, limit);
        if (!current()) return;
        for (const chapter of page.items) items.set(chapter.id, chapter);
        const next = page.next_offset != null && page.next_offset > offset
          ? page.next_offset
          : null;
        if (!reload || next === null || items.size >= before.items.length) {
          shelf.set({ items: [...items.values()], total: page.total, next, busy: false });
          return;
        }
        offset = next;
      }
    } catch (e) {
      if (current()) shelf.set({ ...before, busy: false, error: describe(e), reload });
    }
  }
  effect(() => {
    const revision = chapterRevision(book.id);
    if (revision) untracked(detail.reload);
    untracked(() => void load(true));
  });
  const chapters = computed(() => shelf().items.map((c) => audiobookChapter(book, record()!, c)));
  const count = () => record()?.total_count ?? shelf().total;
  const total = () => (record()?.duration_ms ?? (record()?.runtime_minutes ?? 0) * 60000) / 1000;
  const here = () => playing()?.audiobook?.id === book.id;
  const serverNext = computed(() => nextAudiobookChapter(book, record()));
  const fraction = () => record()?.progress_fraction;
  const marks = () => audioBookmarks().filter((b) => b.parent === book.id);
  const playChapter = (chapter: Playable, fromStart = false, seekTo?: number) => {
    const items = chapters().slice();
    const index = items.findIndex((item) => item.id === chapter.id);
    if (index < 0) start([chapter], 0, fromStart, { seek: seekTo });
    else {
      items[index] = chapter;
      start(items, index, fromStart, { seek: seekTo });
    }
  };
  const canPlay = () => (!!serverNext() && (!view() || !!view()!.primary)) || (here() && !paused());
  const canRestart = () => !!view()?.restart;
  const action = () => {
    if (here() && !paused()) return { label: t("Pause"), detail: "", icon: "pause" as const };
    const chapter = serverNext()?.serverChapter;
    if (!chapter) return { label: t("Unavailable"), detail: "", icon: "play" as const };
    if (view()?.primary === "replay") {
      return { label: t("Replay"), detail: "", icon: "play" as const };
    }
    // The position is known before the page's details arrive.
    if (view()?.primary === "resume" || (!view() && chapter.resume_position > 0)) {
      return {
        label: t("Resume chapter {number}", { number: chapter.number }),
        detail: capitals(
          t("At {resumePosition}", { resumePosition: time(chapter.resume_position / 1000) }),
        ),
        icon: "play" as const,
      };
    }
    return {
      label: chapter.number > 1
        ? t("Play chapter {number}", { number: chapter.number })
        : t("Start listening"),
      detail: "",
      icon: "play" as const,
    };
  };
  const primary = () => {
    if (here() && !paused()) return togglePause();
    const chapter = serverNext();
    if (chapter) playChapter(chapter);
  };
  const marking = signal(false);
  const summaryError = signal("");
  async function refreshSummary() {
    try {
      const { item } = await serverDetail(book.id);
      if (version === untracked(sessionVersion)) {
        noteItem(item);
        summaryError.set("");
      }
    } catch (e) {
      if (version === untracked(sessionVersion)) summaryError.set(describe(e));
    }
  }
  async function undo(undoToken: string) {
    if (version !== untracked(sessionVersion)) return;
    try {
      const result = await undoAudiobook(book.id, undoToken);
      if (!result) return;
      await refreshSummary();
      if (result.skipped && version === untracked(sessionVersion)) {
        notify(t("Some chapters were played since and were kept."));
      }
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify(t("Could not undo the change. {describe}", { describe: describe(e) }), {
          tone: "poor",
          action: {
            label: t("Retry"),
            run: () => void undo(undoToken),
          },
        });
      }
    }
  }
  async function mark(finished: boolean, chapterId?: string, restart = false) {
    if (untracked(marking) || version !== untracked(sessionVersion)) return;
    marking.set(true);
    try {
      if (restart) {
        if (here()) stop();
        await finishAudiobookSave(book.id, version);
        if (version !== untracked(sessionVersion)) return;
      }
      const item = await markAudiobook(book.id, finished, chapterId);
      if (!item) return;
      const first = restart ? nextAudiobookChapter(book, item) : undefined;
      if (first) playChapter(first, true);
      if (!chapterId && item.undo) {
        const token = item.undo;
        notify(restart ? t("Reset audiobook progress.") : t("Marked audiobook played."), {
          action: { label: t("Undo"), run: () => void undo(token) },
        });
      }
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify(t("Could not change audiobook progress. {describe}", { describe: describe(e) }), {
          tone: "poor",
          action: {
            label: t("Retry"),
            run: () => void mark(finished, chapterId, restart),
          },
        });
      }
    } finally {
      marking.set(false);
    }
  }
  const cells = (): Cell[] => [
    {
      label: t("Chapters"),
      value: count() == null ? "—" : String(count()),
      note: plural(record()?.watched_count ?? 0, "{n} played", "{n} played"),
    },
    ...(total()
      ? [
        { label: t("Length"), value: minutes(Math.round(total() / 60)) },
      ]
      : []),
    ...(fraction() != null
      ? [{ label: t("Progress"), value: Math.round(fraction()! * 100) + "%" }]
      : []),
    { label: t("Bookmarks"), value: String(marks().length) },
    ...(book.year ? [{ label: t("Published"), value: String(book.year) }] : []),
  ];
  const section = () => view()?.sections[0];
  const others = computed(() =>
    detail.model()?.homeItemsOn(section()?.shelf ?? "").flatMap((i) =>
      i.kind === "audiobook" ? [i.book] : []
    ) ?? []
  );
  const moreCount = () => section()?.total ?? others().length;
  const moreBooks = () => {
    const destination = section()?.more;
    if (destination) openLibrary(destination);
    else openSection("Books", "Audiobooks");
  };
  const chapterNumber = (id: string) => chapters().find((c) => c.id === id)?.serverChapter?.number;
  const openMark = async (item: string, at: number) => {
    try {
      let chapter = chapters().find((c) => c.id === item)?.serverChapter;
      let offset = shelf().next;
      while (!chapter && offset !== null) {
        const page = await readChapters(book.id, offset, 200);
        if (version !== untracked(sessionVersion)) return;
        chapter = page.items.find((c) => c.id === item);
        offset = page.next_offset != null && page.next_offset > offset ? page.next_offset : null;
      }
      if (!chapter) return notify(t("This chapter is no longer available."), { tone: "poor" });
      playChapter(audiobookChapter(book, record()!, chapter), true, at);
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify(t("Could not open the bookmark. {describe}", { describe: describe(e) }), {
          tone: "poor",
        });
      }
    }
  };
  const tone = useArtTone(() => [book.cover]);
  return (
    <ListenFrame
      active="Audiobooks"
      art={book.cover}
      audiobookCount={view()?.library_total}
      libraryId={scope}
    >
      <CollapsingPage
        at={300}
        tone={[book.cover]}
        bar={
          <>
            <PathBar
              parts={[
                { id: "go-to-books", label: t("Books"), open: () => openSection("Books") },
                { id: "go-to-book", label: book.title },
              ]}
              note={book.author || undefined}
              art={book.cover}
              shape="square"
            />
            <Button
              small
              primary
              disabled={!canPlay() || marking()}
              icon={action().icon}
              label={action().label}
              press={primary}
            />
          </>
        }
      >
        <View
          style={[
            row,
            {
              gap: compact() ? 17 : 33,
              paddingHorizontal: inset(),
              paddingTop: compact() ? 22 : 34,
              paddingBottom: 26,
              alignItems: "flex-start",
              ...(handheld() && { flexDirection: "column", alignItems: "center" }),
            },
          ]}
        >
          <View
            style={{ width: handheld() ? phoneCover() : compact() ? 118 : 224, aspectRatio: 1 }}
          >
            <BookCover
              cover={book.cover}
              title={book.title}
              author={book.author}
              square
              radius={radius.card}
            />
          </View>
          <View
            style={handheld()
              ? { gap: 10, width: "100%", alignItems: "center" }
              : { gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}
          >
            <Text style={[type.mono, within, { color: tone().accent }]}>
              {capitals([capitals(t("Audiobook")), ...book.genres].join("  ·  "))}
            </Text>
            <Text
              role="header"
              style={[headline(book.title), { textAlign: handheld() ? "center" : undefined }]}
            >
              {book.title}
            </Text>
            {book.author
              ? <Text style={[type.title, within, { color: tone().accent }]}>{book.author}</Text>
              : null}
            <Text style={[type.meta, within]}>
              {[
                book.reader ? t("Read by {reader}", { reader: book.reader }) : "",
                count() == null ? "" : plural(count()!, "{n} chapters", "{n} chapters"),
                total() ? minutes(Math.round(total() / 60)) : "",
                book.language,
              ]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            {!compact() && book.summary
              ? <Text style={[type.body, { maxWidth: 640 }]}>{book.summary}</Text>
              : null}
            {detail.problem()
              ? (
                <Notice
                  text={detail.problem()}
                  action={<Retry small label={t("Retry")} press={detail.retry} />}
                />
              )
              : null}
            {serverNext() && !(here() && !paused())
              ? <Text style={type.meta}>{serverNext()!.title}</Text>
              : null}
            <View
              style={[row, {
                gap: 10,
                flexWrap: "wrap",
                justifyContent: handheld() ? "center" : undefined,
              }]}
            >
              <Button
                id="audiobook-play"
                wide
                disabled={!canPlay() || marking()}
                primary
                small={compact()}
                icon={action().icon}
                label={action().label}
                detail={action().detail}
                press={primary}
              />
              <ListButton titleId={book.id} titleName={book.title} />
              {canRestart()
                ? (
                  <Button
                    id="audiobook-restart"
                    small={compact()}
                    quiet
                    icon="restart"
                    label={t("Play from start")}
                    disabled={marking()}
                    press={() => {
                      void mark(false, undefined, true);
                    }}
                  />
                )
                : null}
              {!!count() && !record()?.finished
                ? (
                  <Button
                    id="audiobook-mark-played"
                    small={compact()}
                    quiet
                    icon="check"
                    label={t("Mark book played")}
                    disabled={marking()}
                    press={() => void mark(true)}
                  />
                )
                : null}
              {here()
                ? (
                  <Button
                    id="audiobook-bookmark"
                    small={compact()}
                    quiet
                    icon="bookmark"
                    label={t("Bookmark at {position}", { position: time(position()) })}
                    press={() => addAudioBookmark(playing(), position())}
                  />
                )
                : null}
            </View>
          </View>
        </View>
        {compact() && book.summary
          ? (
            <Text style={[type.body, { paddingHorizontal: inset(), paddingBottom: 20 }]}>
              {book.summary}
            </Text>
          )
          : null}
        <MediaFacts cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section title={t("Listening")} note={here() ? capitals(t("Now playing")) : undefined}>
            <View style={{ gap: 14 }}>
              <View style={{ gap: 6 }}>
                <Text style={type.mono}>{capitals(t("Speed"))}</Text>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar
                    items={spokenRates.map(speedLabel)}
                    active={speedLabel(rate())}
                    choose={(label) =>
                      chooseRate(spokenRates.find((r) => speedLabel(r) === label) ?? 1)}
                  />
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <View style={[row, { gap: 10 }]}>
                  <Text style={type.mono}>{capitals(t("Sleep timer"))}</Text>
                  {sleep()?.kind === "minutes"
                    ? (
                      <Text style={[type.mono, { color: tone().accent }]}>
                        {capitals(
                          t("Pauses in {left}", { left: time((sleep() as { left: number }).left) }),
                        )}
                      </Text>
                    )
                    : sleep()?.kind === "track"
                    ? (
                      <Text style={[type.mono, { color: tone().accent }]}>
                        {capitals(t("Pauses at the end of the chapter"))}
                      </Text>
                    )
                    : null}
                </View>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar items={sleepChoices()} active={sleepChoice()} choose={setSleep} />
                </View>
              </View>
            </View>
          </Section>
          <Section title={t("Chapters")} count={count()}>
            {summaryError()
              ? (
                <Notice
                  id="audiobook-progress-error"
                  tone="fair"
                  text={t("Could not reload progress. {summaryError}", {
                    summaryError: summaryError(),
                  })}
                  action={
                    <Retry
                      small
                      label={t("Retry")}
                      press={() => void refreshSummary()}
                    />
                  }
                />
              )
              : null}
            {chapters().length
              ? (
                <List
                  testID="audiobook-chapters"
                  viewport="parent"
                  each={chapters()}
                  keyExtractor={(c) => c.id}
                  estimatedItemSize={76}
                  onLoadMore={() => {
                    if (!shelf().error) void load();
                  }}
                >
                  {(chapter) => (
                    <EpisodeRow
                      item={chapter()}
                      number={chapter().serverChapter!.number}
                      play={() => playChapter(chapter())}
                      markPlayed={(finished) => void mark(finished, chapter().id)}
                    />
                  )}
                </List>
              )
              : shelf().busy || shelf().error
              ? null
              : (
                <Empty
                  title={t("No chapters available")}
                  text={t("This audiobook has no playable chapter files yet.")}
                  action={t("Browse audiobooks")}
                  press={() => openSection("Books", "Audiobooks")}
                />
              )}
            {shelf().error
              ? (
                <Notice
                  id="audiobook-chapters-error"
                  tone="fair"
                  text={t("Could not load chapters. {error}", { error: shelf().error! })}
                  action={
                    <Retry
                      small
                      label={t("Retry")}
                      press={() => void load(shelf().reload)}
                    />
                  }
                />
              )
              : shelf().busy
              ? (
                <Text style={type.meta} accessibilityState={{ busy: true }}>
                  {t("Loading chapters…")}
                </Text>
              )
              : shelf().next !== null
              ? (
                <Button
                  id="audiobook-more-chapters"
                  small
                  label={t("Load more chapters")}
                  press={() => void load()}
                />
              )
              : null}
          </Section>
          <Section title={t("Bookmarks")} count={marks().length}>
            {marks().length
              ? (
                <View>
                  <Each of={marks()} key={(b) => b.id}>
                    {(b) => (
                      <View style={[row, { gap: 16, borderBottomWidth: 1, borderColor: ink.rule }]}>
                        <Tap
                          id={"bookmark-" + b().id}
                          label={t("Play {title} from {at}", {
                            title: b().title,
                            at: time(b().at),
                          })}
                          press={() =>
                            void openMark(b().item, b().at)}
                          style={[
                            row,
                            {
                              flex: 1,
                              gap: 14,
                              minHeight: 52,
                              paddingHorizontal: 12,
                              ...rounding.button,
                            },
                          ]}
                        >
                          <Text style={[type.time, { width: 52, color: tone().accent }]}>
                            {time(b().at)}
                          </Text>
                          <Text style={[type.title, { flex: 1, numberOfLines: 1 }]}>
                            {b().title}
                          </Text>
                          {chapterNumber(b().item)
                            ? (
                              <Text style={type.mono}>
                                {capitals(t("Chapter {item}", { item: chapterNumber(b().item)! }))}
                              </Text>
                            )
                            : null}
                        </Tap>
                        <Circle
                          id={"remove-bookmark-" + b().id}
                          label={t("Remove bookmark at {at}", { at: time(b().at) })}
                          icon="close"
                          size={16}
                          color={ink.secondary}
                          press={() => {
                            const removed = b();
                            removeAudioBookmark(removed.id);
                            notify(t("Bookmark removed"), {
                              action: {
                                label: t("Undo"),
                                run: () =>
                                  audioBookmarks.update((list) =>
                                    list.some((m) => m.id === removed.id)
                                      ? list
                                      : [removed, ...list]
                                  ),
                              },
                            });
                          }}
                        />
                      </View>
                    )}
                  </Each>
                </View>
              )
              : (
                <View style={{ paddingVertical: 12, gap: 12, alignItems: "flex-start" }}>
                  <Text style={type.body}>
                    {t("Add a bookmark from the playbar or this page while the book plays.")}
                  </Text>
                  {canPlay()
                    ? (
                      <Button
                        small
                        label={here()
                          ? t("Bookmark at {position}", { position: time(position()) })
                          : t("Start listening")}
                        press={() => (here() ? addAudioBookmark(playing(), position()) : primary())}
                      />
                    )
                    : null}
                </View>
              )}
          </Section>
          <Section title={t("About")}>
            <View style={{ gap: 18 }}>
              <Facts
                rows={[
                  [t("Author"), book.author],
                  [t("Reader"), book.reader],
                  [t("Published"), book.year ? String(book.year) : ""],
                  [t("Language"), book.language],
                  [t("Genres"), book.genres.join(", ")],
                ]}
              />
              {book.source
                ? (
                  <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                    <LinkChip name={t("Read the text")} url={book.source} />
                  </View>
                )
                : null}
            </View>
          </Section>
          {others().length
            ? (
              <View style={{ marginTop: -20 }}>
                <Rail
                  title={section() ? rowTitle(section()!) : t("More audiobooks")}
                  id="more-audiobooks"
                  note={plural(moreCount(), "{n} audiobook", "{n} audiobooks")}
                  more={moreBooks}
                  extra={
                    <SeeAll
                      id="see-all-more-audiobooks"
                      label={t("audiobooks")}
                      press={moreBooks}
                    />
                  }
                  items={others()}
                  itemWidth={cardWidth(mainWidth(), true)}
                  keyOf={(b) => b.id}
                  cell={(b) => <AudiobookCard book={b} prefix="more" />}
                />
              </View>
            )
            : null}
        </View>
      </CollapsingPage>
    </ListenFrame>
  );
}

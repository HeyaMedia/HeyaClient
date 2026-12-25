import { cleanup, computed, effect, List, signal, Text, untracked, View } from "nsh";
import {
  audiobookChapter,
  chapterQueue,
  minutes,
  nextAudiobookChapter,
  type Playable,
  time,
} from "../library";
import { describe, fixtures, sessionVersion } from "../api/client";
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
  addAudioBookmark,
  audioBookmarks,
  chooseRate,
  current,
  heard,
  isPlayed,
  openLibrary,
  openSection,
  paused,
  playing,
  position,
  rate,
  removeAudioBookmark,
  seek,
  setPlayed,
  sleep,
  spokenRates,
  start,
  stop,
  togglePause,
} from "../store";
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
import { Button, Circle, Empty, Tap } from "../components/Controls";
import { type Cell, Facts, Ledger, LinkChip, Section } from "../components/Details";
import { CollapsingPage } from "../components/Hero";
import { PathBar } from "../components/Path";
import { FilterBar, Rail } from "../components/Layout";
import { speedLabel } from "../components/ListeningControls";
import { notify } from "../components/Toast";
import { SeeAll } from "../components/BrowseControls";
import { ListButton } from "../components/ListButton";
import { AudiobookCard, EpisodeRow } from "./podcasts/Cards";
import { ListenFrame } from "./podcasts/Frame";
import { started } from "./podcasts/play";
import { Notice } from "./admin/parts";
import { Retry } from "../components/Retry";

const sleepChoices = ["Off", "15 min", "30 min", "45 min", "60 min", "End of chapter"];
function sleepChoice() {
  const t = sleep();
  if (!t) return "Off";
  if (t.kind === "track") return "End of chapter";
  return sleepChoices.find((c) => c === Math.ceil(t.left / 60) + " min") ?? "";
}
function setSleep(choice: string) {
  if (choice === "Off") sleep.set(null);
  else if (choice === "End of chapter") sleep.set({ kind: "track" });
  else sleep.set({ kind: "minutes", left: parseInt(choice, 10) * 60 });
}

export function AudiobookPage(p: { book: Audiobook }) {
  const book = p.book.server ? p.book : audiobooks().find((b) => b.id === p.book.id) ?? p.book;
  const remote = !!book.server;
  const scope = untracked(current).libraryScope;
  const detail = useBrowseRecords(() =>
    remote ? { view: "detail", id: book.id, library_id: scope } : undefined
  );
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
  if (remote) {
    effect(() => {
      const revision = chapterRevision(book.id);
      if (revision) untracked(detail.reload);
      untracked(() => void load(true));
    });
  }
  const samples = chapterQueue(book);
  const chapters = computed(() =>
    remote ? shelf().items.map((c) => audiobookChapter(book, record()!, c)) : samples
  );
  const count = () => remote ? record()?.total_count ?? shelf().total : samples.length;
  const total = () =>
    remote
      ? (record()?.duration_ms ?? (record()?.runtime_minutes ?? 0) * 60000) / 1000
      : samples.reduce((s, c) => s + c.duration, 0);
  const here = () => playing()?.audiobook?.id === book.id;
  const serverNext = computed(() => nextAudiobookChapter(book, record()));
  const next = computed(() => {
    const going = samples.findIndex((c) => playing()?.id === c.id || started(c));
    if (going >= 0) return { index: going, resume: heard(samples[going]) > 0 };
    const fresh = samples.findIndex((c) => !isPlayed(c));
    return { index: Math.max(0, fresh), resume: false };
  });
  const done = () =>
    samples.reduce((s, c) => s + (isPlayed(c) ? c.duration : Math.min(c.duration, heard(c))), 0);
  const fraction = () =>
    remote ? record()?.progress_fraction : total() ? done() / total() : undefined;
  const marks = () => audioBookmarks().filter((b) => b.parent === book.id);
  const play = (index: number, fromStart = false) => start(chapters(), index, fromStart);
  const playChapter = (chapter: Playable, fromStart = false, seekTo?: number) => {
    const items = chapters().slice();
    const index = items.findIndex((item) => item.id === chapter.id);
    if (index < 0) start([chapter], 0, fromStart, { seek: seekTo });
    else {
      items[index] = chapter;
      start(items, index, fromStart, { seek: seekTo });
    }
  };
  const canPlay = () =>
    remote
      ? (!!serverNext() && (!view() || !!view()!.primary)) || (here() && !paused())
      : samples.length > 0;
  const canRestart = () => remote ? !!view()?.restart : next().resume || next().index > 0;
  const action = () => {
    if (remote) {
      if (here() && !paused()) return { label: "Pause", detail: "", icon: "pause" as const };
      const chapter = serverNext()?.serverChapter;
      if (!chapter) return { label: "Unavailable", detail: "", icon: "play" as const };
      if (view()?.primary === "replay") {
        return { label: "Replay", detail: "", icon: "play" as const };
      }
      // The position is known before the page's details arrive.
      if (view()?.primary === "resume" || (!view() && chapter.resume_position > 0)) {
        return {
          label: "Resume chapter " + chapter.number,
          detail: "AT " + time(chapter.resume_position / 1000),
          icon: "play" as const,
        };
      }
      return {
        label: chapter.number > 1 ? "Play chapter " + chapter.number : "Start listening",
        detail: "",
        icon: "play" as const,
      };
    }
    if (!samples.length) return { label: "Unavailable", detail: "", icon: "play" as const };
    const n = next();
    const c = samples[n.index];
    if (here() && !paused()) {
      return { label: "Pause", detail: "CHAPTER " + (n.index + 1), icon: "pause" as const };
    }
    if (here()) {
      return {
        label: "Resume chapter " + (n.index + 1),
        detail: "AT " + time(position()),
        icon: "play" as const,
      };
    }
    if (n.resume) {
      return {
        label: "Resume chapter " + (n.index + 1),
        detail: "AT " + time(heard(c)),
        icon: "play" as const,
      };
    }
    if (n.index > 0) {
      return {
        label: "Play chapter " + (n.index + 1),
        detail: minutes(Math.round(c.duration / 60)).toUpperCase(),
        icon: "play" as const,
      };
    }
    return {
      label: "Start listening",
      detail: minutes(Math.round(total() / 60)).toUpperCase(),
      icon: "play" as const,
    };
  };
  const primary = () => {
    if (!remote) return here() ? togglePause() : play(next().index);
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
        notify("Some chapters were played since and were kept.");
      }
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify("Could not undo the change. " + describe(e), {
          tone: "poor",
          action: {
            label: "Retry",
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
        notify(restart ? "Reset audiobook progress." : "Marked audiobook played.", {
          action: { label: "Undo", run: () => void undo(token) },
        });
      }
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify("Could not change audiobook progress. " + describe(e), {
          tone: "poor",
          action: {
            label: "Retry",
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
      label: "Chapters",
      value: count() == null ? "—" : String(count()),
      note: (remote ? record()?.watched_count ?? 0 : samples.filter((c) => isPlayed(c)).length) +
        " played",
    },
    ...(total()
      ? [
        { label: "Length", value: minutes(Math.round(total() / 60)) },
        ...(!remote
          ? [{
            label: "Left",
            value: minutes(Math.round((total() - done()) / 60 / rate())),
            note: "at " + speedLabel(rate()),
            color: ink.accent,
          }]
          : []),
      ]
      : []),
    ...(fraction() != null
      ? [{ label: "Progress", value: Math.round(fraction()! * 100) + "%" }]
      : []),
    { label: "Bookmarks", value: String(marks().length) },
    ...(book.year ? [{ label: "Published", value: String(book.year) }] : []),
  ];
  const section = () => view()?.sections[0];
  const others = computed(() =>
    remote
      ? (detail.model()?.homeItemsOn(section()?.shelf ?? "").flatMap((i) =>
        i.kind === "audiobook" ? [i.book] : []
      ) ?? [])
      : audiobooks().filter((b) => b.id !== book.id)
  );
  const moreCount = () => section()?.total ?? others().length;
  const moreBooks = () => {
    const destination = section()?.more;
    if (destination) openLibrary(destination);
    else openSection(fixtures() ? "Podcasts" : "Books", "Audiobooks");
  };
  const chapterNumber = (id: string) => chapters().find((c) => c.id === id)?.serverChapter?.number;
  const openMark = async (item: string, at: number) => {
    try {
      if (!remote) {
        const index = samples.findIndex((c) => c.id === item);
        if (index < 0) return;
        if (playing()?.id !== item) start(samples, index, true);
        return seek(at);
      }
      let chapter = chapters().find((c) => c.id === item)?.serverChapter;
      let offset = shelf().next;
      while (!chapter && offset !== null) {
        const page = await readChapters(book.id, offset, 200);
        if (version !== untracked(sessionVersion)) return;
        chapter = page.items.find((c) => c.id === item);
        offset = page.next_offset != null && page.next_offset > offset ? page.next_offset : null;
      }
      if (!chapter) return notify("This chapter is no longer available.", { tone: "poor" });
      playChapter(audiobookChapter(book, record()!, chapter), true, at);
    } catch (e) {
      if (version === untracked(sessionVersion)) {
        notify("Could not open the bookmark. " + describe(e), { tone: "poor" });
      }
    }
  };
  return (
    <ListenFrame
      active="Audiobooks"
      art={book.cover}
      audiobookCount={view()?.library_total}
      libraryId={scope}
    >
      <CollapsingPage
        at={300}
        bar={
          <>
            <PathBar
              parts={[
                { id: "go-to-books", label: "Books", open: () => openSection("Books") },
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
            },
          ]}
        >
          <View style={{ width: compact() ? 118 : 224, aspectRatio: 1 }}>
            <BookCover
              cover={book.cover}
              title={book.title}
              author={book.author}
              square
              radius={radius.card}
            />
          </View>
          <View style={{ gap: 12, flex: 1, minWidth: 0, alignItems: "flex-start" }}>
            <Text style={[type.mono, within, { color: ink.accent }]}>
              {["AUDIOBOOK", ...book.genres].join("  ·  ").toUpperCase()}
            </Text>
            <Text role="header" style={headline(book.title)}>
              {book.title}
            </Text>
            {book.author
              ? <Text style={[type.title, within, { color: ink.accent }]}>{book.author}</Text>
              : null}
            <Text style={[type.meta, within]}>
              {[
                book.reader ? "Read by " + book.reader : "",
                count() == null ? "" : count() + " chapters",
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
                  action={<Retry small label="Retry" press={detail.retry} />}
                />
              )
              : null}
            {serverNext() && !(here() && !paused())
              ? <Text style={type.meta}>{serverNext()!.title}</Text>
              : null}
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Button
                id="audiobook-play"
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
                    label="Play from start"
                    disabled={marking()}
                    press={() => {
                      if (remote) return void mark(false, undefined, true);
                      setPlayed(samples, false);
                      play(0, true);
                    }}
                  />
                )
                : null}
              {remote && !!count() && !record()?.finished
                ? (
                  <Button
                    id="audiobook-mark-played"
                    small={compact()}
                    quiet
                    icon="check"
                    label="Mark book played"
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
                    label={"Bookmark at " + time(position())}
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
        <Ledger cells={cells()} />
        <View style={{ gap: 30, paddingTop: 26 }}>
          <Section title="Listening" note={here() ? "NOW PLAYING" : undefined}>
            <View style={{ gap: 14 }}>
              <View style={{ gap: 6 }}>
                <Text style={type.mono}>SPEED</Text>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar
                    items={spokenRates().map(speedLabel)}
                    active={speedLabel(rate())}
                    choose={(label) =>
                      chooseRate(spokenRates().find((r) => speedLabel(r) === label) ?? 1)}
                  />
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <View style={[row, { gap: 10 }]}>
                  <Text style={type.mono}>SLEEP TIMER</Text>
                  {sleep()?.kind === "minutes"
                    ? (
                      <Text style={[type.mono, { color: ink.accent }]}>
                        PAUSES IN {time((sleep() as { left: number }).left)}
                      </Text>
                    )
                    : sleep()?.kind === "track"
                    ? (
                      <Text style={[type.mono, { color: ink.accent }]}>
                        PAUSES AT THE END OF THE CHAPTER
                      </Text>
                    )
                    : null}
                </View>
                <View style={{ marginLeft: -5 }}>
                  <FilterBar items={sleepChoices} active={sleepChoice()} choose={setSleep} />
                </View>
              </View>
            </View>
          </Section>
          <Section title="Chapters" count={count()}>
            {summaryError()
              ? (
                <Notice
                  id="audiobook-progress-error"
                  tone="fair"
                  text={"Could not reload progress. " + summaryError()}
                  action={
                    <Retry
                      small
                      label="Retry"
                      press={() => void refreshSummary()}
                    />
                  }
                />
              )
              : null}
            {remote && chapters().length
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
              : samples.length
              ? (
                <View>
                  <Each of={samples} key={(c) => c.id}>
                    {(c, i) => (
                      <EpisodeRow
                        item={c()}
                        number={i() + 1}
                        description={book.chapters[i()].reader &&
                            book.chapters[i()].reader !== book.reader
                          ? "Read by " + book.chapters[i()].reader
                          : undefined}
                        play={() => play(i())}
                      />
                    )}
                  </Each>
                </View>
              )
              : shelf().busy || shelf().error
              ? null
              : (
                <Empty
                  title="No chapters available"
                  text="This audiobook has no playable chapter files yet."
                  action="Browse audiobooks"
                  press={() => openSection(fixtures() ? "Podcasts" : "Books", "Audiobooks")}
                />
              )}
            {shelf().error
              ? (
                <Notice
                  id="audiobook-chapters-error"
                  tone="fair"
                  text={"Could not load chapters. " + shelf().error}
                  action={
                    <Retry
                      small
                      label="Retry"
                      press={() => void load(shelf().reload)}
                    />
                  }
                />
              )
              : shelf().busy
              ? <Text style={type.meta} accessibilityState={{ busy: true }}>Loading chapters…</Text>
              : remote && shelf().next !== null
              ? (
                <Button
                  id="audiobook-more-chapters"
                  small
                  label="Load more chapters"
                  press={() => void load()}
                />
              )
              : null}
          </Section>
          <Section title="Bookmarks" count={marks().length}>
            {marks().length
              ? (
                <View>
                  <Each of={marks()} key={(b) => b.id}>
                    {(b) => (
                      <View style={[row, { gap: 16, borderBottomWidth: 1, borderColor: ink.rule }]}>
                        <Tap
                          id={"bookmark-" + b().id}
                          label={"Play " + b().title + " from " + time(b().at)}
                          press={() =>
                            void openMark(b().item, b().at)}
                          style={[
                            row,
                            {
                              flex: 1,
                              gap: 14,
                              minHeight: 52,
                              paddingHorizontal: 12,
                              borderRadius: radius.button,
                            },
                          ]}
                        >
                          <Text style={[type.time, { width: 52, color: ink.accent }]}>
                            {time(b().at)}
                          </Text>
                          <Text style={[type.title, { flex: 1, numberOfLines: 1 }]}>
                            {b().title}
                          </Text>
                          {!remote || chapterNumber(b().item)
                            ? (
                              <Text style={type.mono}>
                                CHAPTER {remote
                                  ? chapterNumber(b().item)
                                  : samples.findIndex((c) => c.id === b().item) + 1}
                              </Text>
                            )
                            : null}
                        </Tap>
                        <Circle
                          id={"remove-bookmark-" + b().id}
                          label={"Remove bookmark at " + time(b().at)}
                          icon="close"
                          size={16}
                          color={ink.secondary}
                          press={() => {
                            const removed = b();
                            removeAudioBookmark(removed.id);
                            notify("Bookmark removed", {
                              action: {
                                label: "Undo",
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
                    Add a bookmark from the playbar or this page while the book plays.
                  </Text>
                  {canPlay()
                    ? (
                      <Button
                        small
                        label={here() ? "Bookmark at " + time(position()) : "Start listening"}
                        press={() => (here() ? addAudioBookmark(playing(), position()) : primary())}
                      />
                    )
                    : null}
                </View>
              )}
          </Section>
          <Section title="About">
            <View style={{ gap: 18 }}>
              <Facts
                rows={[
                  ["Author", book.author],
                  ["Reader", book.reader],
                  ["Published", book.year ? String(book.year) : ""],
                  ["Language", book.language],
                  ["Genres", book.genres.join(", ")],
                ]}
              />
              {book.source
                ? (
                  <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                    <LinkChip name="Read the text" url={book.source} />
                  </View>
                )
                : null}
            </View>
          </Section>
          {others().length
            ? (
              <View style={{ marginTop: -20 }}>
                <Rail
                  title={section()?.title ?? "More audiobooks"}
                  id="more-audiobooks"
                  note={moreCount() + (moreCount() === 1 ? " audiobook" : " audiobooks")}
                  more={moreBooks}
                  extra={
                    <SeeAll
                      id="see-all-more-audiobooks"
                      label="audiobooks"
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

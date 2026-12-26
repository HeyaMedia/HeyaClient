// The rows and cards of episodes, podcasts and audiobooks.
import { type JSX, signal, Text, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { latest } from "../../api/catalog";
import { isSubscribed } from "../../api/podcasts";
import { addNext, Card } from "../../components/Cards";
import { ArtView, Button, Circle, Progress, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { chapterQueue, longDate, minutes, type Playable, time } from "../../library";
import { type Audiobook, type PodcastEpisode } from "../../model";
import { openAudiobook, playing } from "../../store";
import {
  cardWidth,
  center,
  compact,
  curve,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  rounding,
  row,
  type,
} from "../../theme";
import { heard, isPlayed, minutesLeft, resume, setPlayed, started } from "./play";

export function Tag(p: { text: string; color?: string }) {
  return (
    <Text
      style={[
        type.mono,
        {
          fontSize: 9.5,
          letterSpacing: 0.8,
          color: p.color ?? ink.muted,
          paddingHorizontal: 6,
          paddingVertical: 2,
          borderRadius: 4,
          borderWidth: 1,
          borderColor: ink.rule,
        },
      ]}
    >
      {p.text}
    </Text>
  );
}

/**
 * One podcast episode or audiobook chapter: its place, played state,
 * progress, and actions. Episodes with a long description expand in place.
 */
export function EpisodeRow(p: {
  item: Playable;
  number: number;
  play: () => void;
  markPlayed?: (finished: boolean) => void;
  showArt?: boolean;
  description?: string;
  date?: string;
  /** Offer Play next also in a narrow window. */
  keepNext?: boolean;
}) {
  const open = signal(false);
  const active = () => playing()?.id === p.item.id;
  const done = () => isPlayed(p.item);
  const partly = () => started(p.item);
  // Only an episode of a show that the account follows can be new to it.
  const followed = () => {
    const e = p.item.episode as { audio?: string; show?: string; fresh?: boolean } | undefined;
    return !e?.audio || (e.fresh ?? isSubscribed(e.show ?? ""));
  };
  // A list may recycle the row for another item: read the item each time.
  const episode = () => p.item.episode as PodcastEpisode | undefined;
  /** The row shows two lines of the description, so a longer one opens below it. */
  const notes = () => {
    const now = episode();
    return now?.notes ?? ((now?.summary?.length ?? 0) > 150 ? now?.summary : undefined);
  };
  const more = () => !!notes();
  const label = () =>
    partly()
      ? t("Resume {title} at {at}", { title: p.item.title, at: time(heard(p.item)) })
      : t("Play {title}", { title: p.item.title });
  return (
    <View style={{ borderBottomWidth: 1, borderColor: ink.rule }}>
      <View style={[row, { gap: 4 }]}>
        <Tap
          id={"episode-" + p.item.id}
          label={label()}
          press={p.play}
          style={[
            row,
            {
              flex: 1,
              minWidth: 0,
              gap: 14,
              ...rounding.button,
              paddingHorizontal: 12,
              minHeight: 60,
              paddingVertical: 11,
              alignItems: "flex-start",
              backgroundColor: active() ? ink.selected : ink.clear,
            },
          ]}
        >
          <View style={[center, { width: 24, height: 22 }]}>
            {active()
              ? <Icon name="music" size={17} color={ink.accent} />
              : done()
              ? <Icon name="check" size={16} color={ink.muted} />
              : p.number
              ? <Text style={[type.meta, { fontVariant: ["tabular-nums"] }]}>{p.number}</Text>
              : null}
          </View>
          {p.showArt
            ? (
              <View style={{ width: 48, height: 48 }}>
                <ArtView src={p.item.image} radius={6} />
              </View>
            )
            : null}
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              <Text
                style={[
                  type.title,
                  {
                    flexShrink: 1,
                    numberOfLines: 1,
                    color: active() ? ink.accent : done() ? ink.muted : ink.text,
                  },
                ]}
              >
                {p.item.title}
              </Text>
              {done() && !active() ? <Tag text={capitals(t("Played"))} /> : null}
              {!done() && !partly() && !active() && p.date && followed()
                ? <Tag text={capitals(t("New"))} color={ink.accent} />
                : null}
            </View>
            <Text style={[type.meta, { numberOfLines: 1 }]}>
              {[
                p.showArt ? p.item.subtitle : "",
                p.date ? longDate(p.date) : "",
                minutes(Math.round(p.item.duration / 60)),
              ]
                .filter(Boolean)
                .join("  ·  ")}
            </Text>
            {p.description && !compact() && !(open() && notes() === p.description)
              ? (
                <Text
                  style={[type.meta, { numberOfLines: 2, color: ink.secondary, lineHeight: 19 }]}
                >
                  {p.description}
                </Text>
              )
              : null}
            {partly() || (active() && !done())
              ? (
                <View style={[row, { gap: 10, marginTop: 3, maxWidth: 360 }]}>
                  <View style={{ flex: 1 }}>
                    <Progress fraction={heard(p.item) / p.item.duration} />
                  </View>
                  <Text style={[type.time, { color: ink.accent }]}>
                    {t("{item} min left", { item: minutesLeft(p.item) })}
                  </Text>
                </View>
              )
              : null}
          </View>
        </Tap>
        <View style={[row, { gap: 4, alignSelf: "center" }]}>
          {!compact() || p.keepNext
            ? (
              <Circle
                id={"next-" + p.item.id}
                label={t("Play {title} next", { title: p.item.title })}
                icon="playNext"
                size={17}
                color={ink.secondary}
                press={() => addNext([p.item])}
              />
            )
            : null}
          <Circle
            id={"played-" + p.item.id}
            label={done()
              ? t("Mark {title} as unplayed", { title: p.item.title })
              : t("Mark {title} as played", { title: p.item.title })}
            icon="check"
            size={17}
            selected={done()}
            color={done() ? ink.accent : ink.secondary}
            press={() => p.markPlayed ? p.markPlayed(!done()) : setPlayed([p.item], !done())}
          />
          {more()
            ? (
              <Circle
                id={"notes-" + p.item.id}
                label={open()
                  ? t("Hide notes for {title}", { title: p.item.title })
                  : t("Show notes for {title}", { title: p.item.title })}
                icon="info"
                size={17}
                selected={open()}
                color={open() ? ink.accent : ink.secondary}
                press={() => open.update((v) => !v)}
              />
            )
            : null}
        </View>
      </View>
      {open() && more()
        ? (
          <View
            style={{
              paddingLeft: compact() ? 12 : 50,
              paddingRight: 12,
              paddingBottom: 18,
              gap: 14,
            }}
          >
            {notes()
              ? (
                <View style={{ gap: 8, maxWidth: 720 }}>
                  <Text style={type.mono}>{capitals(t("Show notes"))}</Text>
                  <Text style={type.body}>{notes()}</Text>
                </View>
              )
              : null}
            {partly()
              ? (
                <View style={{ alignItems: "flex-start" }}>
                  <Button
                    small
                    icon="restart"
                    label={t("Play from start")}
                    press={() => resume(p.item, true)}
                  />
                </View>
              )
              : null}
          </View>
        )
        : null}
    </View>
  );
}

/** A started episode or chapter: art, progress, and the time left. */
export function ListenCard(p: { item: Playable }) {
  const label = () => {
    if (p.item.audiobook) {
      const index = p.item.audiobook.chapters.findIndex((c) => c.id === p.item.id);
      return capitals(t("Chapter {index}", { index: index + 1 }));
    }
    return p.item.episode?.number
      ? capitals(t("Episode {number}", { number: p.item.episode.number }))
      : capitals(t("Episode"));
  };
  return (
    <Tap
      id={"continue-" + p.item.id}
      label={t("Resume {title} at {item}", { title: p.item.title, item: time(heard(p.item)) })}
      press={() => resume(p.item)}
      hover={{ opacity: 0.86 }}
      style={{ gap: 10, ...rounding.art }}
    >
      <View style={{ width: "100%", aspectRatio: 1, ...rounding.art, overflow: "hidden" }}>
        <ArtView src={p.item.image} fallback={p.item.subtitle} />
        <View
          style={[fill, {
            backgroundImage: ink.bottom,
            justifyContent: "space-between",
            padding: 11,
          }]}
        >
          <Text
            style={[
              type.mono,
              {
                alignSelf: "flex-start",
                color: ink.onArt,
                fontSize: 9.5,
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 4,
                backgroundColor: ink.badge,
              },
            ]}
          >
            {playing()?.id === p.item.id ? capitals(t("Playing")) : label()}
          </Text>
          <View style={{ gap: 9 }}>
            <View style={[row, { justifyContent: "space-between" }]}>
              <View
                style={[
                  center,
                  {
                    width: 31,
                    height: 31,
                    borderRadius: 18,
                    borderCurve: curve(),
                    backgroundColor: ink.artPill,
                    borderColor: ink.track,
                    borderWidth: 1,
                  },
                ]}
              >
                <Icon name="play" size={14} />
              </View>
              <Text style={[type.time, { color: ink.onArt }]}>
                {t("{item} min left", { item: minutesLeft(p.item) })}
              </Text>
            </View>
            <Progress fraction={heard(p.item) / p.item.duration} />
          </View>
        </View>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={[type.title, { numberOfLines: 1 }]}>{p.item.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>{p.item.subtitle}</Text>
      </View>
    </Tap>
  );
}

export function AudiobookCard(p: { book: Audiobook; prefix: string }) {
  const chapters = chapterQueue(p.book);
  const at = () => chapters.findIndex((c) => started(c) || playing()?.id === c.id);
  const badge = () => {
    const record = latest(p.book.server);
    if (!record) {
      return at() >= 0
        ? t("Chapter {at} of {chapters}", { at: at() + 1, chapters: chapters.length })
        : plural(chapters.length, "{n} chapters", "{n} chapters");
    }
    if (record.finished) return t("Played");
    const total = record.total_count;
    const number = record.next?.number;
    if (number && record.watch_state === "in_progress") {
      return (total
        ? t("Chapter {number} of {total}", { number, total })
        : t("Chapter {number}", { number }));
    }
    return total == null ? undefined : plural(total, "{n} chapter", "{n} chapters");
  };
  return (
    <Card
      id={p.prefix + "-" + p.book.id}
      title={p.book.title}
      subtitle={p.book.author}
      icon="headphones"
      shape="square"
      src={p.book.cover}
      badge={badge()}
      press={() => openAudiobook(p.book)}
    />
  );
}

export function Grid<T>(p: { items: T[]; keyOf: (t: T) => string; cell: (t: T) => JSX.Element }) {
  const tile = () => cardWidth(mainWidth(), true);
  return (
    <View
      style={{
        paddingHorizontal: inset(),
        paddingTop: 22,
        flexDirection: "row",
        flexWrap: "wrap",
        gap: gap(),
        rowGap: 26,
      }}
    >
      <Each of={p.items} key={p.keyOf}>
        {(entry) => <View style={{ width: tile() }}>{p.cell(entry())}</View>}
      </Each>
    </View>
  );
}

// The Podcasts tab -----------------------------------------------------------

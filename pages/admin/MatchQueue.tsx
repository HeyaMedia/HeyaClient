// The items of a library with several possible records, made for thousands of
// them: short rows, pages that load while you work, groups by reason, several
// at once and a key for every step.
import { batch, cleanup, computed, keymap, List, Scroll, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { inside, later, plural, said, t } from "../../i18n";
import { fromSay, fromSays } from "../../i18n/say";
import { describe } from "../../api/client";
import { decide, type ReviewRow } from "../../api/libraryReview";
import { live } from "../../api/live";
import * as admin from "../../api/admin";
import * as matching from "../../api/matching";
import { mostItems, removals } from "../../api/trash";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { center, ink, rounding, row, type } from "../../theme";
import { AcceptedAlbums } from "./AcceptedAlbums";
import { BestGuess } from "./BestGuess";
import { count, named } from "./format";
import { compared, facts, Half } from "./matchParts";
import { MatchRun } from "./MatchRun";
import {
  Choices,
  confirmation,
  Fold,
  More,
  narrow,
  Notice,
  outcome,
  Part,
  Pending,
  TickBox,
} from "./parts";
import { MoveToTrash, outcomeOf } from "./Trash";

/** The most rows that the server sends at once. */
const pageSize = 50;
const square = (kind: string) =>
  ["album", "release", "release_group", "artist", "recording", "track"].includes(kind);

/** Why an item waits, as the server sorts them. It reads the newest ones in the background. */
const groups = () => [
  { id: "clear", label: t("Likely match") },
  { id: "one", label: t("One suggestion") },
  { id: "same_name", label: t("Same name") },
  { id: "several", label: t("Several suggestions") },
  { id: "none", label: t("No suggestion") },
  { id: "unread", label: t("Not sorted yet") },
];
const kinds = () => [
  { id: "movie", label: t("Movies") },
  { id: "series", label: t("Series") },
  { id: "season", label: t("Seasons") },
  { id: "episode", label: t("Episodes") },
  // An album settles its songs, and both settle their artists.
  { id: "album", label: t("Albums") },
  { id: "track", label: t("Songs") },
  { id: "artist", label: t("Artists") },
  { id: "book", label: t("Books") },
  { id: "audiobook", label: t("Audiobooks") },
];
const steps = ["album", "track", "artist"];
/** What the server says when it knows no more than the group. */
const vague = later("Several records could fit, or the only one is not certain. Pick one.");
/** The best candidate. The server puts it first, and `reason_text` speaks about it. */
export function suggestion(item: ReviewRow): matching.Candidate | undefined {
  return item.candidates[0];
}
const why = (c: matching.Candidate) =>
  [...compared(c), ...c.why.map((text, i) => fromSay(c.why_say?.[i], text))].join(" ");
const about = (c: matching.Candidate) =>
  facts([
    c.artist,
    c.year,
    c.runtime_minutes && t("{n} min", { n: c.runtime_minutes }),
    c.album,
    c.note,
  ]);

function Candidate(p: {
  id: string;
  digit: number;
  item: matching.Candidate;
  disabled: boolean;
  choose: () => void;
}) {
  const wide = () => square(p.item.kind);
  return (
    <Tap
      depth="raised"
      id={p.id}
      label={p.item.year
        ? t("Choose {title}, {year}", { title: p.item.title, year: p.item.year })
        : t("Choose {title}", { title: p.item.title })}
      disabled={p.disabled}
      press={p.choose}
      style={[row, {
        width: narrow() ? "100%" : 330,
        gap: 14,
        padding: 10,
        alignItems: "flex-start",
        ...rounding.button,
        borderWidth: 1,
        borderColor: p.item.sure ? ink.good : ink.rule,
        backgroundColor: ink.raised,
      }]}
    >
      <View style={{ width: 74, height: wide() ? 74 : 111 }}>
        <ArtView
          src={p.item.poster ?? undefined}
          radius={6}
          fallbackIcon={wide() ? "music" : "movie"}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={[type.label, { numberOfLines: 2 }]}>{p.item.title}</Text>
        <Text style={[type.meta, { numberOfLines: 2 }]}>
          {about(p.item) || (p.item.details_pending ? t("Reading…") : named(p.item.kind))}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 3 }]}>{why(p.item)}</Text>
        <Text style={[type.meta, { fontWeight: 700, color: ink.accent, paddingTop: 2 }]}>
          {p.digit <= 9 ? t("Use this  {digit}", { digit: p.digit }) : t("Use this")}
        </Text>
      </View>
    </Tap>
  );
}

function Waiting(p: {
  item: ReviewRow;
  open: boolean;
  picked: boolean;
  /** A row without a suggestion can be picked too, to remove its files. */
  removable: boolean;
  toggle: () => void;
  pick: () => void;
  choose: (candidate: matching.Candidate) => void;
  other: () => void;
  node: (node: ViewRef) => void;
  focus: () => void;
}) {
  const best = computed(() => suggestion(p.item));
  const all = signal(false);
  const shown = () => all() ? p.item.candidates : p.item.candidates.slice(0, 6);
  const art = () => square(p.item.kind) ? 44 : 34;
  return (
    <View
      testID={"undecided-" + p.item.id}
      onFocusIn={p.focus}
      style={{
        ...rounding.button,
        borderWidth: 1,
        borderColor: p.open ? ink.rule : "transparent",
        backgroundColor: p.picked ? ink.selected : p.open ? ink.surface : "transparent",
        marginBottom: 2,
      }}
    >
      <View style={[row, { gap: 10, padding: 6, flexWrap: narrow() ? "wrap" : "nowrap" }]}>
        <Tap
          id={"pick-" + p.item.id}
          label={p.picked
            ? t("Deselect {title}", { title: p.item.title })
            : t("Select {title}", { title: p.item.title })}
          selected={p.picked}
          disabled={!(best() || p.removable) || !p.item.enabled}
          press={p.pick}
          style={[center, { width: 36, height: 44, ...rounding.button }]}
        >
          <TickBox on={p.picked} />
        </Tap>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Tap
            id={"open-" + p.item.id}
            node={p.node}
            label={p.open
              ? t("Hide the suggestions for {title}", { title: p.item.title })
              : t("Show the suggestions for {title}", { title: p.item.title })}
            press={p.toggle}
            style={[row, { gap: 14, minHeight: 52, padding: 4, ...rounding.button }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={[type.label, { numberOfLines: 1 }]}>{p.item.title}</Text>
              <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                {facts([
                  named(p.item.kind),
                  p.item.context,
                  p.item.year,
                  plural(p.item.files, "{n} file", "{n} files"),
                ])}
              </Text>
              {p.item.reason_text && !(best()?.why.length && p.item.reason_text === vague)
                ? (
                  <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
                    {fromSays(p.item.reason_say, p.item.reason_text)}
                  </Text>
                )
                : null}
            </View>
            <Icon name="right" size={13} color={ink.muted} />
            <View style={[row, { flex: 1, minWidth: 0, gap: 10 }]}>
              {best()
                ? (
                  <View style={{ width: art(), height: square(p.item.kind) ? 44 : 51 }}>
                    <ArtView
                      src={best()!.poster ?? undefined}
                      radius={5}
                      fallbackIcon={square(p.item.kind) ? "music" : "movie"}
                    />
                  </View>
                )
                : null}
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text style={[type.label, { numberOfLines: 1 }]}>
                  {best()?.title ??
                    (p.item.candidates_pending
                      ? t("Reading the suggestions…")
                      : t("No suggestion"))}
                </Text>
                {best()
                  ? (
                    <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                      {facts([
                        about(best()!) || (best()!.details_pending && t("Reading…")),
                        p.item.candidates.length > 1 &&
                        t("1 of {candidates}", { candidates: p.item.candidates.length }),
                      ])}
                    </Text>
                  )
                  : null}
                {best() && why(best()!)
                  ? (
                    <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
                      {why(best()!)}
                    </Text>
                  )
                  : null}
              </View>
            </View>
          </Tap>
        </View>
        {best()
          ? (
            <Button
              small
              quiet={!best()!.sure}
              id={"accept-" + p.item.id}
              icon="check"
              label={t("Accept")}
              disabled={!p.item.enabled}
              press={() => p.choose(best()!)}
            />
          )
          : (
            <Button
              small
              quiet
              id={"undecided-other-" + p.item.id}
              label={t("Search")}
              icon="search"
              press={p.other}
            />
          )}
      </View>
      {p.open
        ? (
          <View style={{ gap: 12, padding: 12, paddingTop: 4 }}>
            <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
              {p.item.path || p.item.folder || p.item.evidence}
            </Text>
            <View style={[row, { gap: 10, flexWrap: "wrap", alignItems: "stretch" }]}>
              <Each of={shown()} key={(c) => c.choice}>
                {(c, i) => (
                  <Candidate
                    id={"candidate-" + p.item.id + "-" + i()}
                    digit={i() + 1}
                    item={c()}
                    disabled={!p.item.enabled}
                    choose={() => p.choose(c())}
                  />
                )}
              </Each>
            </View>
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              {p.item.candidates.length > shown().length
                ? (
                  <Button
                    small
                    quiet
                    label={t("Show all {candidates}", { candidates: p.item.candidates.length })}
                    press={() => all.set(true)}
                  />
                )
                : null}
              {best()
                ? (
                  <Button
                    small
                    quiet
                    icon="search"
                    id={"undecided-other-" + p.item.id}
                    label={t("Something else")}
                    press={p.other}
                  />
                )
                : null}
            </View>
          </View>
        )
        : null}
    </View>
  );
}

const settling: Record<string, string> = {
  album: later("Follows its album."),
  open_work: later("Follows its songs and albums, which are still open."),
  guest: later("A guest in the credits of other artists."),
  album_not_found: later("Heya could not find its album online."),
};
/** Items beside the queue, a page at a time. */
function Aside(p: {
  library: string;
  group: string;
  kind?: string;
  size: number;
  open: (item: ReviewRow) => void;
  /** Asks to remove the files of these items, when the server has a trash. */
  remove?: (ids: string[], done: () => void) => void;
}) {
  const picked = signal<ReadonlySet<string>>(new Set());
  const extra = signal<ReviewRow[]>([]);
  const busy = signal(false);
  const error = signal("");
  const read = async (offset: number) =>
    (await matching.undecided(p.library, {
      offset,
      limit: pageSize,
      kind: p.kind,
      group: p.group,
    })).rows;
  const state = live(() => read(0));
  const rows = () => [...(state.data() ?? []), ...extra()];
  const chosen = () => rows().filter((r) => picked().has(r.id)).map((r) => r.id);
  const pick = (id: string) =>
    picked.update((all) => {
      const set = new Set(all);
      if (!set.delete(id)) set.add(id);
      return set;
    });
  const removed = () => {
    picked.set(new Set());
    extra.set([]);
    void state.refresh();
  };
  async function next() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const page = await read(untracked(rows).length);
      extra.update((all) => [...all, ...page]);
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 6 }}>
      <Pending live={state} id={"queue-" + p.group} what={t("these items")} />
      {p.remove && rows().length
        ? (
          <View style={[row, { gap: 10, flexWrap: "wrap", minHeight: 40 }]}>
            <Button
              small
              quiet
              id={"aside-pick-all-" + p.group}
              label={chosen().length === rows().length
                ? t("Deselect all")
                : plural(rows().length, "Select the {n} shown", "Select the {n} shown")}
              press={() =>
                picked.set(
                  chosen().length === rows().length ? new Set() : new Set(rows().map((r) => r.id)),
                )}
            />
            {chosen().length
              ? (
                <Button
                  small
                  id={"aside-trash-" + p.group}
                  label={plural(chosen().length, "Remove {n} item…", "Remove {n} items…")}
                  disabled={chosen().length > mostItems}
                  press={() => p.remove?.(chosen(), removed)}
                />
              )
              : null}
          </View>
        )
        : null}
      <List
        each={rows()}
        viewport="parent"
        keyExtractor={(r) => r.id}
        estimatedItemSize={48}
      >
        {(r) => (
          <View style={[row, { gap: 12, minHeight: 48, paddingHorizontal: 8 }]}>
            {p.remove
              ? (
                <Tap
                  id={"aside-pick-" + r().id}
                  label={picked().has(r().id)
                    ? t("Deselect {title}", { title: r().title })
                    : t("Select {title}", { title: r().title })}
                  selected={picked().has(r().id)}
                  press={() => pick(untracked(r).id)}
                  style={[center, { width: 36, height: 44, ...rounding.button }]}
                >
                  <TickBox on={picked().has(r().id)} />
                </Tap>
              )
              : null}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={[type.label, { numberOfLines: 1 }]}>{r().title}</Text>
              <Text style={[type.meta, { fontSize: 12, numberOfLines: 2 }]}>
                {facts([
                  named(r().kind),
                  r().context,
                  r().year,
                  r().settles
                    ? said(settling[r().settles!])
                    : fromSays(r().reason_say, r().reason_text),
                ])}
              </Text>
            </View>
            <Button
              small
              quiet
              id={"aside-" + r().id}
              icon="search"
              label={t("Search")}
              about={r().title}
              press={() => p.open(r())}
            />
          </View>
        )}
      </List>
      {error() ? <Notice tone="poor" text={error()} /> : null}
      {rows().length && rows().length < p.size
        ? (
          <More
            id={"queue-" + p.group + "-more"}
            more
            busy={busy()}
            label={t("Show more of {size}", { size: count(p.size) })}
            press={() => void next()}
          />
        )
        : null}
    </View>
  );
}

/** Title, artist and year are the same on both sides, as far as both are known. */
const same = (a: matching.Accepted) => {
  const equal = (x?: string | number | null, y?: string | number | null) =>
    x == null || y == null || String(x).toLowerCase() === String(y).toLowerCase();
  return equal(a.title, a.candidate) && equal(a.artist, a.candidate_artist) &&
    equal(a.year, a.candidate_year);
};

/** Every likely match with a tick. No covers: the list can hold a thousand rows. */
function ClearOnes(p: {
  rows: matching.Accepted[];
  close: () => void;
  accept: (ids: string[]) => Promise<void>;
}) {
  const without = signal<ReadonlySet<string>>(new Set());
  const busy = signal(false);
  const error = signal("");
  const chosen = () => p.rows.filter((r) => !without().has(r.id));
  const flip = (id: string) =>
    without.update((all) => {
      const next = new Set(all);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  async function accept() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await p.accept(untracked(chosen).map((r) => r.id));
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      label={t("Likely matches")}
      title={plural(p.rows.length, "{n} likely match", "{n} likely matches")}
      eyebrow={t("Your files → the suggestion")}
      closeId="clear-close"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={820}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 20, paddingVertical: 12 }}>
        <List
          each={p.rows}
          viewport="parent"
          keyExtractor={(r) => r.id}
          estimatedItemSize={narrow() ? 92 : 56}
        >
          {(r) => (
            <Tap
              id={"clear-" + r().id}
              label={without().has(r().id)
                ? t("Add {title}", { title: r().title })
                : t("Leave out {title}", { title: r().title })}
              selected={!without().has(r().id)}
              press={() => flip(untracked(r).id)}
              style={[row, { gap: 14, minHeight: 52, padding: 6, ...rounding.button }]}
            >
              <TickBox on={!without().has(r().id)} />
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  flexDirection: narrow() ? "column" : "row",
                  gap: narrow() ? 4 : 14,
                }}
              >
                <Half title={r().title} note={facts([r().artist, r().year])} />
                <Half
                  title={r().candidate}
                  note={facts([r().candidate_artist, r().candidate_year])}
                />
              </View>
            </Tap>
          )}
        </List>
      </Scroll>
      <View style={{ gap: 12, padding: 20, borderTopWidth: 1, borderColor: ink.rule }}>
        {error() ? <Notice id="clear-error" tone="poor" text={error()} /> : null}
        <Text style={type.meta}>
          {t(
            "These are good guesses, and some can be wrong. The ones that differ stand first. Take the tick from a row that is wrong. Undo takes everything back while this page is open.",
          )}
        </Text>
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button id="clear-cancel" quiet label={t("Close")} disabled={busy()} press={p.close} />
          <Button
            id="clear-accept"
            primary
            icon="check"
            label={busy()
              ? t("Accepting…")
              : t("Accept {chosen}", { chosen: count(chosen().length) })}
            disabled={busy() || !chosen().length}
            press={() => void accept()}
          />
        </View>
      </View>
    </Modal>
  );
}
type Page = Awaited<ReturnType<typeof matching.undecided>>;

/** Items of one library with several possible records. Quiet when there are none. */
export function MatchQueue(p: {
  library: string;
  name: string;
  /** Albums come first, then songs, then artists. */
  music?: boolean;
  /** The keyboard starts on the first row. */
  start?: boolean;
  open: (item: ReviewRow) => void;
  changed?: () => void;
  /** Opens the queue of this library alone. With it, only the first rows show here. */
  all?: () => void;
}) {
  const size = p.all ? 3 : pageSize;
  const rows = signal<ReviewRow[]>([]);
  /** How many items the server has for this choice. Undefined while it still counts them. */
  const total = signal<number | undefined>(0);
  /** The last page was full, so there may be more also before the count is known. */
  const full = signal(false);
  const gone = signal<ReadonlySet<string>>(new Set());
  const picked = signal<ReadonlySet<string>>(new Set());
  const ordered = !!p.music && !p.all;
  const kind = signal(ordered ? steps[0] : "all");
  const clear = signal<matching.Accepted[] | null>(null);
  const group = signal("all");
  const counts = signal<Page["counts"] | undefined>(undefined);
  /** The server can fix everything at once, so the smaller button is not needed. */
  const guesses = signal(false);
  const opened = signal("");
  const paging = signal(false);
  const sending = signal(false);
  const checking = signal("");
  const result = outcome();
  const confirm = confirmation();
  /** One item after the other, over the page. */
  const running = signal(false);
  /** Older servers have no trash. */
  const bin = p.all ? undefined : live(() => removals());
  const removable = () => !!bin?.data();
  /** The items whose files somebody wants to remove. */
  const removing = signal<{ ids: string[]; done: () => void } | null>(null);
  const said = signal("");
  const say = (text: string, tone?: "poor") => {
    said.set(text);
    result.say(text, tone);
  };
  /** What was accepted here, the last press at the end. */
  const done = signal<{ batch: string; what: string }[]>([]);
  const undoing = signal(false);
  const remember = (batch: string, what: string) =>
    done.update((all) => [...all.filter((d) => d.batch !== batch), { batch, what }]);
  const nodes = new Map<string, ViewRef>();
  let cursor = "";
  /** A row that gets the focus as soon as it exists. */
  let wanted = "";
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });

  const waiting = computed(() => rows().filter((r) => !gone().has(r.id)));
  const left = () => total() == null ? waiting().length : Math.max(0, total()! - gone().size);
  const known = computed(() => total() != null);
  const sifted = () => kind() !== "all" || group() !== "all";
  /** How many of a group or kind still wait. A choice counts at once. */
  const waits = (
    sizes: Record<string, number> | undefined,
    of: (item: ReviewRow) => string | null | undefined,
    id: string,
  ) =>
    Math.max(
      0,
      (sizes?.[id] ?? 0) - rows().filter((r) => gone().has(r.id) && of(r) === id).length,
    );
  const ofGroup = (id: string) => waits(counts()?.groups, (r) => r.group, id);
  const ofKind = (id: string) => waits(counts()?.kinds, (r) => r.kind, id);
  /** The names with items, and how many wait in each. */
  const tabs = (
    names: { id: string; label: string }[],
    sizes: Record<string, number> | undefined,
    of: (item: ReviewRow) => string | null | undefined,
    open: string,
  ) => {
    const size = (id: string) => waits(sizes, of, id);
    const all = names.reduce((sum, n) => sum + size(n.id), 0);
    return [
      { id: "all", label: t("All {all}", { all: count(all) }) },
      ...names.filter((n) => size(n.id) || n.id === open)
        .map((n) => ({ id: n.id, label: n.label + " " + count(size(n.id)) })),
    ];
  };
  const kindTabs = computed(() =>
    tabs(kinds(), counts()?.kinds, (r) => r.kind, kind()).slice(ordered ? 1 : 0)
  );
  /** The kind that comes after this one, when something of it waits. */
  const nextStep = computed(() =>
    ordered ? steps.slice(steps.indexOf(kind()) + 1).find((id) => ofKind(id) > 0) : undefined
  );
  const what = (n: number) =>
    kind() === "album"
      ? plural(n, "{n} album", "{n} albums")
      : kind() === "track"
      ? plural(n, "{n} song", "{n} songs")
      : kind() === "artist"
      ? plural(n, "{n} artist", "{n} artists")
      : plural(n, "{n} item", "{n} items");
  /** Items that nobody has to choose for, folded below the list. */
  const asides = computed(() =>
    [
      {
        id: "settles",
        title: t("Settles itself"),
        about: t("These follow when their album, songs or credits have a match."),
        // The list holds the guests too.
        sizes: [counts()?.settles, counts()?.guests],
      },
      {
        id: "not_found",
        title: t("Not found anywhere"),
        about: t("Heya could not find these online. They play as they are."),
        sizes: [counts()?.not_found],
      },
    ].map(({ sizes, ...a }) => ({
      ...a,
      size: sizes.flatMap((s) => Object.entries(s ?? {}))
        .reduce((sum, [of, n]) => kind() === "all" || kind() === of ? sum + n : sum, 0),
    })).filter((a) => a.size)
  );
  /** What is left for a person, in one line. */
  const summary = () => {
    const sure = ofGroup("clear");
    const all = groups().reduce((sum, g) => sum + ofGroup(g.id), 0);
    if (!all) return "";
    return facts([
      all > sure &&
      plural(all - sure, "{all} needs your choice", "{all} need your choice", {
        all: what(all - sure),
      }),
      sure && plural(sure, "{n} has a likely match", "{n} have a likely match"),
    ]);
  };
  const groupTabs = computed(() => tabs(groups(), counts()?.groups, (r) => r.group, group()));
  const marked = computed(() => waiting().filter((r) => picked().has(r.id)));
  const chosen = computed(() => marked().filter((r) => suggestion(r)));

  function merge(page: ReviewRow[]) {
    const fresh = new Map(page.map((r) => [r.id, r]));
    rows.update((all) => {
      const known = new Set(all.map((r) => r.id));
      return [...all.map((r) => fresh.get(r.id) ?? r), ...page.filter((r) => !known.has(r.id))];
    });
  }
  const sieve = () => ({
    kind: untracked(kind) === "all" ? undefined : untracked(kind),
    group: untracked(group) === "all" ? undefined : untracked(group),
  });
  const read = (offset: number) =>
    matching.undecided(p.library, { offset, limit: size, ...sieve() });
  /** Asks for the counts of rows that came without them. */
  async function tally(asked: number) {
    const sizes = await matching.undecidedCounts(p.library, sieve()).catch((e) => {
      if (alive && asked === turn) result.say(describe(e), "poor");
    });
    if (!alive || asked !== turn || !sizes) return;
    batch(() => {
      counts.set(sizes);
      total.set(sizes.total);
    });
  }
  // The rows arrive before the server has read every record. It says when it has read more; an
  // older server is asked a few more times.
  function again(offset: number, page: ReviewRow[], asks: number) {
    sooner = undefined;
    const told = untracked(matching.tellsSuggestions);
    if (!alive || asks >= (told ? 1 : 6)) return;
    if (!page.some((r) => r.candidates_pending || r.candidates.some((c) => c.details_pending))) {
      return;
    }
    const readIn = (ms: number, asks: number) => {
      timer = setTimeout(async () => {
        const asked = turn;
        const next = await read(offset).catch(() => undefined);
        if (!alive || !next || asked !== turn) return;
        merge(next.rows);
        again(offset, next.rows, asks);
      }, ms);
    };
    readIn(told ? matching.suggestionsWithin : asks ? 2500 : 1000, asks + 1);
    // Several items that end together are one read.
    sooner = () => {
      sooner = undefined;
      clearTimeout(timer);
      readIn(1000, 0);
    };
  }
  let sooner: (() => void) | undefined;
  cleanup(matching.onSuggestions(p.library, () => sooner?.()));
  // An answer for an earlier choice of kind or group is too late.
  let turn = 0;
  let moved = false;
  /** The choice of kind and group that `total` belongs to. */
  let counted = "";
  async function load() {
    const asked = ++turn;
    let page = await read(0);
    if (!alive || asked !== turn) return page;
    // Start at the first step that has something to do.
    const step = ordered && !page.rows.length && untracked(group) === "all" && !moved &&
      steps.find((id) => page.counts?.kinds[id]);
    moved = true;
    if (step) {
      kind.set(step);
      page = await read(0);
      if (!alive || asked !== turn) return page;
    }
    const choice = JSON.stringify(sieve());
    const before = counted === choice && untracked(known) ? untracked(left) : undefined;
    counted = choice;
    batch(() => {
      rows.set(page.rows);
      full.set(page.rows.length >= size);
      if (page.counts_pending) total.set(before);
      else {
        total.set(page.counts?.total ?? page.rows.length);
        counts.set(page.counts ?? undefined);
      }
      gone.set(new Set());
    });
    if (page.counts_pending) void tally(asked);
    clearTimeout(timer);
    again(0, page.rows, 0);
    if (p.start && !cursor && page.rows.length) {
      cursor = wanted = page.rows[0].id;
      if (nodes.has(wanted)) to(wanted);
    }
    return page;
  }
  const state = live(load);
  // A branch on the rows themselves would close the lists below with every refresh.
  // After `state`, since a browser computes this at once.
  const visible = computed(() => !p.all || waiting().length > 0 || !!state.error());
  async function sift(change: () => void) {
    batch(() => {
      change();
      opened.set("");
      picked.set(new Set());
    });
    try {
      await load();
    } catch (e) {
      result.say(describe(e), "poor");
    }
  }
  const more = () => !p.all && (known() ? left() > waiting().length : full());
  async function next() {
    if (untracked(paging) || !untracked(more)) return;
    paging.set(true);
    try {
      // The server drops an item from this list once it has a choice.
      const offset = untracked(waiting).length;
      const asked = turn;
      const page = await read(offset);
      if (!alive || asked !== turn) return;
      batch(() => {
        merge(page.rows);
        full.set(page.rows.length >= size);
        if (page.counts) total.set(page.counts.total + untracked(gone).size);
      });
      clearTimeout(timer);
      again(offset, page.rows, 0);
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      paging.set(false);
    }
  }

  const without = (set: ReadonlySet<string>, ids: string[]) =>
    new Set([...set].filter((id) => !ids.includes(id)));
  /** Removes rows at once and keeps the keyboard on the row that takes their place. */
  function leave(ids: string[]) {
    const list = untracked(waiting);
    const at = list.findIndex((r) => ids.includes(r.id));
    const follow = list.slice(at + 1).find((r) => !ids.includes(r.id)) ??
      list.slice(0, at).reverse().find((r) => !ids.includes(r.id));
    const wasOpen = ids.includes(untracked(opened));
    const held = ids.includes(cursor);
    batch(() => {
      gone.set(new Set([...untracked(gone), ...ids]));
      picked.set(without(untracked(picked), ids));
      if (wasOpen) opened.set(follow?.id ?? "");
    });
    if (held && follow) to(follow.id);
    if (untracked(waiting).length < size / 2) void next();
  }
  function to(id: string) {
    cursor = id;
    if (untracked(running)) return;
    setTimeout(() => nodes.get(id)?.focus(), 0);
  }
  async function choose(item: ReviewRow, candidate: matching.Candidate) {
    if (!item.enabled || untracked(gone).has(item.id)) return;
    leave([item.id]);
    const press = matching.newBatch();
    try {
      await admin.selectLookup(item.id, candidate.choice, press);
      remember(press, item.title);
      say(
        t("{title} is now {title2}. Heya reads its details next.", {
          title: item.title,
          title2: candidate.title,
        }),
      );
      p.changed?.();
    } catch (e) {
      gone.set(without(untracked(gone), [item.id]));
      say(
        t("{title} did not change. {describe}", { title: item.title, describe: describe(e) }),
        "poor",
      );
    }
  }
  /** It keeps the name and picture of its files, and does not ask again. */
  async function leaveOut(item: ReviewRow) {
    if (untracked(gone).has(item.id)) return;
    leave([item.id]);
    try {
      await decide(p.library, item, "reject");
      say(t("Left {title} without a match.", { title: item.title }));
      p.changed?.();
    } catch (e) {
      gone.set(without(untracked(gone), [item.id]));
      say(
        t("{title} did not change. {describe}", { title: item.title, describe: describe(e) }),
        "poor",
      );
    }
  }
  /** Reads the part of the list around an item again. */
  async function reread(item: ReviewRow) {
    const at = untracked(waiting).findIndex((r) => r.id === item.id);
    const asked = turn;
    const page = at < 0 ? undefined : await read(at).catch(() => undefined);
    if (alive && page && asked === turn) merge(page.rows);
  }

  function acceptPicked() {
    const list = untracked(chosen).map((item) => ({ item, candidate: suggestion(item)! }));
    if (!list.length) return;
    const unsure = list.filter((x) => x.item.candidates.length > 1 && !x.candidate.sure).length;
    confirm.ask({
      title: plural(list.length, "Accept {n} suggestion?", "Accept {n} suggestions?"),
      text: (list.length > 1
        ? t(
          "Some likely matches are wrong. Look at the year first, and in music also at the number of songs. You can undo this while the page is open.",
        ) + "\n\n"
        : "") +
        listed(
          list.map((x) => x.item.title + " → " + facts([x.candidate.title, about(x.candidate)])),
        ) +
        (unsure
          ? "\n\n" +
            plural(
              unsure,
              "{n} item has other suggestions too. Heya uses the one in the row.",
              "{n} items have other suggestions too. Heya uses the one in the row.",
            )
          : ""),
      action: t("Accept"),
      run: async () => {
        const failed: string[] = [];
        const press = matching.newBatch();
        const choices = list.map((x) => ({ id: x.item.id, choice: x.candidate.choice }));
        sending.set(true);
        leave(choices.map((c) => c.id));
        for (let i = 0; i < choices.length; i += 200) {
          const part = choices.slice(i, i + 200);
          try {
            const { results } = await matching.choose(p.library, part, press);
            const taken = new Set(results.filter((r) => r.result === "selected").map((r) => r.id));
            failed.push(...part.map((c) => c.id).filter((id) => !taken.has(id)));
          } catch {
            failed.push(...part.map((c) => c.id));
          }
        }
        batch(() => {
          sending.set(false);
          gone.set(without(untracked(gone), failed));
          picked.set(new Set([...untracked(picked), ...failed]));
        });
        const accepted = list.length - failed.length;
        if (accepted) remember(press, plural(accepted, "{n} match", "{n} matches"));
        result.say(
          failed.length
            ? plural(
              accepted,
              "Accepted {n} match. {failed} did not change. Try again.",
              "Accepted {n} matches. {failed} did not change. Try again.",
              { failed: plural(failed.length, "{n} item", "{n} items") },
            )
            : plural(accepted, "Accepted {n} match.", "Accepted {n} matches."),
          failed.length ? "poor" : "good",
        );
        p.changed?.();
      },
    });
  }

  /** Reads every likely match, so that a person can look at them before they count. */
  async function certain() {
    if (untracked(checking)) return;
    const only = untracked(kind) === "all" ? undefined : untracked(kind);
    checking.set(t("Checking…"));
    try {
      const found: matching.Accepted[] = [];
      let after: string | undefined;
      let seen = 0;
      do {
        const plan = await matching.approveCertain(p.library, { dry_run: true, after, kind: only });
        if (!alive) return;
        found.push(...plan.accepted);
        seen += plan.accepted.length + plan.skipped.length;
        after = plan.next ?? undefined;
        checking.set(t("Checked {seen}…", { seen: count(seen) }));
      } while (after);
      if (!found.length) {
        return result.say(
          t("No title has just one suggestion that fits. Each needs a look."),
          "quiet",
        );
      }
      // Whatever differs deserves the first look.
      clear.set([...found.filter((a) => !same(a)), ...found.filter(same)]);
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      checking.set("");
    }
  }

  async function acceptClear(chosen: string[]) {
    let accepted = 0;
    const press = matching.newBatch();
    try {
      for (let i = 0; i < chosen.length; i += 200) {
        const ids = chosen.slice(i, i + 200);
        accepted +=
          (await matching.approveCertain(p.library, { ids, batch: press })).accepted.length;
      }
    } finally {
      // A press that broke off half way can be taken back too.
      if (accepted) remember(press, plural(accepted, "{n} match", "{n} matches"));
    }
    clear.set(null);
    result.say(plural(accepted, "Accepted {n} match.", "Accepted {n} matches."));
    await state.refresh();
    p.changed?.();
  }

  async function undo() {
    const last = untracked(done).at(-1);
    if (!last || untracked(undoing)) return;
    undoing.set(true);
    try {
      const { restored, kept } = await matching.undo(p.library, last.batch);
      done.update((all) => all.filter((d) => d.batch !== last.batch));
      const known = new Set(untracked(rows).map((r) => r.id));
      if (restored.length && restored.every((id) => known.has(id) && untracked(gone).has(id))) {
        gone.set(without(untracked(gone), restored));
        to(restored[0]);
      } else await state.refresh();
      say(
        facts([
          restored.length &&
          plural(restored.length, "{n} item waits again.", "{n} items wait again."),
          kept.length &&
          plural(
            kept.length,
            "{n} item changed since then and stayed as they are.",
            "{n} items changed since then and stayed as they are.",
          ),
        ]) || t("Nothing was left to take back."),
      );
      p.changed?.();
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      undoing.set(false);
    }
  }

  const toggle = (id: string) => opened.set(untracked(opened) === id ? "" : id);
  const pick = (id: string) =>
    picked.update((all) => all.has(id) ? without(all, [id]) : new Set([...all, id]));
  const pickable = () => waiting().filter((r) => r.enabled && (removable() || suggestion(r)));
  const allPicked = () => pickable().length > 0 && marked().length === pickable().length;
  const move = (by: number) => () => {
    const list = untracked(waiting);
    const at = list.findIndex((r) => r.id === cursor);
    const target = list[Math.min(list.length - 1, Math.max(0, at + by))];
    if (!target || target.id === cursor) return;
    if (untracked(opened)) opened.set(target.id);
    to(target.id);
    if (at + by > list.length - 10) void next();
  };
  const here = (run: (item: ReviewRow) => void) => () => {
    const item = untracked(waiting).find((r) => r.id === cursor);
    if (item) run(item);
  };
  const keys: Record<string, () => void> = {
    down: move(1),
    up: move(-1),
    j: move(1),
    k: move(-1),
    x: here((r) => (untracked(removable) || suggestion(r)) && r.enabled && pick(r.id)),
    a: here((r) => {
      const best = suggestion(r);
      if (best) void choose(r, best);
    }),
    s: here((r) => p.open(r)),
    u: () => void undo(),
  };
  // A number chooses only what is on the screen.
  for (let n = 1; n <= 9; n++) {
    keys[String(n)] = here((r) => {
      const candidate = r.candidates[n - 1];
      if (candidate && untracked(opened) === r.id) void choose(r, candidate);
    });
  }
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  return (
    <>
      {ordered
        ? (
          <AcceptedAlbums
            library={p.library}
            changed={() => {
              void state.refresh();
              p.changed?.();
            }}
          />
        )
        : null}
      {visible()
        ? (
          <Part
            id={"queue-" + p.library}
            title={p.all ? p.name : t("Waiting for your choice")}
            note={known() && left() ? count(left()) : undefined}
            extra={p.all
              ? !left() ? undefined : (
                <Button
                  small
                  id={"queue-all-" + p.library}
                  label={known()
                    ? t("Review all {left}", { left: count(left()) })
                    : t("Review all")}
                  about={p.name}
                  press={p.all}
                />
              )
              : !guesses() && ofGroup("clear")
              ? (
                <Button
                  small
                  id={"accept-certain-" + p.library}
                  icon="check"
                  label={checking() ||
                    plural(
                      ofGroup("clear"),
                      "Fix the {n} likely ones for me",
                      "Fix the {n} likely ones for me",
                    )}
                  disabled={!!checking()}
                  press={() => void certain()}
                />
              )
              : undefined}
          >
            <Pending
              live={state}
              id={"queue-" + p.library}
              what={t("the choices in {name}", { name: p.name })}
            />
            {!p.all
              ? (
                <BestGuess
                  library={p.library}
                  offered={(can) => guesses.set(can)}
                  changed={() => {
                    void state.refresh();
                    p.changed?.();
                  }}
                />
              )
              : null}
            {result.view("queue-result-" + p.library)}
            {done().length
              ? (
                <View style={row}>
                  <Button
                    small
                    id={"queue-undo-" + p.library}
                    icon="restart"
                    label={undoing()
                      ? t("Taking back…")
                      : t("Undo {what}", { what: done().at(-1)!.what })}
                    disabled={undoing()}
                    press={() => void undo()}
                  />
                </View>
              )
              : null}
            {!p.all && (waiting().length || sifted())
              ? (
                <View style={{ gap: 10 }}>
                  {group() === "all" && summary()
                    ? (
                      <Text testID={"queue-summary-" + p.library} style={type.body}>
                        {summary()}
                      </Text>
                    )
                    : null}
                  {kindTabs().length > (ordered ? 1 : 2)
                    ? (
                      <Choices
                        id={"queue-kind-" + p.library}
                        items={kindTabs()}
                        value={kind()}
                        choose={(id) => void sift(() => kind.set(id))}
                      />
                    )
                    : null}
                  <Choices
                    id={"queue-group-" + p.library}
                    items={groupTabs()}
                    value={group()}
                    choose={(id) => void sift(() => group.set(id))}
                  />
                  <View style={[row, { gap: 10, flexWrap: "wrap", minHeight: 40 }]}>
                    <Button
                      small
                      primary={!chosen().length}
                      id={"queue-run-" + p.library}
                      icon="play"
                      label={t("Go through them one by one")}
                      disabled={!waiting().length}
                      press={() => {
                        said.set("");
                        running.set(true);
                      }}
                    />
                    <Button
                      small
                      quiet
                      id={"queue-pick-all-" + p.library}
                      label={allPicked()
                        ? t("Deselect all")
                        : plural(pickable().length, "Select the {n} shown", "Select the {n} shown")}
                      disabled={!pickable().length}
                      press={() =>
                        picked.set(
                          allPicked() ? new Set() : new Set(pickable().map((r) => r.id)),
                        )}
                    />
                    {chosen().length
                      ? (
                        <Button
                          small
                          primary
                          id={"queue-accept-" + p.library}
                          icon="check"
                          label={plural(
                            chosen().length,
                            "Accept {n} suggestion",
                            "Accept {n} suggestions",
                          )}
                          disabled={sending()}
                          press={acceptPicked}
                        />
                      )
                      : null}
                    {removable() && marked().length
                      ? (
                        <Button
                          small
                          id={"queue-trash-" + p.library}
                          label={plural(marked().length, "Remove {n} item…", "Remove {n} items…")}
                          disabled={sending() || marked().length > mostItems}
                          press={() => {
                            const ids = untracked(marked).map((r) => r.id);
                            removing.set({ ids, done: () => leave(ids) });
                          }}
                        />
                      )
                      : null}
                    <Text style={[type.meta, { fontSize: 12, flexShrink: 1 }]}>
                      {narrow() ? "" : t(
                        "In the list: ↑ ↓ move, Enter opens, A accepts, 1–9 choose, X selects, S searches, U undoes.",
                      )}
                    </Text>
                  </View>
                </View>
              )
              : null}
            <View
              onFocusIn={() => {
                release();
                unbind = keymap.bind(keys, { forFocus: true });
              }}
              onFocusOut={release}
            >
              <List
                each={waiting()}
                viewport="parent"
                keyExtractor={(r) => r.id}
                estimatedItemSize={68}
              >
                {(r) => (
                  <Waiting
                    item={r()}
                    open={opened() === r().id}
                    picked={picked().has(r().id)}
                    removable={removable()}
                    toggle={() => toggle(r().id)}
                    pick={() => pick(r().id)}
                    choose={(c) => void choose(r(), c)}
                    other={() => p.open(r())}
                    node={(node) => {
                      const { id } = untracked(r);
                      nodes.set(id, node);
                      if (wanted !== id) return;
                      wanted = "";
                      to(id);
                    }}
                    focus={() => cursor = r().id}
                  />
                )}
              </List>
            </View>
            {state.data() && !waiting().length && !more()
              ? (
                <Notice
                  tone="good"
                  text={group() !== "all"
                    ? t("Nothing waits in this group.")
                    : nextStep()
                    ? t("Nothing more waits here.")
                    : t("Nothing waits for a choice in this library.")}
                  action={group() === "all" && nextStep()
                    ? (
                      <Button
                        small
                        id={"queue-next-" + p.library}
                        label={t("Go on with {label}", {
                          label: inside(kinds().find((k) => k.id === nextStep())!.label),
                        })}
                        press={() => {
                          const step = untracked(nextStep);
                          if (step) void sift(() => kind.set(step));
                        }}
                      />
                    )
                    : undefined}
                />
              )
              : null}
            {more()
              ? (
                <More
                  id={"queue-more-" + p.library}
                  more
                  busy={paging()}
                  label={known()
                    ? t("Show more of {left}", { left: count(left()) })
                    : t("Show more")}
                  press={() => void next()}
                />
              )
              : null}
            <Each of={p.all ? [] : asides()} key={(a) => a.id + kind()}>
              {(a) => (
                <Fold
                  id={"queue-" + a().id + "-" + p.library}
                  title={a().title + "  " + count(a().size)}
                  about={a().about}
                >
                  <Aside
                    library={p.library}
                    group={untracked(a).id}
                    kind={untracked(kind) === "all" ? undefined : untracked(kind)}
                    size={a().size}
                    open={p.open}
                    remove={untracked(a).id === "not_found" && removable()
                      ? (ids, done) => removing.set({ ids, done })
                      : undefined}
                  />
                </Fold>
              )}
            </Each>
          </Part>
        )
        : null}
      {running()
        ? (
          <MatchRun
            library={p.library}
            name={p.name}
            items={waiting()}
            left={left()}
            said={said()}
            undoes={done().at(-1)?.what}
            then={group() === "all" && nextStep()
              ? {
                label: t("Go on with {label}", {
                  label: inside(kinds().find((k) => k.id === nextStep())!.label),
                }),
                go: () => {
                  const step = untracked(nextStep);
                  if (step) void sift(() => kind.set(step));
                },
              }
              : undefined}
            choose={(item, candidate) => void choose(item, candidate)}
            leave={(item) => void leaveOut(item)}
            search={(item) => p.open(item)}
            undo={() => void undo()}
            more={() => void next()}
            again={(item) => void reread(item)}
            close={() => {
              running.set(false);
              if (cursor) to(cursor);
            }}
          />
        )
        : null}
      {confirm.view()}
      {removing()
        ? (
          <MoveToTrash
            items={removing()!.ids}
            close={() => removing.set(null)}
            done={(outcome) => {
              const { done } = untracked(removing)!;
              removing.set(null);
              result.say(outcomeOf(outcome), outcome.failed.length ? "poor" : "good");
              // A file that stayed keeps its item here.
              if (outcome.failed.length) picked.set(new Set());
              else done();
              void state.refresh();
              p.changed?.();
            }}
          />
        )
        : null}
      {clear()
        ? <ClearOnes rows={clear()!} close={() => clear.set(null)} accept={acceptClear} />
        : null}
    </>
  );
}

function listed(lines: string[]) {
  const first = lines.slice(0, 12);
  return first.join("\n") +
    (lines.length > first.length
      ? ("\n" + plural(lines.length - first.length, "and {n} more", "and {n} more"))
      : "");
}

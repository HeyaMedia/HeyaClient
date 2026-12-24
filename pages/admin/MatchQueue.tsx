// The items of a library with several possible records, made for thousands of
// them: short rows, pages that load while you work, groups by reason, several
// at once and a key for every step.
import { batch, cleanup, computed, keymap, List, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";
import { describe } from "../../api/client";
import type { ReviewRow } from "../../api/libraryReview";
import { live } from "../../api/live";
import * as admin from "../../api/admin";
import * as matching from "../../api/matching";
import { ArtView, Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { center, ink, radius, row, type } from "../../theme";
import { count, named, plural } from "./format";
import { Choices, confirmation, More, narrow, Notice, outcome, Part, Pending } from "./parts";

/** The most rows that the server sends at once. */
const pageSize = 50;
const square = (kind: string) =>
  ["album", "release", "release_group", "artist", "recording", "track"].includes(kind);
const facts = (list: (string | number | null | undefined | false)[]) =>
  list.filter(Boolean).join("  ·  ");
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const groups = [
  { id: "clear", label: "Clear match" },
  { id: "single", label: "One suggestion" },
  { id: "names", label: "Same name" },
  { id: "several", label: "Several suggestions" },
  { id: "none", label: "No suggestion" },
] as const;
type Group = typeof groups[number]["id"];

/** Why an item waits, read from its candidates. */
export function groupOf(item: ReviewRow): Group {
  const list = item.candidates;
  if (!list.length) return "none";
  if (list.some((c) => c.sure)) return "clear";
  if (list.length === 1) return "single";
  const title = plain(item.title);
  return list.filter((c) => plain(c.title) === title).length > 1 ? "names" : "several";
}
/** The candidate to show first: the sure one, else the one with the same title, else the first. */
export function suggestion(item: ReviewRow): matching.Candidate | undefined {
  const title = plain(item.title);
  return item.candidates.find((c) => c.sure) ??
    item.candidates.find((c) => plain(c.title) === title) ?? item.candidates[0];
}
const about = (c: matching.Candidate) =>
  facts([c.artist, c.year, c.runtime_minutes && c.runtime_minutes + " min", c.note]);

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
      id={p.id}
      label={"Choose " + p.item.title + (p.item.year ? ", " + p.item.year : "")}
      disabled={p.disabled}
      press={p.choose}
      style={[row, {
        width: narrow() ? "100%" : 330,
        gap: 14,
        padding: 10,
        alignItems: "flex-start",
        borderRadius: radius.button,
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
          {about(p.item) || (p.item.details_pending ? "Reading…" : named(p.item.kind))}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 3 }]}>{p.item.why.join(" ")}</Text>
        <Text style={[type.meta, { fontWeight: 700, color: ink.accent, paddingTop: 2 }]}>
          {"Use this" + (p.digit <= 9 ? "  " + p.digit : "")}
        </Text>
      </View>
    </Tap>
  );
}

function Waiting(p: {
  item: ReviewRow;
  open: boolean;
  picked: boolean;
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
        borderRadius: radius.button,
        borderWidth: 1,
        borderColor: p.open ? ink.rule : "transparent",
        backgroundColor: p.picked ? ink.selected : p.open ? ink.surface : "transparent",
        marginBottom: 2,
      }}
    >
      <View style={[row, { gap: 10, padding: 6, flexWrap: narrow() ? "wrap" : "nowrap" }]}>
        <Tap
          id={"pick-" + p.item.id}
          label={(p.picked ? "Deselect " : "Select ") + p.item.title}
          selected={p.picked}
          disabled={!best() || !p.item.enabled}
          press={p.pick}
          style={[center, { width: 36, height: 44, borderRadius: radius.button }]}
        >
          <View
            style={[center, {
              width: 18,
              height: 18,
              borderRadius: 4,
              borderWidth: 1,
              borderColor: p.picked ? ink.accent : ink.muted,
            }]}
          >
            {p.picked ? <Icon name="check" size={14} color={ink.accent} /> : null}
          </View>
        </Tap>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Tap
            id={"open-" + p.item.id}
            node={p.node}
            label={(p.open ? "Hide" : "Show") + " the suggestions for " + p.item.title}
            press={p.toggle}
            style={[row, { gap: 14, minHeight: 52, padding: 4, borderRadius: radius.button }]}
          >
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={[type.label, { numberOfLines: 1 }]}>{p.item.title}</Text>
              <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                {facts([
                  named(p.item.kind),
                  p.item.context,
                  p.item.year,
                  plural(p.item.files, "file"),
                ])}
              </Text>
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
                    (p.item.candidates_pending ? "Reading the suggestions…" : "No suggestion")}
                </Text>
                <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>
                  {best()
                    ? facts([
                      about(best()!) || (best()!.details_pending && "Reading…"),
                      p.item.candidates.length > 1 && "1 of " + p.item.candidates.length,
                    ]) || best()!.why.join(" ")
                    : p.item.reason_text}
                </Text>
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
              label="Accept"
              disabled={!p.item.enabled}
              press={() => p.choose(best()!)}
            />
          )
          : (
            <Button
              small
              quiet
              id={"undecided-other-" + p.item.id}
              label="Search"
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
                    label={"Show all " + p.item.candidates.length}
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
                    label="Something else"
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

/** Items of one library with several possible records. Quiet when there are none. */
export function MatchQueue(p: {
  library: string;
  name: string;
  open: (item: ReviewRow) => void;
  changed?: () => void;
  /** Opens the queue of this library alone. With it, only the first rows show here. */
  all?: () => void;
}) {
  const size = p.all ? 3 : pageSize;
  const rows = signal<ReviewRow[]>([]);
  const total = signal(0);
  const gone = signal<ReadonlySet<string>>(new Set());
  const picked = signal<ReadonlySet<string>>(new Set());
  const group = signal<Group | "all">("all");
  const opened = signal("");
  const paging = signal(false);
  const sending = signal(false);
  const checking = signal("");
  const result = outcome();
  const confirm = confirmation();
  const nodes = new Map<string, ViewRef>();
  let cursor = "";
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    alive = false;
    clearTimeout(timer);
  });

  const waiting = computed(() => rows().filter((r) => !gone().has(r.id)));
  const left = () => Math.max(0, total() - gone().size);
  const shown = computed(() =>
    group() === "all" ? waiting() : waiting().filter((r) => groupOf(r) === group())
  );
  const sizes = computed(() => {
    const found = new Map<string, number>();
    for (const r of waiting()) found.set(groupOf(r), (found.get(groupOf(r)) ?? 0) + 1);
    return found;
  });
  const chosen = computed(() => shown().filter((r) => picked().has(r.id) && suggestion(r)));

  function merge(page: ReviewRow[]) {
    const fresh = new Map(page.map((r) => [r.id, r]));
    rows.update((all) => {
      const known = new Set(all.map((r) => r.id));
      return [...all.map((r) => fresh.get(r.id) ?? r), ...page.filter((r) => !known.has(r.id))];
    });
  }
  // The rows arrive before the server has read every record, so ask a few more times.
  function again(offset: number, page: ReviewRow[], asks: number) {
    if (!alive || asks >= 6) return;
    if (!page.some((r) => r.candidates_pending || r.candidates.some((c) => c.details_pending))) {
      return;
    }
    timer = setTimeout(async () => {
      const next = await matching.undecided(p.library, offset, size).catch(() => undefined);
      if (!alive || !next) return;
      merge(next.rows);
      again(offset, next.rows, asks + 1);
    }, 2500);
  }
  const state = live(async () => {
    const page = await matching.undecided(p.library, 0, size);
    batch(() => {
      rows.set(page.rows);
      total.set(page.counts?.total ?? page.rows.length);
      gone.set(new Set());
    });
    clearTimeout(timer);
    again(0, page.rows, 0);
    return page;
  });
  const more = () => !p.all && left() > waiting().length;
  async function next() {
    if (untracked(paging) || !untracked(more)) return;
    paging.set(true);
    try {
      // The server drops an item from this list once it has a choice.
      const offset = untracked(waiting).length;
      const page = await matching.undecided(p.library, offset, size);
      if (!alive) return;
      batch(() => {
        merge(page.rows);
        total.set((page.counts?.total ?? 0) + untracked(gone).size);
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
    const list = untracked(shown);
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
    setTimeout(() => nodes.get(id)?.focus(), 0);
  }
  async function choose(item: ReviewRow, candidate: matching.Candidate) {
    if (!item.enabled || untracked(gone).has(item.id)) return;
    leave([item.id]);
    try {
      await admin.selectLookup(item.id, candidate.choice);
      result.say(item.title + " is now " + candidate.title + ". Heya reads its details next.");
      p.changed?.();
    } catch (e) {
      gone.set(without(untracked(gone), [item.id]));
      result.say(item.title + " did not change. " + describe(e), "poor");
    }
  }

  function acceptPicked() {
    const list = untracked(chosen).map((item) => ({ item, candidate: suggestion(item)! }));
    if (!list.length) return;
    const unsure = list.filter((x) => ["names", "several"].includes(groupOf(x.item))).length;
    confirm.ask({
      title: "Accept " + plural(list.length, "suggestion") + "?",
      text: listed(list.map((x) =>
        x.item.title + " → " + facts([x.candidate.title, about(x.candidate)])
      )) +
        (unsure
          ? "\n\n" + plural(unsure, "item has", "items have") +
            " other suggestions too. Heya uses the one in the row."
          : ""),
      action: "Accept",
      run: async () => {
        const failed: string[] = [];
        const queue = [...list];
        sending.set(true);
        leave(list.map((x) =>
          x.item.id
        ));
        await Promise.all([1, 2, 3, 4].map(async () => {
          for (let x = queue.shift(); x; x = queue.shift()) {
            try {
              await admin.selectLookup(x.item.id, x.candidate.choice);
            } catch {
              failed.push(x.item.id);
            }
          }
        }));
        batch(() => {
          sending.set(false);
          gone.set(without(untracked(gone), failed));
          picked.set(new Set([...untracked(picked), ...failed]));
        });
        const done = list.length - failed.length;
        result.say(
          "Accepted " + plural(done, "match", "matches") + "." +
            (failed.length
              ? " " + plural(failed.length, "item") + " did not change. Try again."
              : ""),
          failed.length ? "poor" : "good",
        );
        p.changed?.();
      },
    });
  }

  async function certain() {
    if (untracked(checking)) return;
    checking.set("Checking…");
    try {
      const found: matching.Accepted[] = [];
      let after: string | undefined;
      let seen = 0;
      do {
        const plan = await matching.approveCertain(p.library, { dry_run: true, after });
        if (!alive) return;
        found.push(...plan.accepted);
        seen += plan.accepted.length + plan.skipped.length;
        after = plan.next ?? undefined;
        checking.set("Checked " + count(seen) + "…");
      } while (after);
      if (!found.length) {
        return result.say("No item has just one candidate that fits. Each needs a look.", "quiet");
      }
      confirm.ask({
        title: "Accept " + plural(found.length, "match", "matches") + "?",
        text: listed(
          found.map((a) =>
            a.title + " → " + facts([a.candidate, a.candidate_artist, a.candidate_year])
          ),
        ) + "\n\nThe other items stay in this list.",
        action: "Accept",
        run: async () => {
          let accepted = 0;
          for (let i = 0; i < found.length; i += 200) {
            const ids = found.slice(i, i + 200).map((a) => a.id);
            accepted += (await matching.approveCertain(p.library, { ids })).accepted.length;
          }
          result.say("Accepted " + plural(accepted, "match", "matches") + ".");
          await state.refresh();
          p.changed?.();
        },
      });
    } catch (e) {
      result.say(describe(e), "poor");
    } finally {
      checking.set("");
    }
  }

  const toggle = (id: string) => opened.set(untracked(opened) === id ? "" : id);
  const pick = (id: string) =>
    picked.update((all) => all.has(id) ? without(all, [id]) : new Set([...all, id]));
  const pickable = () => shown().filter((r) => r.enabled && suggestion(r));
  const allPicked = () => pickable().length > 0 && chosen().length === pickable().length;
  const move = (by: number) => () => {
    const list = untracked(shown);
    const at = list.findIndex((r) => r.id === cursor);
    const target = list[Math.min(list.length - 1, Math.max(0, at + by))];
    if (!target || target.id === cursor) return;
    if (untracked(opened)) opened.set(target.id);
    to(target.id);
    if (at + by > list.length - 10) void next();
  };
  const here = (run: (item: ReviewRow) => void) => () => {
    const item = untracked(shown).find((r) => r.id === cursor);
    if (item) run(item);
  };
  const keys: Record<string, () => void> = {
    down: move(1),
    up: move(-1),
    j: move(1),
    k: move(-1),
    x: here((r) => suggestion(r) && r.enabled && pick(r.id)),
    a: here((r) => {
      const best = suggestion(r);
      if (best) void choose(r, best);
    }),
    s: here((r) => p.open(r)),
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
      {waiting().length || !p.all || state.error()
        ? (
          <Part
            id={"queue-" + p.library}
            title={p.all ? p.name : "Waiting for your choice"}
            note={left() ? count(left()) : undefined}
            extra={p.all
              ? (
                <Button
                  small
                  id={"queue-all-" + p.library}
                  label={"Review all " + count(left())}
                  press={p.all}
                />
              )
              : waiting().length
              ? (
                <Button
                  small
                  id={"accept-certain-" + p.library}
                  icon="check"
                  label={checking() || "Accept the clear ones"}
                  disabled={!!checking()}
                  press={() => void certain()}
                />
              )
              : undefined}
          >
            <Pending live={state} id={"queue-" + p.library} what={"the choices in " + p.name} />
            {result.view("queue-result-" + p.library)}
            {!p.all && waiting().length
              ? (
                <View style={{ gap: 10 }}>
                  <Choices
                    id={"queue-group-" + p.library}
                    items={[
                      { id: "all", label: "All " + count(waiting().length) },
                      ...groups.filter((g) => sizes().get(g.id) || g.id === group()).map((g) => ({
                        id: g.id,
                        label: g.label + " " + count(sizes().get(g.id) ?? 0),
                      })),
                    ]}
                    value={group()}
                    choose={(id) =>
                      batch(() => {
                        group.set(id as Group | "all");
                        opened.set("");
                      })}
                  />
                  <View style={[row, { gap: 10, flexWrap: "wrap", minHeight: 40 }]}>
                    <Button
                      small
                      quiet
                      id={"queue-pick-all-" + p.library}
                      label={allPicked()
                        ? "Deselect all"
                        : "Select all " + count(pickable().length)}
                      disabled={!pickable().length}
                      press={() => picked.set(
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
                          label={"Accept " + plural(chosen().length, "suggestion")}
                          disabled={sending()}
                          press={acceptPicked}
                        />
                      )
                      : null}
                    <Text style={[type.meta, { fontSize: 12, flexShrink: 1 }]}>
                      {(more()
                        ? "The groups count the first " + count(waiting().length) + " items.  "
                        : "") +
                        (narrow()
                          ? ""
                          : "Keys: ↑ ↓ move, Enter opens, A accepts, 1–9 choose, X selects, S searches.")}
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
                each={shown()}
                viewport="parent"
                keyExtractor={(r) => r.id}
                estimatedItemSize={68}
              >
                {(r) => (
                  <Waiting
                    item={r()}
                    open={opened() === r().id}
                    picked={picked().has(r().id)}
                    toggle={() => toggle(r().id)}
                    pick={() => pick(r().id)}
                    choose={(c) => void choose(r(), c)}
                    other={() => p.open(r())}
                    node={(node) => nodes.set(untracked(r).id, node)}
                    focus={() => cursor = r().id}
                  />
                )}
              </List>
            </View>
            {state.data() && !waiting().length && !more()
              ? <Notice tone="good" text="Nothing waits for a choice in this library." />
              : null}
            {more()
              ? (
                <More
                  id={"queue-more-" + p.library}
                  more
                  busy={paging()}
                  label={"Show more of " + count(left())}
                  press={() => void next()}
                />
              )
              : null}
          </Part>
        )
        : null}
      {confirm.view()}
    </>
  );
}

function listed(lines: string[]) {
  const first = lines.slice(0, 12);
  return first.join("\n") +
    (lines.length > first.length ? "\nand " + count(lines.length - first.length) + " more" : "");
}

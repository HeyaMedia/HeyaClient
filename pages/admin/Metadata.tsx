// Administration › Metadata: item lookups by state and library, a retry for
// failed or unmatched items, and a choice among candidates. A stale choice
// (HTTP 409) refreshes the candidates and keeps the dialog open.
import { effect, Scroll, signal, Text, untracked, View } from "nsh";
import { inside, plural, t, tx } from "../../i18n";
import { ink, rounding, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import * as review from "../../api/libraryReview";
import { MatchEvidence, SoundCandidate } from "./MatchEvidence";
import {
  decided as isDecided,
  hasMatch,
  inDoubt,
  keeping,
  Sides,
  standing,
  Suggestion,
  tallies,
  why,
} from "./ReviewDecision";
import { LooseFiles } from "./Matching";
import { openInEditor } from "./editor/open";
import { MatchQueue } from "./MatchQueue";
import { SeasonQueue } from "./Numbering";
import { Split } from "./charts";
import { Card, Tile } from "./parts";
import { matchAttention } from "../settings/server";
import { Group, Row } from "../settings/controls";
import { Field } from "./parts";
import { describe, failure, type Schema } from "../../api/client";
import { live, onNews, whileWork } from "../../api/live";
import { current as historyEntry, openSection, pushView, selectView } from "../../store";
import type { Hit, Lookup } from "../../api/types";
import {
  Badge,
  Choices,
  Fold,
  Freshness,
  More,
  Notice,
  outcome,
  Panel,
  Part,
  Pending,
  Pick,
  Table,
} from "./parts";
import { count, lookupState, lookupStateNames, named, problem, retryable, when } from "./format";

/** "2/5" as "Season 2 · Episode 5". */
const slotText = (slot: string) => {
  const [season, episode] = slot.split("/");
  return t("Season {season}", { season: season! }) +
    (episode ? " · " + t("Episode {episode}", { episode }) : "");
};

function Choose(
  p: {
    item: Lookup;
    close: () => void;
    chosen: (text: string) => void;
    reload: () => Promise<Lookup | undefined>;
  },
) {
  const item = signal(p.item);
  const busy = signal("");
  const error = signal("");
  async function pick(hit: Hit) {
    const choice = hit.candidate ?? hit.id;
    if (!choice || untracked(busy)) return;
    busy.set(choice);
    error.set("");
    try {
      await admin.selectLookup(untracked(item).id, choice);
      p.chosen(
        t("Chose “{title}” for {title2}. Heya fetches its details next.", {
          title: hit.title,
          title2: untracked(item).title,
        }),
      );
      p.close();
    } catch (e) {
      const f = failure(e);
      error.set(f.message);
      if (f.kind === "conflict" || f.kind === "missing") {
        let fresh: Lookup | undefined;
        try {
          fresh = await p.reload();
        } catch (e) {
          error.set(describe(e));
          return;
        }
        if (fresh && fresh.state === "needs_selection") item.set(fresh);
        else {
          p.chosen(
            t("{title} no longer needs a choice. The list was refreshed.", {
              title: untracked(item).title,
            }),
          );
          p.close();
        }
      }
    } finally {
      busy.set("");
    }
  }
  return (
    <Modal
      label={t("Choose a match for {title}", { title: p.item.title })}
      title={p.item.title}
      eyebrow={t("Choose a match")}
      closeId="close-choose"
      close={p.close}
      width={720}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 12 }}>
        <Text style={type.meta}>
          {t(
            "Choose the suggestion that is really your {kind}. Heya then takes its title, pictures and description from there. After 15 minutes, search again.",
            { kind: inside(named(p.item.kind)) },
          )}
        </Text>
        {error() ? <Notice id="choose-error" tone="poor" text={error()} /> : null}
        <Each
          of={item().candidates}
          key={(h) => h.candidate ?? h.id ?? h.musicbrainz ?? "unavailable"}
        >
          {(h, i) => (
            <View
              style={[row, {
                gap: 12,
                padding: 12,
                ...rounding.button,
                backgroundColor: ink.raised,
                flexWrap: "wrap",
              }]}
            >
              <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                <Text style={[type.title, { fontSize: 14 }]}>{h().title}</Text>
                <Text style={[type.meta, { fontSize: 12 }]}>
                  {[
                    named(h().kind),
                    h().date ?? "",
                    h().musicbrainz
                      ? t("MusicBrainz {musicbrainz}", { musicbrainz: h().musicbrainz! })
                      : (h().id ?? ""),
                  ].filter(Boolean).join(" · ")}
                </Text>
                {h().recording
                  ? (
                    <SoundCandidate
                      hit={h()}
                      compared={item().fingerprint_candidates.find((c) =>
                        c.choice === (h().candidate ?? h().id)
                      )}
                    />
                  )
                  : null}
              </View>
              <Button
                small
                id={"choose-" + i()}
                label={busy() === (h().candidate ?? h().id) ? t("Choosing…") : t("Choose")}
                disabled={!(h().candidate ?? h().id) || !!busy()}
                press={() => void pick(h())}
              />
            </View>
          )}
        </Each>
        {item().candidates.length ? null : (
          <Text style={type.meta}>
            {t("Nothing is left to choose from. Close this and search again.")}
          </Text>
        )}
      </Scroll>
    </Modal>
  );
}

export function ReviewEditor(p: {
  library: string;
  item: review.ReviewRow;
  openParent: (item: review.ReviewRow) => void;
  close: () => void;
  done: (message: string) => void;
  reload: () => void;
  /** Songs of the same album that wait for the same answer. */
  others?: review.ReviewRow[];
}) {
  const item = p.item;
  const others = untracked(() => p.others ?? []);
  const entity = signal("");
  const byId = signal("");
  const advanced = signal(false);
  const searchTitle = signal(item.title);
  const found = signal<review.ReviewMatch[] | null>(null);
  const selected = () => found()?.find((hit) => hit.id === entity());
  const error = signal("");
  const busy = signal(false);
  const stale = signal(false);
  const choosing = signal<Lookup | null>(null);
  const match = live(() => review.assessment(item.id));
  async function openParent(id: string) {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    try {
      const page = await review.review(p.library, "all", 0, id);
      const parent = page?.rows.find((x) => x.id === id);
      if (parent) p.openParent(parent);
      else error.set(t("The parent is no longer available. Refresh the review list."));
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const locked = () => busy() || stale();
  const canIdentify = () =>
    item.enabled && item.kind === "track" && !item.entity_id &&
    match.data()?.reasons.includes("fingerprint_available");
  const canAssign = ["movie", "tv", "anime", "season", "episode", "artist", "album", "track"]
    .includes(item.kind);
  const canMatch = item.enabled && (item.has_lookup || canAssign) &&
    !["queued", "pending"].includes(item.state ?? "") && item.reason !== "replacement_pending";
  async function findMatches() {
    const q = untracked(searchTitle).trim();
    if (!q || untracked(locked)) return;
    busy.set(true);
    error.set("");
    found.set(null);
    entity.set("");
    try {
      found.set(await review.matches(item.id, q));
    } catch (e) {
      error.set(
        failure(e).status === 503
          ? t("The metadata service does not answer. Try again later.")
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  const validId = () => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(byId());
  async function apply(
    action: review.ReviewAction | "choose" | "retry" | "refresh" | "take",
    value?: string,
  ) {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    try {
      if (action === "choose") {
        const current = await admin.lookup(item.id);
        if (current.state === "needs_selection") choosing.set(current);
        else p.done(t("This item no longer needs a choice."));
        return;
      }
      if (action === "retry") await admin.retryLookup(item.id);
      else if (action === "refresh") await admin.refreshItem(item.id);
      else if (action === "take") await admin.selectLookup(item.id, value!);
      else await review.decide(p.library, item, action, value);
      p.done(
        action === "reject" || action === "keep"
          ? hasMatch(item)
            ? t("Kept the match of “{title}”.", { title: item.title })
            : t("Left “{title}” without a match.", { title: item.title })
          : action === "reopen"
          ? t("“{title}” waits for a decision again.", { title: item.title })
          : ["retry", "refresh", "take", "match", "original", "fingerprint"].includes(action)
          ? t("Requested metadata for “{title}”. The current record stays visible during review.", {
            title: item.title,
          })
          : t("Saved the local decision for “{title}”.", { title: item.title }),
      );
    } catch (e) {
      const issue = failure(e);
      if (issue.code === "fingerprint_unavailable") {
        error.set(t("This song needs a current audio analysis before AcoustID can identify it."));
        return;
      }
      if (issue.code === "acoustid_not_connected") {
        error.set(t("Connect AcoustID in Metadata to recognize songs by sound."));
        return;
      }
      if (issue.kind === "conflict" || issue.kind === "missing") {
        stale.set(true);
        p.reload();
      }
      error.set(
        issue.code === "absolute_positions_required"
          ? t(
            "Every episode needs a distinct absolute number. Check the local evidence before switching order.",
          )
          : stale()
          ? t(
            "This decision is no longer available. Close the dialog and review the refreshed item.",
          )
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  /** One answer for the song and the others of its album. */
  async function keepAlbum() {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    const all = [item, ...others];
    let kept = 0;
    try {
      for (const song of all) {
        await review.decide(p.library, song, keeping(song));
        kept++;
      }
      p.done(plural(kept, "Kept the matches of {n} song.", "Kept the matches of {n} songs."));
    } catch (e) {
      stale.set(kept > 0);
      error.set(
        plural(
          all.length,
          "Kept {kept} of {n} song. {describe}",
          "Kept {kept} of {n} songs. {describe}",
          { kept, describe: describe(e) },
        ),
      );
      p.reload();
    } finally {
      busy.set(false);
    }
  }
  const settled = item.status === "matched";
  const decided = isDecided(item);
  const matched = hasMatch(item);
  const doubt = inDoubt(item);
  const best = !matched && item.state === "needs_selection" && item.enabled
    ? item.candidates[0]
    : undefined;
  // Whoever asks for another title gets the search. A match in doubt asks its question first.
  const searching = signal(!doubt && !(decided && matched));
  return (
    <>
      {choosing()
        ? (
          <Choose
            item={choosing()!}
            close={() => choosing.set(null)}
            chosen={p.done}
            reload={() => admin.lookup(item.id)}
          />
        )
        : (
          <Modal
            form
            tall
            label={t("Review {title}", { title: item.title })}
            title={item.title}
            eyebrow={named(item.kind) + " · " + standing(item)}
            width={710}
            closeId="close-review"
            actions={
              <Button
                small
                id="review-edit"
                icon="edit"
                label={t("Edit the details")}
                press={() => {
                  p.close();
                  openInEditor(item.id);
                }}
              />
            }
            close={() => {
              if (!untracked(busy)) p.close();
            }}
          >
            <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 16 }}>
              {item.context ? <Text style={type.label}>{item.context}</Text> : null}
              {why(item) ? <Text style={type.body}>{why(item)}</Text> : null}
              {error() ? <Notice tone="poor" text={error()} /> : null}
              {item.conflict && !decided
                ? <Sides item={item} />
                : doubt && match.data()
                ? <Sides item={item} match={match.data()!} />
                : null}
              {best
                ? (
                  <Suggestion
                    item={item}
                    hit={best}
                    locked={locked()}
                    take={(choice) => void apply("take", choice)}
                  />
                )
                : item.proposed && !settled && !matched
                ? (
                  <Text style={type.body}>
                    {t("Suggested · {proposed}", { proposed: item.proposed })}
                  </Text>
                )
                : null}
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                {doubt
                  ? (
                    <Button
                      primary
                      small
                      id="review-keep"
                      icon="check"
                      label={t("Keep this match")}
                      disabled={locked()}
                      press={() => void apply(keeping(item))}
                    />
                  )
                  : null}
                {doubt && others.length
                  ? (
                    <Button
                      small
                      id="review-keep-album"
                      icon="check"
                      label={plural(
                        others.length + 1,
                        "Keep all {n} songs of this album",
                        "Keep all {n} songs of this album",
                      )}
                      disabled={locked()}
                      press={() => void keepAlbum()}
                    />
                  )
                  : null}
                {matched && canMatch && !searching()
                  ? (
                    <Button
                      small
                      id="review-another"
                      icon="search"
                      label={t("Choose another title")}
                      disabled={locked()}
                      press={() => searching.set(true)}
                    />
                  )
                  : null}
                {item.state === "needs_selection" && item.enabled && item.candidates.length !== 1
                  ? (
                    <Button
                      small
                      id="review-compare"
                      primary={!best}
                      label={best
                        ? plural(
                          item.candidates.length,
                          "Compare all {n} suggestions",
                          "Compare all {n} suggestions",
                        )
                        : t("Compare suggestions")}
                      disabled={locked()}
                      press={() => void apply("choose")}
                    />
                  )
                  : null}
                {item.enabled && item.status === "retryable"
                  ? (
                    <Button
                      small
                      label={t("Try again")}
                      disabled={locked()}
                      press={() => void apply(item.state === "ready" ? "refresh" : "retry")}
                    />
                  )
                  : null}
                {decided
                  ? (
                    <Button
                      small
                      id="review-reopen"
                      label={t("Decide again")}
                      disabled={locked()}
                      press={() => void apply("reopen")}
                    />
                  )
                  : settled || matched
                  ? null
                  : (
                    <Button
                      small
                      quiet
                      id="review-leave"
                      label={t("Leave it without a match")}
                      disabled={locked()}
                      press={() => void apply("reject")}
                    />
                  )}
              </View>
              {!item.enabled
                ? (
                  <Text style={type.meta}>
                    {t("Turn on “Look up titles online” in the library settings to find a match.")}
                  </Text>
                )
                : null}
              {canMatch && searching()
                ? (
                  <View style={{ gap: 10 }}>
                    <View style={[row, { flexWrap: "wrap", gap: 8, alignItems: "flex-end" }]}>
                      <Field
                        id="review-find"
                        label={best ? t("Or find the right title") : t("Find the right title")}
                        placeholder={t("Title or ID, such as tt0133093")}
                        value={searchTitle()}
                        disabled={locked()}
                        change={(text) => {
                          searchTitle.set(text);
                          found.set(null);
                          entity.set("");
                        }}
                        submit={() => void findMatches()}
                      />
                      <Button
                        small
                        id="review-search"
                        icon="search"
                        label={t("Search")}
                        disabled={locked() || !searchTitle().trim()}
                        press={() => void findMatches()}
                      />
                    </View>
                    {found()?.length === 0
                      ? (
                        <Text style={type.meta}>
                          {t("Nothing else found. Try another title or an ID.")}
                        </Text>
                      )
                      : null}
                    <Each of={found() ?? []} key={(hit) => hit.id}>
                      {(hit) => (
                        <View
                          style={[row, {
                            padding: 12,
                            gap: 10,
                            ...rounding.button,
                            backgroundColor: entity() === hit().id ? ink.selected : ink.raised,
                            flexWrap: "wrap",
                          }]}
                        >
                          <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
                            <Text style={type.label}>{hit().title}</Text>
                            <Text style={type.meta}>
                              {[
                                hit().slot ? slotText(hit().slot!) : "",
                                hit().date,
                                hit().id === item.entity_id ? t("In use now") : "",
                              ].filter(Boolean).join(" · ")}
                            </Text>
                            {hit().already_linked && hit().id !== item.entity_id
                              ? <Badge label={t("Already in this library")} tone="fair" />
                              : null}
                          </View>
                          {/* A title that another item has asks once more. */}
                          <Button
                            small
                            id={"review-use-" + hit().id}
                            label={entity() === hit().id ? t("Use it anyway") : t("Use this")}
                            about={hit().title}
                            disabled={locked() || hit().id === item.entity_id}
                            press={() => {
                              const { id, already_linked } = untracked(hit);
                              if (already_linked && untracked(entity) !== id) entity.set(id);
                              else void apply("match", id);
                            }}
                          />
                        </View>
                      )}
                    </Each>
                    {selected()
                      ? (
                        <Text style={type.body}>
                          {t(
                            "Another item in this library already uses “{title}”. Both would show the same title.",
                            { title: selected()!.title },
                          )}
                        </Text>
                      )
                      : null}
                  </View>
                )
                : null}
              {canIdentify()
                ? (
                  <View style={{ gap: 8 }}>
                    <Text style={type.meta}>
                      {t(
                        "The fingerprint of the sound and the length of the song go to AcoustID. Your audio stays on this server. Review matches before saving.",
                      )}
                    </Text>
                    <Button
                      small
                      label={t("Identify with AcoustID")}
                      disabled={locked()}
                      press={() => void apply("fingerprint")}
                    />
                  </View>
                )
                : null}
              {!item.has_lookup && !canIdentify() && match.data()?.review_id === item.id
                ? (
                  <Text style={type.meta}>
                    {t(
                      "Check the match of the show or artist first. Heya can only look for this once that is known.",
                    )}
                  </Text>
                )
                : null}
              {item.duplicates.length
                ? (
                  <View style={{ gap: 6 }}>
                    <Text style={type.label}>{t("Possible duplicates")}</Text>
                    <Text style={type.meta}>{item.duplicates.join("\n")}</Text>
                    <Text style={type.meta}>
                      {t(
                        "Compare the local IDs. The records, matches and saved positions stay separate.",
                      )}
                    </Text>
                  </View>
                )
                : null}
              <Pending live={match} id="match-evidence" what={t("the match evidence")} />
              {match.data() && (!doubt || advanced())
                ? <MatchEvidence data={match.data()!} locked={locked()} openParent={openParent} />
                : null}
              <View style={row}>
                <Button
                  small
                  quiet
                  id="review-advanced"
                  label={advanced() ? t("Hide advanced") : t("Advanced")}
                  press={() => advanced.update((on) => !on)}
                />
              </View>
              {advanced()
                ? (
                  <View style={{ gap: 16 }}>
                    {canMatch
                      ? (
                        <View style={{ gap: 10 }}>
                          <Field
                            id="review-entity"
                            label={item.entity_id ? t("Replacement catalog ID") : t("Catalog ID")}
                            value={byId()}
                            change={(v) => byId.set(v.trim())}
                            hint={t("The ID of a record in Heya Metadata.")}
                          />
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Button
                              small
                              label={t("Use this ID")}
                              disabled={locked() || !validId() || byId() === item.entity_id}
                              press={() => void apply("match", byId())}
                            />
                            {item.has_lookup
                              ? (
                                <Button
                                  small
                                  label={t("Look it up again from its files")}
                                  disabled={locked()}
                                  press={() => void apply("original")}
                                />
                              )
                              : null}
                          </View>
                        </View>
                      )
                      : null}
                    {item.kind === "season" && item.number != null
                      ? (
                        <View style={{ gap: 8 }}>
                          <Text style={type.label}>
                            {item.absolute_order
                              ? t("Episode matching · Absolute order")
                              : t("Episode matching · Season order")}
                          </Text>
                          <Text style={type.meta}>
                            {t(
                              "Only unmatched episodes change order. Absolute order needs a unique number for every episode and a published placement.",
                            )}
                          </Text>
                          <Button
                            small
                            label={item.absolute_order
                              ? t("Use season order")
                              : t("Use absolute order")}
                            disabled={locked()}
                            press={() => void apply(item.absolute_order ? "season" : "absolute")}
                          />
                        </View>
                      )
                      : null}
                    <Text style={type.meta}>
                      {t("Local evidence · {evidence}", { evidence: item.evidence || item.title })}
                    </Text>
                    <Text style={type.meta}>{t("Item ID · {id}", { id: item.id })}</Text>
                    {item.entity_id
                      ? (
                        <Text style={type.meta}>
                          {t("Current catalog ID · {entityId}", { entityId: item.entity_id })}
                        </Text>
                      )
                      : null}
                    {item.sidecars.length
                      ? (
                        <Text style={type.meta}>
                          {t("NFO files\n{sidecars}", { sidecars: item.sidecars.join("\n") })}
                        </Text>
                      )
                      : null}
                    {item.latest
                      ? (
                        <Text style={type.meta}>
                          {t("Last operation · {latest} · {occurredAt}", {
                            latest: item.latest,
                            occurredAt: when(item.occurred_at),
                          })}
                        </Text>
                      )
                      : null}
                  </View>
                )
                : null}
              {busy() ? <Text style={type.meta}>{t("Working…")}</Text> : null}
            </Scroll>
          </Modal>
        )}
    </>
  );
}

const scopes = () => [
  { id: "attention", label: t("Needs attention") },
  { id: "missing", label: t("Missing metadata") },
  { id: "ambiguous", label: t("Ambiguous matches") },
  { id: "expired", label: t("Expired requests") },
  { id: "conflicts", label: t("Conflicting evidence") },
  { id: "duplicates", label: t("Possible duplicates") },
  { id: "seasons", label: t("Season order") },
  { id: "pending", label: t("Needs a decision") },
  { id: "retryable", label: t("Can be tried again") },
  { id: "blocked", label: t("Waits for another item") },
  { id: "rejected", label: t("Decided by you") },
  { id: "matched", label: t("Matched") },
  { id: "all", label: t("All") },
];

const sameAlbum = (x: review.ReviewRow, song: review.ReviewRow) =>
  x.id !== song.id && song.kind === "track" && x.kind === "track" && inDoubt(x) &&
  !!song.conflict && !!x.conflict && !!song.context && x.context === song.context &&
  x.folder === song.folder;

export function LibraryReview(p: { library: string; changed?: () => void; all?: boolean }) {
  const route = untracked(historyEntry);
  const key = "review-scope:" + p.library;
  const fallback = p.all ? "all" : "attention";
  const scope = () => route.views?.[key] ?? fallback;
  const offset = signal(0);
  const current = signal<review.ReviewRow[]>([]);
  const draft = signal("");
  const query = signal("");
  function search(text: string) {
    draft.set(text);
    query.set(text.trim());
    go(0);
  }
  const result = outcome();
  const page = live(async () => {
    const filter = untracked(scope);
    const start = untracked(offset);
    const q = untracked(query);
    const page = await review.review(p.library, filter, start, q);
    if (page?.counts_pending) void tally(filter, start);
    return { filter, start, q, page };
  });
  /** The numbers of a scope, for rows that came without them. */
  const sizes = signal<{ of: string; start: number; counts: Schema["ReviewCounts"] } | undefined>(
    undefined,
  );
  async function tally(of: string, start: number) {
    const known = untracked(sizes);
    // Another page of the same list has the same numbers. The same page again is a refresh.
    if (known?.of === of && known.start !== start) return void sizes.set({ ...known, start });
    // Without an answer the rows stay, and the next refresh asks again.
    const counts = await review.reviewCounts(p.library, { scope: of }).catch(() => undefined);
    if (counts && untracked(scope) === of) sizes.set({ of, start, counts });
  }
  const data = () =>
    page.data()?.filter === scope() && page.data()?.start === offset() && page.data()?.q === query()
      ? page.data()?.page
      : undefined;
  const counts = () =>
    data()?.counts_pending
      ? sizes()?.of === scope() ? sizes()!.counts : undefined
      : data()?.counts ?? undefined;
  /** Whether rows follow. Until the numbers are there, a full page says so. */
  const further = () => {
    const total = counts()?.total;
    return total === undefined
      ? data()?.rows.length === review.pageSize
      : offset() + review.pageSize < total;
  };
  /** A server without the list of matches. */
  const missing = () => data() === null || !!data() && !data()!.counts && !data()!.counts_pending;
  function go(start: number) {
    offset.set(Math.max(0, start));
    void page.refresh();
  }
  function reload() {
    void page.refresh();
    p.changed?.();
  }
  return (
    <Part
      id="library-review"
      title={t("All matches")}
      extra={<Button small label={t("Refresh")} icon="restart" press={reload} />}
    >
      <View style={[row, { flexWrap: "wrap", gap: 10, alignItems: "flex-end" }]}>
        <Field
          id="review-search"
          label={t("Find in this list")}
          placeholder={t("Title, series, artist or local item ID")}
          value={draft()}
          change={(value) => draft.set(value)}
          submit={() => search(draft())}
        />
        <Button label={t("Search")} icon="search" press={() => search(draft())} />
        {draft() || query() ? <Button label={t("Clear")} press={() => search("")} /> : null}
      </View>
      <Pending live={page} id="review" what={t("the review queue")} />
      <Freshness live={page} id="review" />
      {result.view("review-result")}
      {missing()
        ? (
          <Text style={type.meta}>
            {t(
              "This server supports the lookup list. Match review requires the library review migration.",
            )}
          </Text>
        )
        : null}
      {counts() && tallies(counts()!).length
        ? (
          <Ledger
            cells={tallies(counts()!).map(({ label, value }) => ({ label, value: count(value) }))}
          />
        )
        : null}
      {!missing()
        ? (
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Pick
              id="review-scope"
              label={tx("before the choice of what a list shows", "Show")}
              value={scope()}
              items={scopes()}
              choose={(v) => selectView(key, v, fallback, "review-scope")}
            />
            <Text style={type.meta}>
              {counts() ? plural(counts()!.total, "{n} item", "{n} items") : t("Loading…")}
            </Text>
            <Button
              small
              label={t("Previous")}
              disabled={!offset()}
              press={() => go(offset() - review.pageSize)}
            />
            <Button
              small
              label={t("Next")}
              disabled={!further()}
              press={() => go(offset() + review.pageSize)}
            />
          </View>
        )
        : null}
      {data() && !missing()
        ? (
          <Table
            id="review-table"
            rows={data()!.rows}
            keyOf={(item) => item.id}
            empty={t("No items on this page.")}
            actionsWidth={98}
            columns={[
              {
                label: t("Local item"),
                flex: 1.6,
                text: (x) =>
                  [x.context, x.title, x.year, named(x.kind)].filter(Boolean).join(" · "),
              },
              { label: t("Status"), flex: 1, text: standing },
              { label: t("Reason"), flex: 1.4, text: why },
              { label: t("Match or suggestion"), flex: 1.3, text: (x) => x.proposed || "—" },
              {
                label: t("Last operation"),
                flex: 1.2,
                text: (x) =>
                  x.latest
                    ? problem(x.latest.replace("metadata.", "")) + " · " + when(x.occurred_at)
                    : "—",
              },
            ]}
            actions={(x) => (
              <Button
                small
                label={t("Review")}
                about={x.title}
                id={"review-" + x.id}
                press={() => current.set([x])}
              />
            )}
          />
        )
        : null}
      <Each of={current().slice(-1)} key={(item) => item.id}>
        {(item) => (
          <ReviewEditor
            library={p.library}
            item={item()}
            others={data()?.rows.filter((x) => sameAlbum(x, item()))}
            openParent={(parent) => current.set([...untracked(current), parent])}
            close={() => current.set(untracked(current).slice(0, -1))}
            reload={reload}
            done={(text) => {
              current.set([]);
              result.say(text);
              reload();
            }}
          />
        )}
      </Each>
    </Part>
  );
}

// The library that "Review all" opens. The keyboard goes on in its list; other ways in
// keep their focus. The panel starts anew with every page of the history.
let arrived = "";

const matchLegend = () =>
  [
    { key: "matched", name: t("Matched"), color: ink.accent },
    { key: "pending", name: t("Need a decision"), color: ink.fair },
    { key: "retryable", name: t("Can be tried again"), color: ink.poor },
    { key: "blocked", name: t("Wait for another item"), color: ink.muted },
    { key: "rejected", name: t("Decided by you"), color: ink.good },
  ] as const;
const failedLookups = () => openSection("Settings", "Online lookups", { "lookup-state": "failed" });
function LibraryMatches(p: { library: admin.AdminLibrary }) {
  const summary = live(
    () => review.reviewCounts(p.library.id, { scope: "attention" }),
    onNews,
    () => "matches:" + p.library.id,
  );
  const slices = (c: Schema["ReviewCounts"]) =>
    matchLegend().map((item) => ({ ...item, value: c[item.key] })).filter((item) => item.value > 0);
  const total = (c: Schema["ReviewCounts"]) => slices(c).reduce((n, x) => n + x.value, 0);
  return (
    <View style={{ gap: 8 }}>
      <View style={[row, { gap: 10 }]}>
        <Text style={[type.label, { flex: 1 }]}>{p.library.name}</Text>
        <If when={summary.data()}>
          {(c) =>
            total(c())
              ? (
                <Text style={type.time}>
                  {t("{done} of {total}", { done: count(c().matched), total: count(total(c())) })}
                </Text>
              )
              : null}
        </If>
      </View>
      <Pending live={summary} id={"matches-" + p.library.id} what={t("matches")} />
      <If when={summary.data()}>
        {(c) =>
          slices(c()).length
            ? (
              <Split
                label={p.library.name}
                compact
                total={total(c())}
                slices={slices(c())}
                say={count}
              />
            )
            : <Text style={type.meta}>{t("No titles yet")}</Text>}
      </If>
    </View>
  );
}

function MatchDashboard() {
  const overview = live(admin.overview, whileWork(60000));
  const libraries = live(admin.libraries, onNews);
  effect(() => {
    if (overview.data()) matchAttention(overview.data()!);
  });
  const counts = () => overview.data()?.metadata.lookup_counts;
  const number = (...names: string[]) => names.reduce((n, key) => n + (counts()?.[key] ?? 0), 0);
  return (
    <Panel wide gap={20}>
      <Pending live={overview} id="lookup-counts" what={t("the numbers")} />
      <Freshness live={overview} id="lookup-counts" />
      {counts()
        ? (
          <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
            <Tile title={t("Matched")} value={count(number("ready"))} note={t("Online lookups")} />
            <Tile
              id="matches-choices"
              press={() => openSection("Settings", "Match choices")}
              title={t("Needs a choice")}
              value={count(number("needs_review", "needs_selection"))}
              tone={number("needs_review", "needs_selection") ? "fair" : undefined}
            />
            <Tile title={t("No match")} value={count(number("no_match"))} />
            <Tile
              id="matches-failed"
              press={failedLookups}
              title={t("Failed")}
              value={count(number("failed"))}
              tone={number("failed") ? "poor" : undefined}
            />
          </View>
        )
        : null}
      <Pending live={libraries} id="match-libraries" what={t("the libraries")} />
      <If when={libraries.data()}>
        {(list) =>
          list().length
            ? (
              <View style={{ flexDirection: "row" }}>
                <Card title={t("By library")}>
                  <Each of={list()} key={(l) => l.id}>
                    {(l) => <LibraryMatches library={l()} />}
                  </Each>
                  <View style={[row, { gap: 14, flexWrap: "wrap" }]}>
                    <Each of={matchLegend()} key={(s) => s.key}>
                      {(s) => (
                        <View style={[row, { gap: 6 }]}>
                          <View
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: 3,
                              backgroundColor: s().color,
                            }}
                          />
                          <Text style={type.meta}>{s().name}</Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </Card>
              </View>
            )
            : <Text style={type.body}>{t("Add a library first.")}</Text>}
      </If>
      <Group>
        <Row
          name={t("Choose the right title")}
          description={t("Review suggestions or place unrecognized files by hand.")}
        >
          <Button
            small
            label={t("Needs you")}
            press={() => openSection("Settings", "Match choices")}
          />
        </Row>
        <Row
          name={t("Lookups that failed")}
          description={t("See why a lookup failed and try it again.")}
        >
          <Button
            small
            label={t("Online lookups")}
            press={failedLookups}
          />
        </Row>
      </Group>
    </Panel>
  );
}

export function MetadataPanel(p: { area: string }) {
  if (p.area === "Metadata") return <MatchDashboard />;
  const lookups = p.area === "Online lookups";
  const all = p.area === "All matches";
  const say = outcome();
  const page = untracked(historyEntry);
  const state = () => page.views?.["lookup-state"] ?? "needs_selection";
  const library = () => page.views?.["lookup-library"] ?? "";
  const extra = signal<Lookup[]>([]);
  const more = signal(true);
  const paging = signal(false);
  const working = signal("");
  const choosing = signal<Lookup | null>(null);
  const editing = signal<{ library: string; item: review.ReviewRow }[]>([]);
  const libraries = live(admin.libraries);
  const edited = outcome();
  const start = arrived;
  arrived = "";
  const filter = () => ({
    state: untracked(state) || undefined,
    library_id: untracked(library) || undefined,
  });
  const first = live(async () => {
    if (!lookups) return [];
    const requested = filter();
    const page = await admin.lookups({ ...requested, offset: 0, limit: 50 });
    if (requested.library_id !== filter().library_id || requested.state !== filter().state) {
      return [];
    }
    extra.set([]);
    more.set(page.length === 50);
    return page;
  });
  // The list answers before the suggestions are read, so it is asked again a few times.
  let asks = 0;
  effect(() => {
    if (!first.data()?.some((item) => item.candidates_pending)) {
      asks = 0;
      return;
    }
    if (asks >= 5) return;
    const timer = setTimeout(() => {
      asks++;
      void first.refresh();
    }, 1000);
    return () => clearTimeout(timer);
  });
  const rows = () =>
    [...(first.data() ?? []), ...extra()].filter((item) =>
      (!library() || item.library_id === library()) &&
      (!state() || item.state === state() || state() === "blocked")
    );
  const libraryKind = (id: string) => libraries.data()?.find((l) => l.id === id)?.kind ?? "";
  const libraryName = (id: string) => libraries.data()?.find((l) => l.id === id)?.name ?? "";
  async function earlier() {
    paging.set(true);
    try {
      if (!lookups) return [];
      const requested = filter();
      const page = await admin.lookups({ ...requested, offset: untracked(rows).length, limit: 50 });
      if (requested.library_id !== filter().library_id || requested.state !== filter().state) {
        return;
      }
      extra.update((all) => [...all, ...page.filter((x) => !all.some((y) => y.id === x.id))]);
      more.set(page.length === 50);
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      paging.set(false);
    }
  }
  async function reload(id: string) {
    try {
      return await admin.lookup(id);
    } catch (e) {
      if (failure(e).kind === "missing") return undefined;
      throw e;
    }
  }
  async function refresh(item?: Lookup) {
    const id = item?.id ?? untracked(library);
    if (!id || untracked(working)) return;
    working.set(id);
    try {
      const result = await (item ? admin.refreshItem(id) : admin.refreshLibrary(id));
      say.say(
        result.queued
          ? plural(
            result.queued,
            "Heya looks up {n} title again.",
            "Heya looks up {n} titles again.",
          )
          : t("Nothing new to look up. What was waiting still runs."),
      );
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      working.set("");
      void first.refresh();
    }
  }
  async function retry(item: Lookup) {
    working.set(item.id);
    try {
      await admin.retryLookup(item.id);
      say.say(
        t("Heya looks for {title} again.", { title: item.title }),
      );
    } catch (e) {
      say.say(describe(e), failure(e).kind === "conflict" ? "fair" : "poor");
    } finally {
      working.set("");
      void first.refresh();
    }
  }
  return (
    <View style={{ gap: 26 }}>
      <Panel wide>
        <Pending live={libraries} id="lookup-libraries" what={t("the libraries")} />
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          <Pick
            id="lookup-library"
            label={t("Library")}
            value={library()}
            items={[
              { id: "", label: all ? t("Choose a library") : t("All libraries") },
              ...(libraries.data() ?? []).map((l) => ({ id: l.id, label: l.name })),
            ]}
            choose={(v) => selectView("lookup-library", v, "", "lookup-library")}
          />
          {library() || all || lookups ? null : (
            <Text style={[type.meta, { flexShrink: 1 }]}>
              {t("Choose a library to place files by hand.")}
            </Text>
          )}
        </View>
        {all
          ? (
            <>
              <Group>
                <Row
                  name={t("Edit details")}
                  description={t("Titles, pictures and descriptions, your own way.")}
                >
                  <Button
                    small
                    label={t("Metadata editor")}
                    press={() => openSection("Settings", "Metadata editor")}
                  />
                </Row>
              </Group>
              {!library()
                ? (
                  <Group title={t("All matches")}>
                    <Each of={libraries.data() ?? []} key={(l) => l.id}>
                      {(l) => (
                        <Row name={l().name} description={named(l().kind)}>
                          <Button
                            small
                            label={t("Open")}
                            about={l().name}
                            press={() => selectView("lookup-library", l().id, "", "lookup-library")}
                          />
                        </Row>
                      )}
                    </Each>
                  </Group>
                )
                : null}
              <Each of={library() ? [library()] : []} key={(id) => id}>
                {(id) => <LibraryReview all library={id()} changed={() => void first.refresh()} />}
              </Each>
            </>
          )
          : lookups
          ? null
          : (
            <>
              <Group>
                <Row name={t("Lookups that failed")} description={t("Try them again.")}>
                  <Button
                    small
                    label={t("Online lookups")}
                    press={failedLookups}
                  />
                </Row>
              </Group>
              {edited.view("match-outcome")}
              <Each of={library() && libraries.data() ? [library()] : []} key={(id) => id}>
                {(id) => (
                  <>
                    <MatchQueue
                      library={id()}
                      name={libraryName(id())}
                      music={libraryKind(id()) === "music"}
                      start={start === id()}
                      open={(item) => editing.set([{ library: untracked(id), item }])}
                      changed={() => void first.refresh()}
                    />
                    {libraryKind(id()) === "tv" || libraryKind(id()) === "anime"
                      ? <SeasonQueue library={id()} changed={() => void first.refresh()} />
                      : null}
                    <Fold
                      id="files-by-hand"
                      title={t("Unmatched files")}
                      about={t("Say which title a file belongs to.")}
                    >
                      <LooseFiles
                        library={id()}
                        kind={libraryKind(id())}
                        changed={() => void first.refresh()}
                      />
                    </Fold>
                  </>
                )}
              </Each>
              <Each
                of={library() ? [] : (libraries.data() ?? [])}
                key={(l) => l.id}
              >
                {(l) => (
                  <MatchQueue
                    library={l().id}
                    name={l().name}
                    open={(item) => editing.set([{ library: l().id, item }])}
                    all={() => {
                      arrived = l().id;
                      selectView("lookup-library", l().id, "");
                    }}
                    changed={() => void first.refresh()}
                  />
                )}
              </Each>
              <Each of={editing().slice(-1)} key={(e) => e.item.id}>
                {(e) => (
                  <ReviewEditor
                    library={e().library}
                    item={e().item}
                    openParent={(item) =>
                      editing.set([...untracked(editing), { library: e().library, item }])}
                    close={() => editing.set(untracked(editing).slice(0, -1))}
                    reload={() => {}}
                    done={(text) => {
                      editing.set([]);
                      edited.say(text);
                    }}
                  />
                )}
              </Each>
            </>
          )}
      </Panel>
      {lookups
        ? (
          <Panel wide>
            <Group>
              <Row
                name={t("Look up titles online")}
                description={t("Choose which libraries use heya.media for details and pictures.")}
              >
                <Button
                  small
                  label={t("Libraries")}
                  press={() => openSection("Settings", "Libraries")}
                />
              </Row>
            </Group>
            <Fold
              id="fold-lookups"
              title={t("Online lookups")}
              about={t("Every request for details with its state, and a retry for failed ones.")}
              open={!!page.views?.["lookup-state"]}
            >
              {say.view("metadata-outcome")}
              <Part
                id="lookups"
                title={t("Online lookups")}
                extra={
                  <Button
                    small
                    id="lookups-refresh"
                    icon="restart"
                    label={t("Reload list")}
                    press={() => void first.refresh()}
                  />
                }
              >
                <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                  <Choices
                    id="lookup-state"
                    items={[
                      { id: "", label: t("All") },
                      ...lookupStateNames().map((s) => ({ id: s, label: lookupState(s)[0] })),
                    ]}
                    value={state()}
                    choose={(v) =>
                      selectView("lookup-state", v, "needs_selection", "lookup-state-" + v)}
                  />
                </View>
                {library() && libraries.data()?.some((l) => l.id === library() && l.enrich)
                  ? (
                    <View style={[row, { flexWrap: "wrap", gap: 12 }]}>
                      <Button
                        small
                        id="recheck-library"
                        icon="restart"
                        label={t("Look up everything again")}
                        disabled={!!working()}
                        press={() => void refresh()}
                      />
                      <Text style={type.meta}>
                        {t(
                          "Check all matched records in this library. Keep current matches and local edits.",
                        )}
                      </Text>
                    </View>
                  )
                  : null}
                <Pending live={first} id="lookups" what={t("online lookups")} />
                <Freshness live={first} id="lookups" />
                {first.data()
                  ? (
                    <Table
                      id="lookup-table"
                      long
                      rows={rows()}
                      keyOf={(x) => x.id}
                      empty={t("No item matches these filters.")}
                      emptyAction={state() || library()
                        ? (
                          <Button
                            small
                            id="lookups-clear-filters"
                            label={t("Show all lookups")}
                            press={() =>
                              pushView(page, {
                                views: { ...page.views, "lookup-state": "", "lookup-library": "" },
                              }, "lookup-state-")}
                          />
                        )
                        : undefined}
                      actionsWidth={204}
                      columns={[
                        { label: t("Item"), flex: 1.6, text: (x) => x.title },
                        { label: t("Kind"), flex: 0.7, text: (x) => named(x.kind) },
                        {
                          label: t("Library"),
                          flex: 0.9,
                          text: (x) =>
                            libraryName(x.library_id) +
                            (x.enabled ? "" : t(" · not looked up online")),
                        },
                        {
                          label: t("State"),
                          flex: 1.2,
                          cell: (x) => (
                            <Badge
                              id={"lookup-state-" + x.id}
                              label={lookupState(x.state)[0]}
                              tone={lookupState(x.state)[1]}
                            />
                          ),
                        },
                        {
                          label: t("Details"),
                          flex: 1.3,
                          text: (x) =>
                            [
                              x.attempts ? plural(x.attempts, "{n} attempt", "{n} attempts") : "",
                              x.error_code ? problem(x.error_code) : "",
                              x.refresh_error
                                ? problem(x.refresh_error)
                                : x.refresh_pending
                                ? t("Check pending")
                                : x.checked_at
                                ? t("Checked {checkedAt}", { checkedAt: when(x.checked_at) })
                                : "",
                              x.due ? t("Due {due}", { due: when(x.due) }) : "",
                              x.state === "needs_selection"
                                ? plural(x.candidates.length, "{n} candidate", "{n} candidates")
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—",
                        },
                      ]}
                      actions={(x) => (
                        <View style={[row, { gap: 8 }]}>
                          {x.state === "needs_selection"
                            ? (
                              <Button
                                small
                                primary
                                id={"choose-match-" + x.id}
                                label={t("Choose")}
                                about={x.title}
                                disabled={!x.enabled}
                                press={() => choosing.set(x)}
                              />
                            )
                            : null}
                          {x.state === "ready"
                            ? (
                              <Button
                                small
                                id={"recheck-" + x.id}
                                icon="restart"
                                label={x.refresh_pending ? t("Pending") : t("Recheck")}
                                about={x.title}
                                disabled={!x.enabled || x.refresh_pending || !!working()}
                                press={() => void refresh(x)}
                              />
                            )
                            : null}
                          {retryable(x.state)
                            ? (
                              <Button
                                small
                                id={"retry-lookup-" + x.id}
                                icon="restart"
                                label={working() === x.id ? "…" : t("Retry")}
                                about={x.title}
                                disabled={!x.enabled || !!working()}
                                press={() => void retry(x)}
                              />
                            )
                            : null}
                        </View>
                      )}
                    />
                  )
                  : null}
                {rows().length
                  ? (
                    <More
                      id="lookups-more"
                      more={more()}
                      busy={paging()}
                      press={() => void earlier()}
                    />
                  )
                  : null}
                <Text style={[type.meta, { fontSize: 12 }]}>
                  {t(
                    "Heya only looks when “Look up titles online” is on in the library's settings. Retry searches again for a title that failed or was not found.",
                  )}
                </Text>
              </Part>
            </Fold>
            {choosing()
              ? (
                <Choose
                  item={choosing()!}
                  close={() => choosing.set(null)}
                  chosen={(text) => {
                    say.say(text);
                    void first.refresh();
                  }}
                  reload={() => reload(untracked(choosing)!.id)}
                />
              )
              : null}
          </Panel>
        )
        : null}
    </View>
  );
}

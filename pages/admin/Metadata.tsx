// Administration › Metadata: item lookups by state and library, a retry for
// failed or unmatched items, and a choice among candidates. A stale choice
// (HTTP 409) refreshes the candidates and keeps the dialog open.
import { Scroll, signal, Text, untracked, View } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { ArtView, Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import * as review from "../../api/libraryReview";
import { MatchEvidence, SoundCandidate } from "./MatchEvidence";
import { LooseFiles } from "./Matching";
import { openInEditor } from "./editor/open";
import { MatchQueue } from "./MatchQueue";
import { SeasonQueue } from "./Numbering";
import { AgeRatings } from "./AgeRatings";
import { SubtitleAccount } from "./SubtitleAccount";
import { Translation } from "./Translation";
import { Field } from "./parts";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import { current as historyEntry, pushView, selectView } from "../../store";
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
import {
  count,
  lookupState,
  lookupStateNames,
  named,
  plural,
  problem,
  retryable,
  when,
} from "./format";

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
        "Chose “" + hit.title + "” for " + untracked(item).title +
          ". The worker fetches its metadata next.",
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
          p.chosen(untracked(item).title + " no longer needs a choice. The list was refreshed.");
          p.close();
        }
      }
    } finally {
      busy.set("");
    }
  }
  return (
    <Modal
      label={"Choose a match for " + p.item.title}
      title={p.item.title}
      eyebrow="Choose a match"
      closeId="close-choose"
      close={p.close}
      width={720}
      tall
    >
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 12 }}>
        <Text style={type.meta}>
          {"Compare each candidate with the local " + named(p.item.kind).toLowerCase() +
            ". Choose the one that matches the file. Provider suggestions expire after 15 minutes."}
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
                borderRadius: radius.button,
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
                    h().musicbrainz ? "MusicBrainz " + h().musicbrainz : (h().id ?? ""),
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
                label={busy() === (h().candidate ?? h().id) ? "Choosing…" : "Choose"}
                disabled={!(h().candidate ?? h().id) || !!busy()}
                press={() => void pick(h())}
              />
            </View>
          )}
        </Each>
        {item().candidates.length
          ? null
          : <Text style={type.meta}>No candidates remain. Close this and retry the lookup.</Text>}
      </Scroll>
    </Modal>
  );
}

function SavedFields(p: {
  data: review.ReviewFields;
  locked: boolean;
  save: (action: review.ReviewAction, value?: string) => void;
}) {
  const data = p.data;
  const year = signal(data.local_year ?? data.date?.slice(0, 4) ?? "");
  const overview = signal(data.local_overview ?? data.overview ?? "");
  const limit = signal(6);
  const source = (s?: string | null) => s ? " · " + named(s) : "";
  return (
    <View style={{ gap: 12 }}>
      <Text style={type.label}>Saved catalog record</Text>
      <Text style={type.body}>
        {(data.title ?? "No catalog title") + source(data.title_source)}
      </Text>
      <Text style={type.meta}>{(data.date ?? "No release date") + source(data.date_source)}</Text>
      <Text style={type.meta}>
        {(data.overview ?? "No description") + source(data.overview_source)}
      </Text>
      <Text style={type.label}>Local overrides</Text>
      <Text style={type.meta}>
        Saved changes stay in place when the catalog updates. Reset to follow the catalog again.
      </Text>
      <Field
        id="review-year"
        label="Release year"
        value={year()}
        change={(v) => year.set(v.trim())}
      />
      <View style={[row, { gap: 8 }]}>
        <Button
          small
          label="Save year"
          disabled={p.locked || !/^[1-9]\d{0,3}$/.test(year()) || year() === data.local_year}
          press={() => p.save("edit_year", year())}
        />
        <Button
          small
          label="Reset year"
          disabled={p.locked || !data.local_year}
          press={() => p.save("reset_year")}
        />
      </View>
      <Field
        id="review-overview"
        label="Description"
        value={overview()}
        change={(v) => overview.set(v)}
      />
      <View style={[row, { gap: 8 }]}>
        <Button
          small
          label="Save description"
          disabled={p.locked || !overview().trim() || overview().trim() === data.local_overview}
          press={() => p.save("edit_overview", overview().trim())}
        />
        <Button
          small
          label="Reset description"
          disabled={p.locked || !data.local_overview}
          press={() => p.save("reset_overview")}
        />
      </View>
      {data.artwork.length || data.pinned.length
        ? <Text style={type.label}>Provider artwork</Text>
        : null}
      <Each of={data.pinned} key={(slot) => slot}>
        {(slot) => (
          <Button
            small
            label={"Reset " + named(slot()).toLowerCase()}
            disabled={p.locked}
            press={() => p.save("reset_artwork", slot())}
          />
        )}
      </Each>
      <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
        <Each of={data.artwork.slice(0, limit())} key={(art) => art.id}>
          {(art) => (
            <View style={{ width: 184, gap: 6 }}>
              <View style={{ width: 184, height: 126 }}>
                <ArtView
                  src={art().preview}
                  fit="contain"
                  radius={radius.button}
                  fallback={art().source}
                />
              </View>
              <Text style={type.meta}>{named(art().source) + source(art().language)}</Text>
              <Button
                small
                label={(art().selected ? "Pinned " : "Pin ") + named(art().slot).toLowerCase()}
                disabled={p.locked || art().selected}
                press={() => p.save("pin_artwork", art().id)}
              />
            </View>
          )}
        </Each>
      </View>
      {data.artwork.length > limit()
        ? <Button small label="More artwork" press={() => limit.set(untracked(limit) + 6)} />
        : null}
    </View>
  );
}

export function ReviewEditor(p: {
  library: string;
  item: review.ReviewRow;
  openParent: (item: review.ReviewRow) => void;
  close: () => void;
  done: (message: string) => void;
  reload: () => void;
}) {
  const item = p.item;
  const title = signal(item.local_title ?? item.title);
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
  const saved = signal<review.ReviewFields | null>(null);
  const match = live(() => review.assessment(item.id));
  async function openParent(id: string) {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    try {
      const page = await review.review(p.library, "all", 0, id);
      const parent = page?.rows.find((x) => x.id === id);
      if (parent) p.openParent(parent);
      else error.set("The parent is no longer available. Refresh the review list.");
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
          ? "The metadata service does not answer. Try again later."
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  async function compare() {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    try {
      const fields = await review.fields(item.id);
      if (fields.version === item.version) saved.set(fields);
      else {
        stale.set(true);
        p.reload();
        error.set("The saved record changed. Close this dialog and review the updated item.");
      }
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const validId = () => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(byId());
  async function apply(
    action: review.ReviewAction | "choose" | "retry" | "refresh",
    value?: string,
  ) {
    if (untracked(locked)) return;
    busy.set(true);
    error.set("");
    try {
      if (action === "choose") {
        const current = await admin.lookup(item.id);
        if (current.state === "needs_selection") choosing.set(current);
        else p.done("This item no longer needs a choice.");
        return;
      }
      if (action === "retry") await admin.retryLookup(item.id);
      else if (action === "refresh") await admin.refreshItem(item.id);
      else await review.decide(p.library, item, action, value);
      p.done(
        ["retry", "refresh", "match", "original", "fingerprint"].includes(action)
          ? "Requested metadata for “" + item.title +
            "”. The current record stays visible during review."
          : "Saved the local decision for “" + item.title + "”.",
      );
    } catch (e) {
      const issue = failure(e);
      if (issue.code === "fingerprint_unavailable") {
        error.set("This song needs a current audio analysis before AcoustID can identify it.");
        return;
      }
      if (issue.kind === "conflict" || issue.kind === "missing") {
        stale.set(true);
        p.reload();
      }
      error.set(
        issue.code === "absolute_positions_required"
          ? "Every episode needs a distinct absolute number. Check the local evidence before switching order."
          : stale()
          ? "This decision is no longer available. Close the dialog and review the refreshed item."
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  // A finished match has nothing to dismiss in everyday use.
  const settled = item.status === "matched";
  const dismiss = () => (
    <Button
      small
      label={item.status === "rejected" ? "Reopen review" : "Dismiss this review"}
      disabled={locked()}
      press={() => void apply(item.status === "rejected" ? "reopen" : "reject")}
    />
  );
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
            label={"Review " + item.title}
            title={item.title}
            eyebrow={named(item.kind) + " · " + named(item.status)}
            width={710}
            closeId="close-review"
            actions={
              <Button
                small
                id="review-edit"
                icon="edit"
                label="Edit the details"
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
              {item.reason && item.reason !== "ready"
                ? <Text style={type.body}>{item.reason_text || problem(item.reason)}</Text>
                : null}
              {error() ? <Notice tone="poor" text={error()} /> : null}
              {item.proposed && !settled
                ? <Text style={type.body}>{"Suggested · " + item.proposed}</Text>
                : null}
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                {item.state === "needs_selection" && item.enabled
                  ? (
                    <Button
                      primary
                      small
                      label="Compare candidates"
                      disabled={locked()}
                      press={() => void apply("choose")}
                    />
                  )
                  : null}
                {item.enabled && item.status === "retryable"
                  ? (
                    <Button
                      small
                      label="Retry"
                      disabled={locked()}
                      press={() => void apply(item.state === "ready" ? "refresh" : "retry")}
                    />
                  )
                  : null}
                {settled ? null : dismiss()}
              </View>
              {!item.enabled
                ? (
                  <Text style={type.meta}>
                    Enable Metadata lookups in library settings to request a match.
                  </Text>
                )
                : null}
              {canMatch
                ? (
                  <View style={{ gap: 10 }}>
                    <View style={[row, { flexWrap: "wrap", gap: 8, alignItems: "flex-end" }]}>
                      <Field
                        id="review-find"
                        label="Find the right title"
                        placeholder="Title or provider ID"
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
                        label="Search"
                        disabled={locked() || !searchTitle().trim()}
                        press={() => void findMatches()}
                      />
                    </View>
                    {found()?.length === 0
                      ? (
                        <Text style={type.meta}>
                          Nothing else found. Try another title or a provider ID.
                        </Text>
                      )
                      : null}
                    <Each of={found() ?? []} key={(hit) => hit.id}>
                      {(hit) => (
                        <View
                          style={[row, {
                            padding: 12,
                            gap: 10,
                            borderRadius: radius.button,
                            backgroundColor: entity() === hit().id ? ink.selected : ink.raised,
                            flexWrap: "wrap",
                          }]}
                        >
                          <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
                            <Text style={type.label}>{hit().title}</Text>
                            <Text style={type.meta}>
                              {[
                                hit().slot
                                  ? "Season " + hit().slot?.replace("/", " · Episode ")
                                  : "",
                                hit().date,
                                hit().id === item.entity_id ? "In use now" : "",
                              ].filter(Boolean).join(" · ")}
                            </Text>
                            {hit().already_linked && hit().id !== item.entity_id
                              ? <Badge label="Already in this library" tone="fair" />
                              : null}
                          </View>
                          {/* A title that another item has asks once more. */}
                          <Button
                            small
                            id={"review-use-" + hit().id}
                            label={entity() === hit().id ? "Use it anyway" : "Use this"}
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
                          {"Another item in this library already uses “" + selected()!.title +
                            "”. Both would show the same title."}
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
                      Heya Metadata sends the fingerprint and duration to AcoustID when it has no
                      cached result. Your audio stays on this server. Review matches before saving.
                    </Text>
                    <Button
                      small
                      label="Identify with AcoustID"
                      disabled={locked()}
                      press={() => void apply("fingerprint")}
                    />
                  </View>
                )
                : null}
              {!item.has_lookup && !canIdentify() && match.data()?.review_id === item.id
                ? (
                  <Text style={type.meta}>
                    Check the parent match and local evidence first. A lookup needs an eligible item
                    or parent.
                  </Text>
                )
                : null}
              {item.duplicates.length
                ? (
                  <View style={{ gap: 6 }}>
                    <Text style={type.label}>Possible duplicates</Text>
                    <Text style={type.meta}>{item.duplicates.join("\n")}</Text>
                    <Text style={type.meta}>
                      Compare the local IDs. The records, matches and saved positions stay separate.
                    </Text>
                  </View>
                )
                : null}
              <Pending live={match} id="match-evidence" what="the match evidence" />
              {match.data()
                ? <MatchEvidence data={match.data()!} locked={locked()} openParent={openParent} />
                : null}
              <View style={row}>
                <Button
                  small
                  quiet
                  id="review-advanced"
                  label={advanced() ? "Hide advanced" : "Advanced"}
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
                            label={item.entity_id ? "Replacement catalog ID" : "Catalog ID"}
                            value={byId()}
                            change={(v) => byId.set(v.trim())}
                            hint="The ID of a record in Heya Metadata."
                          />
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Button
                              small
                              label="Use this ID"
                              disabled={locked() || !validId() || byId() === item.entity_id}
                              press={() => void apply("match", byId())}
                            />
                            {item.has_lookup
                              ? (
                                <Button
                                  small
                                  label="Look it up again from its files"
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
                            {"Episode matching · " +
                              (item.absolute_order ? "Absolute order" : "Season order")}
                          </Text>
                          <Text style={type.meta}>
                            Only unmatched episodes change order. Absolute order needs a unique
                            number for every episode and a published placement.
                          </Text>
                          <Button
                            small
                            label={item.absolute_order ? "Use season order" : "Use absolute order"}
                            disabled={locked()}
                            press={() => void apply(item.absolute_order ? "season" : "absolute")}
                          />
                        </View>
                      )
                      : null}
                    {item.has_lookup || canAssign
                      ? (
                        <View style={{ gap: 8 }}>
                          <Field
                            id="review-title"
                            label="Local display title"
                            value={title()}
                            change={(v) => title.set(v)}
                            hint="Only this server uses the override. Reset restores the catalog or scanned title."
                          />
                          <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                            <Button
                              small
                              primary
                              label="Save title"
                              disabled={locked() || !title().trim() ||
                                title().trim() === item.local_title || title().length > 256}
                              press={() => void apply("edit_title", title().trim())}
                            />
                            <Button
                              small
                              label="Reset title"
                              disabled={locked() || !item.local_title}
                              press={() => void apply("reset_title")}
                            />
                          </View>
                        </View>
                      )
                      : null}
                    {canAssign
                      ? saved()
                        ? (
                          <SavedFields
                            data={saved()!}
                            locked={locked()}
                            save={(a, v) => void apply(a, v)}
                          />
                        )
                        : (
                          <View style={row}>
                            <Button
                              small
                              label="Compare fields and artwork"
                              disabled={locked()}
                              press={() => void compare()}
                            />
                          </View>
                        )
                      : null}
                    <Text style={type.meta}>
                      {"Local evidence · " + (item.evidence || item.title)}
                    </Text>
                    <Text style={type.meta}>{"Item ID · " + item.id}</Text>
                    {item.entity_id
                      ? <Text style={type.meta}>{"Current catalog ID · " + item.entity_id}</Text>
                      : null}
                    {item.sidecars.length
                      ? (
                        <Text style={type.meta}>
                          {"Sidecar evidence\n" + item.sidecars.join("\n")}
                        </Text>
                      )
                      : null}
                    {item.latest
                      ? (
                        <Text style={type.meta}>
                          {"Last operation · " + item.latest + " · " + when(item.occurred_at)}
                        </Text>
                      )
                      : null}
                    {settled ? <View style={row}>{dismiss()}</View> : null}
                  </View>
                )
                : null}
              {busy() ? <Text style={type.meta}>Working…</Text> : null}
            </Scroll>
          </Modal>
        )}
    </>
  );
}

const scopes = [
  { id: "attention", label: "Needs attention" },
  { id: "missing", label: "Missing metadata" },
  { id: "ambiguous", label: "Ambiguous matches" },
  { id: "expired", label: "Expired requests" },
  { id: "conflicts", label: "Conflicting evidence" },
  { id: "duplicates", label: "Possible duplicates" },
  { id: "seasons", label: "Season order" },
  ...["pending", "matched", "rejected", "retryable", "blocked", "all"].map((id) => ({
    id,
    label: named(id),
  })),
];

export function LibraryReview(p: { library: string; changed?: () => void }) {
  const route = untracked(historyEntry);
  const key = "review-scope:" + p.library;
  const scope = () => route.views?.[key] ?? "attention";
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
    return { filter, start, q, page: await review.review(p.library, filter, start, q) };
  });
  const data = () =>
    page.data()?.filter === scope() && page.data()?.start === offset() && page.data()?.q === query()
      ? page.data()?.page
      : undefined;
  const counts = () => data()?.counts;
  const total = () => counts()?.total ?? 0;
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
      title="All matches"
      extra={<Button small label="Refresh" icon="restart" press={reload} />}
    >
      <View style={[row, { flexWrap: "wrap", gap: 10, alignItems: "flex-end" }]}>
        <Field
          id="review-search"
          label="Find in this list"
          placeholder="Title, series, artist or local item ID"
          value={draft()}
          change={(value) => draft.set(value)}
          submit={() => search(draft())}
        />
        <Button label="Search" icon="search" press={() => search(draft())} />
        {draft() || query() ? <Button label="Clear" press={() => search("")} /> : null}
      </View>
      <Pending live={page} id="review" what="the review queue" />
      <Freshness live={page} id="review" />
      {result.view("review-result")}
      {data() === null || data()?.counts === null
        ? (
          <Text style={type.meta}>
            This server supports the lookup list. Match review requires the library review
            migration.
          </Text>
        )
        : null}
      {counts()
        ? (
          <Ledger
            cells={[
              { label: "Pending", value: count(counts()!.pending) },
              { label: "Matched", value: count(counts()!.matched) },
              { label: "Rejected", value: count(counts()!.rejected) },
              { label: "Retryable", value: count(counts()!.retryable) },
              { label: "Blocked", value: count(counts()!.blocked) },
            ]}
          />
        )
        : null}
      {data() !== null && data()?.counts !== null
        ? (
          <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
            <Pick
              id="review-scope"
              label="Show"
              value={scope()}
              items={scopes}
              choose={(v) => selectView(key, v, "attention", "review-scope")}
            />
            <Text style={type.meta}>{counts() ? plural(total(), "item") : "Loading…"}</Text>
            <Button
              small
              label="Previous"
              disabled={!offset()}
              press={() => go(offset() - review.pageSize)}
            />
            <Button
              small
              label="Next"
              disabled={offset() + review.pageSize >= total()}
              press={() => go(offset() + review.pageSize)}
            />
          </View>
        )
        : null}
      {counts()
        ? (
          <Table
            id="review-table"
            rows={data()!.rows}
            keyOf={(item) => item.id}
            empty="No items on this page."
            actionsWidth={98}
            columns={[
              {
                label: "Local item",
                flex: 1.6,
                text: (x) =>
                  [x.context, x.title, x.year, named(x.kind)].filter(Boolean).join(" · "),
              },
              { label: "Status", flex: 1, text: (x) => named(x.status) },
              { label: "Reason", flex: 1.4, text: (x) => x.reason_text || problem(x.reason) },
              { label: "Proposed identity", flex: 1.3, text: (x) => x.proposed || "—" },
              {
                label: "Last operation",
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
                label="Review"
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

export function MetadataPanel() {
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
    const requested = filter();
    const page = await admin.lookups({ ...requested, offset: 0, limit: 50 });
    if (requested.library_id !== filter().library_id || requested.state !== filter().state) {
      return [];
    }
    extra.set([]);
    more.set(page.length === 50);
    return page;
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
          ? "Queued " + plural(result.queued, "metadata check") + "."
          : "No new checks needed. The worker keeps any pending requests.",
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
      say.say(item.title + " is queued for a new lookup with its original evidence.");
    } catch (e) {
      say.say(describe(e), failure(e).kind === "conflict" ? "fair" : "poor");
    } finally {
      working.set("");
      void first.refresh();
    }
  }
  // The whole server's lookups; the list below holds one page of one state.
  const overview = live(admin.overview, () => 60_000);
  const totals = () => {
    const counts = overview.data()?.metadata.lookup_counts;
    const total = (...states: string[]) =>
      states.reduce((n, state) => n + (counts?.[state] ?? 0), 0);
    const cell = (label: string, n: number, color?: string) => ({
      label,
      value: counts ? count(n) : "–",
      color: n ? color : undefined,
    });
    return [
      cell("Matched", total("ready")),
      cell("Needs a choice", total("needs_review", "needs_selection"), ink.fair),
      cell("No match", total("no_match")),
      cell("Failed", total("failed"), ink.poor),
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <Panel wide>
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          <Pick
            id="lookup-library"
            label="Library"
            value={library()}
            items={[
              { id: "", label: "All libraries" },
              ...(libraries.data() ?? []).map((l) => ({ id: l.id, label: l.name })),
            ]}
            choose={(v) => selectView("lookup-library", v, "", "lookup-library")}
          />
          {library() ? null : (
            <Text style={[type.meta, { flexShrink: 1 }]}>
              Choose one library to place files by hand and to see every match.
            </Text>
          )}
        </View>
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
                title="Place files by hand"
                about="Say which title a file belongs to."
              >
                <LooseFiles
                  library={id()}
                  kind={libraryKind(id())}
                  changed={() => void first.refresh()}
                />
              </Fold>
              <Fold
                id="every-match"
                title="All matches"
                about="Every item of this library with its state, also the ones without a match."
              >
                <LibraryReview library={id()} changed={() => void first.refresh()} />
              </Fold>
            </>
          )}
        </Each>
        <Each
          of={library() ? [] : (libraries.data() ?? []).filter((l) => l.enrich)}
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
        {library() ? null : (
          <>
            <Pending live={overview} id="lookup-counts" what="the lookup counts" />
            <Ledger cells={totals()} />
          </>
        )}
      </Panel>
      <Panel wide>
        {library() ? null : (
          <>
            <Fold
              id="fold-age-ratings"
              title="Age ratings"
              about="The country whose age ratings titles show."
            >
              <AgeRatings />
            </Fold>
            <Fold
              id="fold-subtitles"
              title="Subtitle account"
              about="The OpenSubtitles account that downloads subtitles."
            >
              <SubtitleAccount />
            </Fold>
            <Fold
              id="fold-translation"
              title="Lyrics translation"
              about="The services that translate lyrics, their keys and limits."
            >
              <Translation />
            </Fold>
          </>
        )}
        <Fold
          id="fold-lookups"
          title="Metadata lookups"
          about="Every request for details with its state, and a retry for failed ones."
          open={!!page.views?.["lookup-state"]}
        >
          {say.view("metadata-outcome")}
          <Part
            id="lookups"
            title="Metadata lookups"
            extra={
              <Button
                small
                id="lookups-refresh"
                icon="restart"
                label="Reload list"
                press={() => void first.refresh()}
              />
            }
          >
            <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
              <Choices
                id="lookup-state"
                items={[
                  { id: "", label: "All" },
                  ...lookupStateNames.map((s) => ({ id: s, label: lookupState(s)[0] })),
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
                    label="Recheck library"
                    disabled={!!working()}
                    press={() => void refresh()}
                  />
                  <Text style={type.meta}>
                    Check all matched records in this library. Keep current matches and local edits.
                  </Text>
                </View>
              )
              : null}
            <Pending live={first} id="lookups" what="metadata lookups" />
            <Freshness live={first} id="lookups" />
            {first.data()
              ? (
                <Table
                  id="lookup-table"
                  long
                  rows={rows()}
                  keyOf={(x) => x.id}
                  empty="No item matches these filters."
                  emptyAction={state() || library()
                    ? (
                      <Button
                        small
                        id="lookups-clear-filters"
                        label="Show all lookups"
                        press={() =>
                          pushView(page, {
                            views: { ...page.views, "lookup-state": "", "lookup-library": "" },
                          }, "lookup-state-")}
                      />
                    )
                    : undefined}
                  actionsWidth={204}
                  columns={[
                    { label: "Item", flex: 1.6, text: (x) => x.title },
                    { label: "Kind", flex: 0.7, text: (x) => named(x.kind) },
                    {
                      label: "Library",
                      flex: 0.9,
                      text: (x) => libraryName(x.library_id) + (x.enabled ? "" : " · lookups off"),
                    },
                    {
                      label: "State",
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
                      label: "Details",
                      flex: 1.3,
                      text: (x) =>
                        [
                          x.attempts ? plural(x.attempts, "attempt") : "",
                          x.error_code ? problem(x.error_code) : "",
                          x.refresh_error
                            ? problem(x.refresh_error)
                            : x.refresh_pending
                            ? "Check pending"
                            : x.checked_at
                            ? "Checked " + when(x.checked_at)
                            : "",
                          x.due ? "Due " + when(x.due) : "",
                          x.state === "needs_selection"
                            ? plural(x.candidates.length, "candidate")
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
                            label="Choose"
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
                            label={x.refresh_pending ? "Pending" : "Recheck"}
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
                            label={working() === x.id ? "…" : "Retry"}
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
              Lookups need Metadata lookups on in the library's settings. Retry resubmits the
              original evidence of a failed, unmatched or removed item.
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
    </View>
  );
}

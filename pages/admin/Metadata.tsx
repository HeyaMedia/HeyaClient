// Administration › Metadata: item lookups by state and library, a retry for
// failed or unmatched items, and a choice among candidates. A stale choice
// (HTTP 409) refreshes the candidates and keeps the dialog open.
import { Scroll, Text, View, signal, untracked } from "nsh";
import { ink, radius, row, type } from "../../theme";
import { Button } from "../../components/Controls";
import { Ledger } from "../../components/Details";
import { Modal } from "../../components/Modal";
import * as admin from "../../api/admin";
import * as review from "../../api/libraryReview";
import { Field } from "./parts";
import { describe, failure } from "../../api/client";
import { live } from "../../api/live";
import type { Hit, Lookup } from "../../api/types";
import { Badge, Choices, Freshness, More, Notice, Panel, Part, Pending, Pick, Table, outcome } from "./parts";
import { count, lookupState, lookupStateNames, named, plural, problem, retryable, when } from "./format";

function Choose(p: { item: Lookup; close: () => void; chosen: (text: string) => void; reload: () => Promise<Lookup | undefined> }) {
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
      p.chosen("Chose “" + hit.title + "” for " + untracked(item).title + ". The worker fetches its metadata next.");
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
    <Modal label={"Choose a match for " + p.item.title} title={p.item.title} eyebrow="Choose a match" closeId="close-choose" close={p.close} width={720} tall>
      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 12 }}>
        <Text style={type.meta}>
          {"The metadata service found several candidates for this " + named(p.item.kind).toLowerCase() + ". Choose the one that matches the file. Provider suggestions expire after 15 minutes."}
        </Text>
        {error() ? <Notice id="choose-error" tone="poor" text={error()} /> : null}
        <Each of={item().candidates} key={(h) => h.candidate ?? h.id ?? h.musicbrainz ?? "unavailable"}>
          {(h, i) => (
            <View style={[row, { gap: 12, padding: 12, borderRadius: radius.button, backgroundColor: ink.raised, flexWrap: "wrap" }]}>
              <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                <Text style={[type.title, { fontSize: 14 }]}>{h().title}</Text>
                <Text style={[type.meta, { fontSize: 12 }]}>
                  {[named(h().kind), h().date ?? "", h().musicbrainz ? "MusicBrainz " + h().musicbrainz!.slice(0, 8) : ""].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Button
                small
                primary={i() === 0}
                id={"choose-" + i()}
                label={busy() === (h().candidate ?? h().id) ? "Choosing…" : "Choose"}
                disabled={!(h().candidate ?? h().id) || !!busy()}
                press={() => void pick(h())}
              />
            </View>
          )}
        </Each>
        {item().candidates.length ? null : <Text style={type.meta}>No candidates remain. Close this and retry the lookup.</Text>}
      </Scroll>
    </Modal>
  );
}

function ReviewEditor(p: {
  library: string;
  item: review.ReviewRow;
  close: () => void;
  done: (message: string) => void;
  reload: () => void;
}) {
  const item = p.item;
  const title = signal(item.local_title ?? item.title);
  const entity = signal("");
  const error = signal("");
  const busy = signal(false);
  const stale = signal(false);
  const choosing = signal<Lookup | null>(null);
  const locked = () => busy() || stale();
  const canMatch = item.enabled && item.has_lookup && !["queued", "pending"].includes(item.state ?? "") && item.reason !== "replacement_pending";
  const validId = () => /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(entity().trim());
  async function apply(action: review.ReviewAction | "choose" | "retry" | "refresh", value?: string) {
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
      p.done(["retry", "refresh", "match", "original"].includes(action)
        ? "Requested metadata for “" + item.title + "”. The current record stays visible during review."
        : "Saved the local decision for “" + item.title + "”.");
    } catch (e) {
      const issue = failure(e);
      if (issue.kind === "conflict" || issue.kind === "missing") {
        stale.set(true);
        p.reload();
      }
      error.set(issue.code === "absolute_positions_required"
        ? "Every episode needs a distinct absolute number. Check the local evidence before switching order."
        : stale() ? "This decision is no longer available. Close the dialog and review the refreshed item." : describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <>
      {choosing() ? (
        <Choose item={choosing()!} close={() => choosing.set(null)} chosen={p.done} reload={() => admin.lookup(item.id)} />
      ) : (
        <Modal form tall label={"Review " + item.title} title={item.title} eyebrow={named(item.kind) + " · " + named(item.status)}
          width={710} closeId="close-review" close={() => { if (!untracked(busy)) p.close(); }}>
          <Scroll style={{ flex: 1 }} contentStyle={{ padding: 20, gap: 16 }}>
            <Text style={type.body}>{problem(item.reason)}</Text>
            <Text style={type.meta}>{"Local evidence · " + (item.evidence || item.title)}</Text>
            <Text style={type.meta}>{"Item ID · " + item.id}</Text>
            {item.entity_id ? <Text style={type.meta}>{"Current catalog ID · " + item.entity_id}</Text> : null}
            {item.proposed ? <Text style={type.body}>{"Proposed identity · " + item.proposed}</Text> : null}
            {item.sidecars.length ? <Text style={type.meta}>{"Sidecar evidence\n" + item.sidecars.join("\n")}</Text> : null}
            {item.duplicates.length ? (
              <View style={{ gap: 6 }}>
                <Text style={type.label}>Possible duplicates</Text>
                <Text style={type.meta}>{item.duplicates.join("\n")}</Text>
                <Text style={type.meta}>Compare the local IDs. The records, matches and saved positions stay separate.</Text>
              </View>
            ) : null}
            {item.latest ? <Text style={type.meta}>{"Last operation · " + item.latest + " · " + when(item.occurred_at)}</Text> : null}
            {error() ? <Notice tone="poor" text={error()} /> : null}
            <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
              {item.state === "needs_selection" && item.enabled ? (
                <Button primary small label="Compare candidates" disabled={locked()} press={() => void apply("choose")} />
              ) : null}
              {item.enabled && item.status === "retryable" ? (
                <Button small label="Retry" disabled={locked()} press={() => void apply(item.state === "ready" ? "refresh" : "retry")} />
              ) : null}
              <Button small label={item.status === "rejected" ? "Reopen review" : "Dismiss this review"} disabled={locked()}
                press={() => void apply(item.status === "rejected" ? "reopen" : "reject")} />
            </View>
            {!item.enabled ? <Text style={type.meta}>Enable Metadata lookups in library settings to request a match.</Text> : null}
            {!item.has_lookup ? <Text style={type.meta}>Check the parent match and local evidence first. A lookup needs an eligible item or parent.</Text> : null}
            {canMatch ? (
              <View style={{ gap: 10 }}>
                <Field id="review-entity" label="Replacement catalog ID" value={entity()} change={(v) => entity.set(v.trim())}
                  hint="Enter the Heya Metadata UUID of the correct record. The worker checks it before changing the match." />
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Button small label="Request new match" disabled={locked() || !validId() || entity() === item.entity_id} press={() => void apply("match", entity())} />
                  <Button small label="Search with original evidence" disabled={locked()} press={() => void apply("original")} />
                </View>
              </View>
            ) : null}
            {item.kind === "season" && item.number != null ? (
              <View style={{ gap: 8 }}>
                <Text style={type.label}>{"Episode matching · " + (item.absolute_order ? "Absolute order" : "Season order")}</Text>
                <Text style={type.meta}>Only unmatched episodes change order. Absolute order needs a unique number for every episode and a published placement.</Text>
                <Button small label={item.absolute_order ? "Use season order" : "Use absolute order"} disabled={locked()}
                  press={() => void apply(item.absolute_order ? "season" : "absolute")} />
              </View>
            ) : null}
            {item.has_lookup ? (
              <View style={{ gap: 8 }}>
                <Field id="review-title" label="Local display title" value={title()} change={(v) => title.set(v)} hint="Only this server uses the override. Reset restores the catalog or scanned title." />
                <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                  <Button small primary label="Save title" disabled={locked() || !title().trim() || title().trim() === item.local_title || title().length > 256}
                    press={() => void apply("edit_title", title().trim())} />
                  <Button small label="Reset title" disabled={locked() || !item.local_title} press={() => void apply("reset_title")} />
                </View>
              </View>
            ) : null}
            {busy() ? <Text style={type.meta}>Saving…</Text> : null}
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
  ...["pending", "matched", "rejected", "retryable", "blocked", "all"].map((id) => ({ id, label: named(id) })),
];

export function LibraryReview(p: { library: string; changed?: () => void }) {
  const scope = signal("attention");
  const offset = signal(0);
  const current = signal<review.ReviewRow | null>(null);
  const result = outcome();
  const page = live(async () => {
    const filter = untracked(scope);
    const start = untracked(offset);
    return { filter, start, page: await review.review(p.library, filter, start) };
  });
  const data = () => page.data()?.filter === scope() && page.data()?.start === offset() ? page.data()?.page : undefined;
  const counts = () => data()?.counts;
  const total = () => counts()?.total ?? 0;
  function go(start: number, filter: string) {
    offset.set(Math.max(0, start));
    scope.set(filter);
    void page.refresh();
  }
  function reload() {
    void page.refresh();
    p.changed?.();
  }
  return (
    <Part id="library-review" title="Match review" extra={<Button small label="Refresh" icon="restart" press={reload} />}>
      <Pending live={page} id="review" what="the review queue" />
      <Freshness live={page} id="review" />
      {result.view("review-result")}
      {data() === null || data()?.counts === null ? (
        <Text style={type.meta}>This server supports the lookup list. Match review requires the library review migration.</Text>
      ) : null}
      {counts() ? (
        <Ledger cells={[
          { label: "Pending", value: count(counts()!.pending) },
          { label: "Matched", value: count(counts()!.matched) },
          { label: "Rejected", value: count(counts()!.rejected) },
          { label: "Retryable", value: count(counts()!.retryable) },
          { label: "Blocked", value: count(counts()!.blocked) },
        ]} />
      ) : null}
      {data() !== null && data()?.counts !== null ? (
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Pick id="review-scope" label="Show" value={scope()} items={scopes} choose={(v) => go(0, v)} />
          <Text style={type.meta}>{counts() ? plural(total(), "item") : "Loading…"}</Text>
          <Button small label="Previous" disabled={!offset()} press={() => go(offset() - review.pageSize, scope())} />
          <Button small label="Next" disabled={offset() + review.pageSize >= total()} press={() => go(offset() + review.pageSize, scope())} />
        </View>
      ) : null}
      {counts() ? (
        <Table id="review-table" rows={data()!.rows} keyOf={(item) => item.id} empty="No items on this page." actionsWidth={98}
          columns={[
            { label: "Local item", flex: 1.6, text: (x) => [x.title, x.year, named(x.kind)].filter(Boolean).join(" · ") },
            { label: "Status", flex: 1, text: (x) => named(x.status) },
            { label: "Reason", flex: 1.4, text: (x) => problem(x.reason) },
            { label: "Proposed identity", flex: 1.3, text: (x) => x.proposed || "—" },
            { label: "Last operation", flex: 1.2, text: (x) => x.latest ? problem(x.latest.replace("metadata.", "")) + " · " + when(x.occurred_at) : "—" },
          ]}
          actions={(x) => <Button small label="Review" id={"review-" + x.id} press={() => current.set(x)} />}
        />
      ) : null}
      {current() ? (
        <ReviewEditor library={p.library} item={current()!} close={() => current.set(null)} reload={reload}
          done={(text) => { current.set(null); result.say(text); reload(); }} />
      ) : null}
    </Part>
  );
}

export function MetadataPanel() {
  const say = outcome();
  const state = signal("needs_selection");
  const library = signal("");
  const extra = signal<Lookup[]>([]);
  const more = signal(true);
  const paging = signal(false);
  const working = signal("");
  const choosing = signal<Lookup | null>(null);
  const libraries = live(admin.libraries);
  const filter = () => ({ state: untracked(state) || undefined, library_id: untracked(library) || undefined });
  const first = live(async () => {
    const requested = filter();
    const page = await admin.lookups({ ...requested, offset: 0, limit: 50 });
    if (requested.library_id !== filter().library_id || requested.state !== filter().state) return [];
    extra.set([]);
    more.set(page.length === 50);
    return page;
  });
  const rows = () => [...(first.data() ?? []), ...extra()].filter((item) =>
    (!library() || item.library_id === library()) && (!state() || item.state === state() || state() === "blocked"));
  const libraryName = (id: string) => libraries.data()?.find((l) => l.id === id)?.name ?? "";
  async function earlier() {
    paging.set(true);
    try {
      const requested = filter();
      const page = await admin.lookups({ ...requested, offset: untracked(rows).length, limit: 50 });
      if (requested.library_id !== filter().library_id || requested.state !== filter().state) return;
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
      say.say(result.queued ? "Queued " + plural(result.queued, "metadata check") + "." : "No new checks needed. The worker keeps any pending requests.");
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
  const totals = () => {
    const list = rows();
    const choices = list.filter((x) => x.state === "needs_selection").length;
    const failed = list.filter((x) => x.state === "failed").length;
    const matched = list.filter((x) => x.state === "ready").length;
    return [
      { label: "Loaded items", value: count(list.length) },
      { label: "Needs a choice", value: count(choices), color: choices ? ink.fair : undefined },
      { label: "Failed", value: count(failed), color: failed ? ink.poor : undefined },
      { label: "Matched", value: count(matched) },
    ];
  };
  return (
    <View style={{ gap: 26 }}>
      <Panel wide>
        <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
          <Pick id="lookup-library" label="Library" value={library()}
            items={[{ id: "", label: "All libraries" }, ...(libraries.data() ?? []).map((l) => ({ id: l.id, label: l.name }))]}
            choose={(v) => { library.set(v); void first.refresh(); }} />
          {library() ? null : <Text style={type.meta}>Select one library to compare matches, edit titles and review duplicates.</Text>}
        </View>
        <Each of={library() ? [library()] : []} key={(id) => id}>
          {(id) => <LibraryReview library={id()} changed={() => void first.refresh()} />}
        </Each>
        {library() ? null : <Ledger cells={totals()} />}
      </Panel>
      <Panel wide>
        {say.view("metadata-outcome")}
        <Part id="lookups" title="Metadata lookups" extra={<Button small id="lookups-refresh" icon="restart" label="Reload list" press={() => void first.refresh()} />}>
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Choices
            id="lookup-state"
            items={[{ id: "", label: "All" }, ...lookupStateNames.map((s) => ({ id: s, label: lookupState(s)[0] }))]}
            value={state()}
            choose={(v) => {
              state.set(v);
              void first.refresh();
            }}
          />

        </View>
        {library() && libraries.data()?.some((l) => l.id === library() && l.enrich) ? (
          <View style={[row, { flexWrap: "wrap", gap: 12 }]}>
            <Button small id="recheck-library" icon="restart" label="Recheck library" disabled={!!working()} press={() => void refresh()} />
            <Text style={type.meta}>Check all matched records in this library. Keep current matches and local edits.</Text>
          </View>
        ) : null}
        <Pending live={first} id="lookups" what="metadata lookups" />
        <Freshness live={first} id="lookups" />
        {first.data() ? (
          <Table
            id="lookup-table"
            long
            rows={rows()}
            keyOf={(x) => x.id}
            empty="No item matches these filters."
            emptyAction={
              state() || library() ? (
                <Button
                  small
                  id="lookups-clear-filters"
                  label="Show all lookups"
                  press={() => {
                    state.set("");
                    library.set("");
                    void first.refresh();
                  }}
                />
              ) : undefined
            }
            actionsWidth={204}
            columns={[
              { label: "Item", flex: 1.6, text: (x) => x.title },
              { label: "Kind", flex: 0.7, text: (x) => named(x.kind) },
              { label: "Library", flex: 0.9, text: (x) => libraryName(x.library_id) + (x.enabled ? "" : " · lookups off") },
              { label: "State", flex: 1.2, cell: (x) => <Badge id={"lookup-state-" + x.id} label={lookupState(x.state)[0]} tone={lookupState(x.state)[1]} /> },
              {
                label: "Details",
                flex: 1.3,
                text: (x) =>
                  [
                    x.attempts ? plural(x.attempts, "attempt") : "",
                    x.error_code ? problem(x.error_code) : "",
                    x.refresh_error ? problem(x.refresh_error) : x.refresh_pending ? "Check pending" : x.checked_at ? "Checked " + when(x.checked_at) : "",
                    x.due ? "Due " + when(x.due) : "",
                    x.state === "needs_selection" ? plural(x.candidates.length, "candidate") : "",
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—",
              },
            ]}
            actions={(x) => (
              <View style={[row, { gap: 8 }]}>
                {x.state === "needs_selection" ? (
                  <Button small primary id={"choose-match-" + x.id} label="Choose" disabled={!x.enabled} press={() => choosing.set(x)} />
                ) : null}
                {x.state === "ready" ? (
                  <Button small id={"recheck-" + x.id} icon="restart" label={x.refresh_pending ? "Pending" : "Recheck"}
                    disabled={!x.enabled || x.refresh_pending || !!working()} press={() => void refresh(x)} />
                ) : null}
                {retryable(x.state) ? (
                  <Button
                    small
                    id={"retry-lookup-" + x.id}
                    icon="restart"
                    label={working() === x.id ? "…" : "Retry"}
                    disabled={!x.enabled || !!working()}
                    press={() => void retry(x)}
                  />
                ) : null}
              </View>
            )}
          />
        ) : null}
        {rows().length ? <More id="lookups-more" more={more()} busy={paging()} press={() => void earlier()} /> : null}
        <Text style={[type.meta, { fontSize: 12 }]}>
          Lookups need Metadata lookups on in the library's settings. Retry resubmits the original evidence of a failed, unmatched or removed item.
        </Text>
      </Part>
      {choosing() ? (
        <Choose
          item={choosing()!}
          close={() => choosing.set(null)}
          chosen={(text) => {
            say.say(text);
            void first.refresh();
          }}
          reload={() => reload(untracked(choosing)!.id)}
        />
        ) : null}
      </Panel>
    </View>
  );
}

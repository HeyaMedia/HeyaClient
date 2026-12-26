// The page of a smart list's rules: what to pick on top, the titles found now below.
import { cleanup, computed, effect, List, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t, tx } from "../i18n";
import { Path } from "../components/Path";
import { softEnds } from "../components/Layout";
import { useBrowseList } from "../api/browseList";
import {
  createSmartList,
  ensureLists,
  findList,
  listsStatus,
  type NamedList,
  setListRules,
} from "../api/lists";
import { loadFacets } from "../api/facets";
import type { FilterField, LibraryQuery, QuickFilter, SortField } from "../api/libraryQuery";
import { request } from "../api/client";
import { smartQuery, type SmartRules } from "../api/smart";
import { ListEnd, PageStatus } from "../components/BrowseControls";
import { TitleCard } from "../components/Cards";
import { Button, Empty } from "../components/Controls";
import {
  blank,
  changePage,
  type Draft,
  fieldOf,
  pageOf,
  Pick,
  RuleBuilder,
  type RuleKit,
  type RulePage,
  rulesOf,
  type RuleSort,
} from "../components/RuleEditor";
import { notify } from "../components/Toast";
import { current, openSection } from "../store";
import { columns, compact, gap, ink, inset, row, tileWidth, type } from "../theme";
import { ListFormModal, listPath, listRoom } from "./Lists";

/** The area of My list that edits a smart list. Without an ID it makes one. */
export const smartListArea = "smart:";

const unwatched = () => ({ id: "unwatched", label: t("Unwatched") });
const kit = (): RuleKit => ({
  noun: "titles",
  fields: [
    { id: "genre", label: t("Genre"), kind: "facet", is: t("is"), not: t("is not") },
    {
      id: "watched",
      label: t("Watched"),
      kind: "choices",
      is: t("is"),
      not: t("is not"),
      choices: [
        { id: "unwatched", label: t("Unwatched") },
        { id: "in_progress", label: t("In progress") },
        { id: "watched", label: t("Watched") },
      ],
    },
    {
      id: "resolution",
      label: t("Resolution"),
      kind: "choices",
      is: t("is"),
      not: t("is not"),
      choices: [
        { id: "2160p", label: "4K" },
        { id: "1080p", label: "1080p" },
        { id: "720p", label: "720p" },
        { id: "sd", label: "SD" },
      ],
    },
    {
      id: "hdr",
      label: t("HDR"),
      kind: "choices",
      is: t("is"),
      not: t("is not"),
      choices: [
        { id: "hdr", label: t("Any HDR") },
        { id: "dolby_vision", label: "Dolby Vision" },
        { id: "hdr10_plus", label: "HDR10+" },
        { id: "hdr10", label: "HDR10" },
        { id: "hlg", label: "HLG" },
        { id: "sdr", label: t("SDR") },
      ],
    },
    {
      id: "rating",
      label: t("Rating (0–100)"),
      kind: "range",
      is: t("between"),
      not: t("not between"),
    },
    { id: "year", label: t("Year"), kind: "range", is: t("between"), not: t("not between") },
    {
      id: "length",
      label: t("Movie minutes"),
      kind: "range",
      is: t("between"),
      not: t("not between"),
    },
    {
      id: "added",
      label: t("Added"),
      kind: "days",
      is: t("in the last"),
      not: t("not in the last"),
    },
    {
      id: "played",
      label: t("Last watched"),
      kind: "days",
      is: t("in the last"),
      not: t("not in the last"),
    },
    { id: "person", label: t("Person"), kind: "person", is: t("is"), not: t("is not") },
    { id: "director", label: t("Director"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "actor", label: t("Actor"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "saved", label: t("In My list"), kind: "flag", is: t("yes"), not: t("no") },
    {
      id: "audio_language",
      label: t("Audio language"),
      kind: "facet",
      is: t("has"),
      not: t("does not have"),
    },
    {
      id: "subtitle_language",
      label: t("Subtitle language"),
      kind: "facet",
      is: t("has"),
      not: t("does not have"),
    },
    {
      id: "keyword",
      label: t("Keyword"),
      kind: "text",
      is: t("is"),
      not: t("is not"),
      hint: "time travel",
    },
    {
      id: "text",
      label: t("Title"),
      kind: "text",
      is: t("contains"),
      not: t("does not contain"),
      hint: t("Star"),
    },
    {
      id: "content_rating",
      label: t("Content rating"),
      kind: "facet",
      is: t("is"),
      not: t("is not"),
    },
    { id: "status", label: t("Series status"), kind: "facet", is: t("is"), not: t("is not") },
    {
      id: "network",
      label: tx("a TV channel", "Network"),
      kind: "facet",
      is: t("is"),
      not: t("is not"),
    },
    { id: "studio", label: t("Studio"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "collection", label: t("Collection"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "country", label: t("Country"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "decade", label: t("Decade"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "writer", label: t("Writer"), kind: "facet", is: t("is"), not: t("is not") },
    { id: "producer", label: t("Producer"), kind: "facet", is: t("is"), not: t("is not") },
    {
      id: "video_codec",
      label: t("Video format"),
      kind: "facet",
      is: t("has"),
      not: t("does not have"),
    },
    {
      id: "audio_codec",
      label: t("Audio format"),
      kind: "facet",
      is: t("has"),
      not: t("does not have"),
    },
  ],
  sorts: [
    { id: "added", label: t("Newest in the library") },
    { id: "rating", label: t("Highest rated") },
    { id: "year", label: t("Newest release") },
    { id: "title", label: t("Title") },
    { id: "played", label: t("Last watched") },
    { id: "length", label: t("Longest") },
    { id: "random", label: t("New order daily") },
  ],
  limits: [0, 25, 50, 100, 200, 500],
  starters: [
    {
      id: "unwatched-4k",
      label: t("Unwatched in 4K"),
      make: () => ({
        rules: [
          blank("watched", { values: [unwatched()] }),
          blank("resolution", { values: [{ id: "2160p", label: "4K" }] }),
        ],
        sort: "rating",
      }),
    },
    {
      id: "best",
      label: t("Best unseen"),
      make: () => ({
        rules: [blank("watched", { values: [unwatched()] }), blank("rating", { from: "80" })],
        sort: "rating",
      }),
    },
    {
      id: "short",
      label: t("Under 100 minutes"),
      make: () => ({
        media: "movies",
        rules: [blank("length", { to: "100" }), blank("watched", { values: [unwatched()] })],
        sort: "random",
      }),
    },
    {
      id: "new",
      label: t("New this month"),
      make: () => ({ rules: [blank("added", { days: "30" })], sort: "added" }),
    },
  ],
});
const medias = () => ([
  { id: "video", label: t("Movies and TV") },
  { id: "movies", label: t("Movies") },
  { id: "shows", label: t("TV shows") },
  { id: "anime", label: t("Anime") },
] as const);

const empty = (): RulePage => ({
  match: "all",
  rules: [],
  sort: "added",
  limit: 0,
  media: "video",
});
// A new list keeps its rules while the app runs, until it is saved.
const unsaved = signal<RulePage>(empty());

const person = (id: string) =>
  request("GET", "/v1/people/{id}", { path: { id } })
    .then((found) => found.name, () => t("No longer in the library"));
const roles = new Set<string>(["director", "actor", "writer", "producer"]);

/** Saved rules hold IDs. Reads the names to show for them. */
async function nameValues(draft: typeof unsaved) {
  const media = untracked(draft).media;
  const group = media === "shows" ? "series" : media ?? undefined;
  await Promise.all(
    untracked(draft).rules.map(async (rule) => {
      const field = fieldOf(kit(), rule.field);
      const names = new Map<string, string>();
      if (field.kind === "person" && rule.seed) {
        names.set(rule.seed.id, await person(rule.seed.id));
      } else if (field.kind === "choices") {
        for (const { id, label } of field.choices ?? []) names.set(id, label);
      } else if (roles.has(rule.field)) {
        await Promise.all(
          rule.values.map(async ({ id }) => void names.set(id, await person(id))),
        );
      } else if (field.kind === "facet") {
        // Most values are their own name. Codes and collections are looked up.
        const coded = /language$|codec$|^collection$|^decade$/.test(rule.field);
        let offset: number | null = coded ? 0 : null;
        while (offset !== null) {
          const page = await loadFacets(
            group,
            undefined,
            rule.field as FilterField,
            "",
            offset,
            100,
          ).catch(() => ({ values: [], next: null }));
          for (const value of page.values) names.set(value.id, value.label);
          offset = rule.values.every(({ id }) => names.has(id)) ? null : page.next;
        }
      } else return;
      changePage(draft, {
        rules: untracked(draft).rules.map((r) =>
          r.key !== rule.key ? r : {
            ...r,
            seed: r.seed && { ...r.seed, title: names.get(r.seed.id) ?? r.seed.title },
            values: r.values.map(({ id, label }) => ({
              id,
              label: names.get(id) ?? (label === "…" ? id : label),
            })),
          }
        ),
      });
    }),
  );
}

const quickRules: Partial<Record<QuickFilter, () => Draft>> = {
  unwatched: () => blank("watched", { values: [unwatched()] }),
  in_progress: () => blank("watched", { values: [{ id: "in_progress", label: t("In progress") }] }),
  watched: () => blank("watched", { values: [{ id: "watched", label: t("Watched") }] }),
  uhd: () => blank("resolution", { values: [{ id: "2160p", label: "4K" }] }),
  hdr: () => blank("hdr", { values: [{ id: "hdr", label: t("Any HDR") }] }),
  dolby_vision: () => blank("hdr", { values: [{ id: "dolby_vision", label: "Dolby Vision" }] }),
  hdr10_plus: () => blank("hdr", { values: [{ id: "hdr10_plus", label: "HDR10+" }] }),
  atmos: () => blank("audio_codec", { values: [{ id: "atmos", label: "Dolby Atmos" }] }),
};
const quickSorts: Partial<Record<SortField, RuleSort>> = {
  title: "title",
  year: "year",
  release: "year",
  rating: "rating",
  viewed: "played",
  duration: "length",
  random: "random",
};
const media: Record<string, RulePage["media"]> = {
  movies: "movies",
  series: "shows",
  shows: "shows",
  anime: "anime",
};

/** What a library shows now, as the rules of a smart list. Undefined if no
 * rules say the same. */
function rulesFrom(group = "", q: LibraryQuery): RulePage | undefined {
  const rules: Draft[] = [];
  if (!media[group]) return;
  if (q.quick !== "all") {
    const quick = quickRules[q.quick];
    if (!quick) return;
    rules.push(quick());
  }
  const years = (values: { id: string }[]) => {
    const list = values.map((value) => Number(value.id)).sort((a, b) => a - b);
    // A rule takes one span of years.
    if (list.at(-1)! - list[0] !== list.length - 1) return false;
    rules.push(blank("year", { from: String(list[0]), to: String(list.at(-1)) }));
    return true;
  };
  if (q.field) {
    const { field, value, label } = q.field;
    const values = [{ id: value, label }];
    if (field === "year") years(values);
    else if (field === "keyword") rules.push(blank("keyword", { text: value }));
    else if (kit().fields.some((known) => known.id === field)) {
      rules.push(blank(field as Draft["field"], { values }));
    } else return;
  }
  const set = q.filters;
  if (set?.watched?.length) {
    const choices = fieldOf(kit(), "watched").choices!;
    rules.push(
      blank("watched", { values: choices.filter((c) => set.watched!.includes(c.id)) }),
    );
  }
  if (set?.yearFrom || set?.yearTo) {
    rules.push(
      blank("year", { from: String(set.yearFrom ?? ""), to: String(set.yearTo ?? "") }),
    );
  }
  if (set?.minRating) rules.push(blank("rating", { from: String(set.minRating) }));
  if (set?.maxMinutes) rules.push(blank("length", { to: String(set.maxMinutes) }));
  for (const [field, values] of Object.entries(set?.values ?? {})) {
    if (!values?.length) continue;
    if (field === "year") {
      if (!years(values)) return;
    } else rules.push(blank(field as Draft["field"], { values }));
  }
  if (!rules.length || rules.length > 20) return;
  return {
    match: "all",
    rules,
    sort: quickSorts[q.sort] ?? "added",
    limit: 0,
    media: media[group],
  };
}

/** Whether what a library shows can become a smart list. */
export const canSaveFilters = (group: string | undefined, q: LibraryQuery) =>
  !q.type && !!rulesFrom(group, q);
/** Opens a new smart list with what a library shows. */
export function saveFilters(group: string | undefined, q: LibraryQuery) {
  const page = rulesFrom(group, q);
  if (!page) return;
  unsaved.set(page);
  openSection("My list", smartListArea);
}

/** Makes a smart list, or edits the rules of the list `id`. */
export function SmartListPage(p: { id: string }) {
  void ensureLists();
  const list = computed(() => (p.id ? findList(p.id) : undefined));
  // The editor starts once the list's rules are here, and keeps its own copy.
  const ready = computed(() => !p.id || !!list()?.rules);
  return (
    <>
      {ready() ? <Editor list={untracked(list)} /> : listsStatus().loaded
        ? (
          <Empty
            title={t("This list is no longer available")}
            text={t("It may have been deleted on another device.")}
            action={t("My lists")}
            press={() => openSection("My list", ":overview")}
          />
        )
        : (
          <Text style={[type.mono, { padding: inset() }]}>
            {listsStatus().error || capitals(t("Loading list…"))}
          </Text>
        )}
    </>
  );
}

function Editor(p: { list?: NamedList }) {
  const list = p.list;
  const draft = list?.rules ? signal(pageOf(kit(), list.rules)) : unsaved;
  if (list) void nameValues(draft);
  // Typing settles before the server picks again.
  const settled = signal(untracked(() => JSON.stringify(rulesOf(kit(), draft()) ?? null)));
  let timer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    const next = JSON.stringify(rulesOf(kit(), draft()) ?? null);
    clearTimeout(timer);
    timer = setTimeout(() => settled.set(next), 300);
  });
  cleanup(() => clearTimeout(timer));
  const query = computed(() => {
    const rules = JSON.parse(settled()) as SmartRules | null;
    return rules ? smartQuery(rules) : undefined;
  });
  const state = useBrowseList({
    query,
    pick: (model) => model.titlesOn("results"),
    key: (title) => title.id,
  });
  const rows = computed(() => (query() ? state.rows().slice() : []));
  const naming = signal(false);
  const saving = signal(false);
  const page = untracked(current);
  const room = listRoom(page);
  const count = computed(() => columns(room() - inset() * 2, compact() ? 136 : 164));
  const size = computed(() => tileWidth(room() - inset() * 2, count()));
  /** The rules on the page, once each has its value. */
  const complete = () => {
    const rules = rulesOf(kit(), draft());
    return rules?.rules?.length === draft().rules.length ? rules : undefined;
  };
  const save = async (name: string) => {
    const rules = untracked(complete);
    if (!rules) return { ok: false, error: t("Finish each rule first.") };
    const made = await createSmartList(name, rules);
    if (made.ok) {
      unsaved.set(empty());
      openSection("My list", made.list!.id);
      notify(t("Saved {name}. It updates by itself.", { name: made.list!.name }), { tone: "good" });
    }
    return made;
  };
  const update = async () => {
    const rules = untracked(complete);
    if (!list || !rules || untracked(saving)) return;
    saving.set(true);
    const res = await setListRules(list.id, rules);
    saving.set(false);
    if (!res.ok) {
      return notify(t("Could not save the rules. {error}", { error: res.error ?? "" }), {
        tone: "poor",
      });
    }
    openSection("My list", list.id);
    notify(t("Saved the rules of {name}", { name: list.name }), { tone: "good" });
  };
  const tally = () => {
    const total = query() ? state.first()?.total : undefined;
    return total == null ? "" : plural(total, "{n} title now", "{n} titles now");
  };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <List
        testID="smart-titles"
        each={rows()}
        keyExtractor={(title) => title.id}
        numColumns={count()}
        estimatedItemSize={size() * 1.5}
        style={{ flex: 1, minHeight: 0, maskImage: softEnds(false) }}
        onLoadMore={state.loadMore}
        contentStyle={{
          paddingHorizontal: inset(),
          paddingBottom: 46,
          columnGap: gap(),
          rowGap: 22,
        }}
        header={
          <View style={{ paddingTop: compact() ? 20 : 26, paddingBottom: 22, gap: 18 }}>
            <View style={{ gap: 6 }}>
              <Path parts={listPath(page)} accent={ink.accent} />
              <Text role="header" style={type.page}>{list?.name ?? t("New smart list")}</Text>
              <Text style={type.body}>
                {t(
                  "Choose rules, and the server picks the movies and shows. The list updates by itself as you watch and add titles.",
                )}
              </Text>
            </View>
            <View style={[row, { gap: 8 }]}>
              <Text style={type.meta}>{t("Pick from")}</Text>
              <Pick
                id="smart-media"
                label={t("Pick from")}
                value={medias().find((m) => m.id === draft().media)?.label ?? medias()[0].label}
                items={medias().map((m) => ({ ...m, checked: m.id === draft().media }))}
                choose={(id) => changePage(draft, { media: id as RulePage["media"] })}
              />
            </View>
            <RuleBuilder kit={kit()} draft={draft} />
            {draft().rules.length
              ? (
                <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                  <Button
                    primary
                    small
                    id={list ? "smart-update" : "smart-save"}
                    icon={list ? "check" : "plus"}
                    label={list ? t("Save rules") : t("Save smart list")}
                    disabled={!complete() || saving()}
                    press={() => (list ? void update() : naming.set(true))}
                  />
                  <Text testID="smart-facts" style={type.meta}>{tally()}</Text>
                </View>
              )
              : null}
          </View>
        }
        footer={!query()
          ? <Text style={type.body}>{t("Add a rule, or start from one of the examples.")}</Text>
          : !state.first()
          ? <PageStatus state={state} />
          : !rows().length
          ? <Text style={type.body}>{t("No titles match these rules.")}</Text>
          : <ListEnd state={state} />}
      >
        {(title) => <TitleCard item={title()} prefix="smart" badge />}
      </List>
      {naming()
        ? (
          <ListFormModal
            title={t("Save smart list")}
            submitLabel={t("Save list")}
            close={() => naming.set(false)}
            onSubmit={save}
          />
        )
        : null}
    </View>
  );
}

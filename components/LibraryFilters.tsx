// Several library filters at once: the fields on the left, the values of the
// chosen one on the right. The grid changes when the filters are applied.
import { batch, cleanup, computed, List, Scroll, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import type { FacetPage } from "../api/facets";
import {
  countFilters,
  type FacetValue,
  type FilterField,
  filterFieldLabels,
  type FilterSet,
  type LibraryOptions,
} from "../api/libraryQuery";
import { Choices } from "../pages/admin/parts";
import { center, ink, radius, ring, row, type, width } from "../theme";
import { Button, Circle, Tap } from "./Controls";
import { Icon } from "./Icon";
import { Modal, modalScope } from "./Modal";

export type LoadValues = (field: FilterField, q: string, offset: number) => Promise<FacetPage>;

type Pane = FilterField | "watched" | "years" | "rating" | "length";
const fixed: Partial<Record<Pane, string>> = {
  watched: "Watched",
  years: "Years",
  rating: "Rating",
  length: "Movie length",
};
const paneLabel = (pane: Pane) => fixed[pane] ?? filterFieldLabels[pane as FilterField];
const watchedValues = [
  { id: "unwatched", label: "Unwatched" },
  { id: "in_progress", label: "In progress" },
  { id: "watched", label: "Watched" },
];
const ratings = [0, 60, 70, 80, 90];
const lengths = [0, 90, 120, 150, 180];
const mostValues = 50;

/** What a pane filters on now, for its row and the chips above the grid. */
export function describeFilters(set: FilterSet | undefined): { pane: Pane; text: string }[] {
  if (!set) return [];
  const out: { pane: Pane; text: string }[] = [];
  const list = (values: { label: string }[]) =>
    values.length > 2
      ? values[0].label + " +" + (values.length - 1)
      : values.map((v) => v.label).join(" or ");
  if (set.watched?.length) {
    const chosen = watchedValues.filter((v) => set.watched!.includes(v.id));
    out.push({ pane: "watched", text: list(chosen) });
  }
  if (set.yearFrom || set.yearTo) {
    out.push({
      pane: "years",
      text: set.yearFrom && set.yearTo
        ? set.yearFrom === set.yearTo ? String(set.yearFrom) : set.yearFrom + "–" + set.yearTo
        : set.yearFrom
        ? "From " + set.yearFrom
        : "Until " + set.yearTo,
    });
  }
  if (set.minRating) out.push({ pane: "rating", text: set.minRating + "% or higher" });
  if (set.maxMinutes) out.push({ pane: "length", text: "Up to " + set.maxMinutes + " min" });
  for (const field of Object.keys(filterFieldLabels) as FilterField[]) {
    const values = set.values[field];
    if (values?.length) out.push({ pane: field, text: list(values) });
  }
  return out;
}

/** The filters without one pane's part. */
export function withoutPane(set: FilterSet, pane: Pane): FilterSet {
  if (pane === "watched") return { ...set, watched: undefined };
  if (pane === "years") return { ...set, yearFrom: undefined, yearTo: undefined };
  if (pane === "rating") return { ...set, minRating: undefined };
  if (pane === "length") return { ...set, maxMinutes: undefined };
  return { ...set, values: { ...set.values, [pane]: undefined } };
}

/** The active filters as chips. Pressing one opens it; its cross removes it. */
export function FilterChips(
  p: {
    filters?: FilterSet;
    open: (pane: Pane) => void;
    change: (set?: FilterSet) => void;
    /** Makes a smart list of the filters. */
    save?: () => void;
  },
) {
  const active = computed(() => describeFilters(p.filters));
  return (
    <>
      {active().length
        ? (
          <View
            testID="library-filter-chips"
            style={[row, { flexWrap: "wrap", gap: 8, paddingTop: 2 }]}
          >
            <Each of={active()} key={(f) => f.pane}>
              {(f) => (
                <View
                  style={[row, {
                    height: 36,
                    borderRadius: radius.round,
                    backgroundColor: ink.selected,
                  }]}
                >
                  <Tap
                    id={"filter-chip-" + f().pane}
                    label={"Change filter " + paneLabel(f().pane) + ": " + f().text}
                    press={() => p.open(untracked(f).pane)}
                    style={[row, {
                      height: 36,
                      gap: 7,
                      paddingLeft: 14,
                      paddingRight: 4,
                      borderRadius: radius.round,
                    }]}
                  >
                    <Text style={[type.meta, { fontSize: 12 }]}>{paneLabel(f().pane)}</Text>
                    <Text style={[type.label, { fontSize: 13, color: ink.accent }]}>
                      {f().text}
                    </Text>
                  </Tap>
                  <Circle
                    id={"filter-remove-" + f().pane}
                    label={"Remove filter " + paneLabel(f().pane)}
                    icon="close"
                    size={12}
                    press={() => {
                      const next = withoutPane(p.filters!, untracked(f).pane);
                      p.change(countFilters(next) ? next : undefined);
                    }}
                  />
                </View>
              )}
            </Each>
            {active().length > 1
              ? (
                <Tap
                  id="filter-clear-all"
                  label="Clear all filters"
                  press={() => p.change(undefined)}
                  style={{ height: 36, justifyContent: "center", paddingHorizontal: 8 }}
                >
                  <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
                    Clear all
                  </Text>
                </Tap>
              )
              : null}
            {p.save
              ? (
                <Tap
                  id="filter-save"
                  label="Save these filters as a smart list"
                  press={p.save}
                  style={[row, { height: 36, gap: 6, paddingHorizontal: 8 }]}
                >
                  <Icon name="plus" size={13} color={ink.secondary} />
                  <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
                    Save as smart list
                  </Text>
                </Tap>
              )
              : null}
          </View>
        )
        : null}
    </>
  );
}

function ValueRow(p: { id: string; label: string; note?: string; on: boolean; press: () => void }) {
  return (
    <Tap
      id={p.id}
      label={p.label + (p.note ? ", " + p.note : "")}
      selected={p.on}
      press={p.press}
      hover={{ backgroundColor: p.on ? ink.selected : ink.hover }}
      style={[row, {
        height: 44,
        gap: 12,
        paddingHorizontal: 12,
        borderRadius: radius.button,
        backgroundColor: p.on ? ink.selected : ink.clear,
      }]}
    >
      <View
        style={[center, {
          width: 18,
          height: 18,
          borderRadius: 5,
          borderWidth: 1,
          borderColor: p.on ? ink.accent : ink.muted,
        }]}
      >
        {p.on ? <Icon name="check" size={11} color={ink.accent} /> : null}
      </View>
      <Text
        style={[type.label, { flex: 1, numberOfLines: 1, color: p.on ? ink.accent : ink.text }]}
      >
        {p.label}
      </Text>
      {p.note ? <Text style={type.mono}>{p.note}</Text> : null}
    </Tap>
  );
}

function Search(p: { label: string; change: (text: string) => void }) {
  return (
    <View
      style={[row, {
        paddingHorizontal: 12,
        gap: 8,
        borderRadius: radius.button,
        backgroundColor: ink.glass,
      }]}
      focusWithinStyle={ring()}
    >
      <Icon name="search" size={16} color={ink.secondary} />
      <Input
        testID="filter-search"
        accessibilityLabel={"Search " + p.label.toLowerCase()}
        placeholder={"Search " + p.label.toLowerCase()}
        onChange={(e) => p.change(e.value.trim())}
        style={{ flex: 1, height: 42, fontSize: 15, color: ink.text, placeholderColor: ink.muted }}
      />
    </View>
  );
}

function Values(p: {
  field: FilterField;
  load: LoadValues;
  chosen: () => { id: string; label: string }[];
  toggle: (value: { id: string; label: string }) => void;
}) {
  const values = signal<FacetValue[]>([]);
  const next = signal<number | null>(0);
  const loading = signal(false);
  const failed = signal(false);
  const searched = signal("");
  // The values chosen before this pane opened stay on top, wherever they rank.
  const first = untracked(p.chosen);
  let version = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    version++;
    clearTimeout(timer);
  });
  async function load() {
    const offset = untracked(next);
    if (offset == null || untracked(loading)) return;
    const mine = version;
    batch(() => {
      loading.set(true);
      failed.set(false);
    });
    try {
      const page = await p.load(p.field, untracked(searched), offset);
      if (mine !== version) return;
      const known = new Set(untracked(values).map((v) => v.id));
      batch(() => {
        values.set([...untracked(values), ...page.values.filter((v) => !known.has(v.id))]);
        next.set(page.next != null && page.next > offset ? page.next : null);
      });
    } catch {
      if (mine === version) failed.set(true);
    } finally {
      if (mine === version) loading.set(false);
    }
  }
  function search(text: string) {
    if (text === untracked(searched)) return;
    version++;
    clearTimeout(timer);
    batch(() => {
      searched.set(text);
      values.set([]);
      next.set(0);
      loading.set(false);
      failed.set(false);
    });
    timer = setTimeout(() => void load(), 160);
  }
  void load();
  const rows = computed(() => {
    if (searched()) return values();
    const counts = new Map(values().map((v) => [v.id, v.count]));
    const top = first.map((v) => ({ ...v, count: counts.get(v.id) }));
    const ids = new Set(first.map((v) => v.id));
    return [...top, ...values().filter((v) => !ids.has(v.id))];
  });
  const on = (id: string) => p.chosen().some((v) => v.id === id);
  return (
    <View style={{ flex: 1, minHeight: 0, gap: 10 }}>
      <Search label={filterFieldLabels[p.field]} change={search} />
      <List
        testID="filter-values"
        each={rows()}
        keyExtractor={(value) => value.id}
        estimatedItemSize={44}
        style={{ flex: 1, minHeight: 0 }}
        loadMoreThreshold={0.65}
        onLoadMore={() => {
          if (!untracked(failed)) void load();
        }}
        empty={
          <Text style={[type.body, { padding: 12 }]}>
            {loading() ? "Loading…" : failed() ? "" : "No matching values"}
          </Text>
        }
      >
        {(value) => (
          <ValueRow
            id={"filter-value-" + value().id}
            label={value().label}
            note={value().count == null ? undefined : String(value().count)}
            on={on(value().id)}
            press={() => {
              const { id, label } = untracked(value);
              p.toggle({ id, label });
            }}
          />
        )}
      </List>
      {failed()
        ? (
          <Button
            small
            id="filter-retry"
            label="Retry loading values"
            press={() => void load()}
          />
        )
        : null}
    </View>
  );
}

function YearInput(p: { id: string; label: string; value?: number; set: (n?: number) => void }) {
  const text = signal(p.value ? String(p.value) : "");
  return (
    <View style={{ flex: 1, gap: 7 }}>
      <Text style={[type.mono, { fontSize: 10.5 }]}>{p.label.toUpperCase()}</Text>
      <Input
        testID={p.id}
        accessibilityLabel={p.label}
        placeholder="Any"
        value={text()}
        maxLength={4}
        onChange={(e) => {
          const digits = e.value.replace(/\D/g, "").slice(0, 4);
          text.set(digits);
          // A year counts once it is complete.
          p.set(digits.length === 4 ? Number(digits) : undefined);
        }}
        style={{
          height: 44,
          paddingHorizontal: 12,
          borderRadius: radius.button,
          backgroundColor: ink.glass,
          fontSize: 15,
          color: ink.text,
          placeholderColor: ink.muted,
        }}
      />
    </View>
  );
}

export function LibraryFilters(p: {
  filters?: FilterSet;
  options: LibraryOptions;
  start?: Pane;
  load: LoadValues;
  apply: (filters?: FilterSet) => void;
  close: () => void;
}) {
  const draft = signal<FilterSet>(p.filters ?? { values: {} });
  const small = () => width() < 700;
  const has = (id: string) => p.options.types.some((t) => t.id === id);
  const panes: Pane[] = [
    "watched",
    "years",
    "rating",
    ...(has("shows") && !has("movies") ? [] : ["length" as const]),
    ...p.options.filterFields,
  ];
  // A narrow window shows the fields first, then one field's values.
  const pane = signal<Pane | undefined>(p.start ?? (untracked(small) ? undefined : panes[0]));
  const texts = computed(() => new Map(describeFilters(draft()).map((f) => [f.pane, f.text])));
  const chosen = (field: FilterField) => draft().values[field] ?? [];
  function toggle(field: FilterField, value: { id: string; label: string }) {
    const now = untracked(() => chosen(field));
    const next = now.some((v) => v.id === value.id)
      ? now.filter((v) => v.id !== value.id)
      : now.length < mostValues
      ? [...now, value]
      : now;
    draft.update((d) => ({
      ...d,
      values: { ...d.values, [field]: next.length ? next : undefined },
    }));
  }
  const upsideDown = () => {
    const { yearFrom, yearTo } = draft();
    return !!yearFrom && !!yearTo && yearFrom > yearTo;
  };
  const fields = () => (
    <Scroll
      style={small()
        ? { flex: 1, minHeight: 0 }
        : { width: 232, flexShrink: 0, borderRightWidth: 1, borderColor: ink.rule }}
      contentStyle={{ padding: 10, gap: 2 }}
    >
      <Each of={panes} key={(id) => id}>
        {(id) => {
          const here = () => !small() && pane() === id();
          return (
            <Tap
              id={"filter-field-" + id()}
              label={paneLabel(id()) + (texts().has(id()) ? ", " + texts().get(id()) : "")}
              selected={here()}
              press={() => pane.set(untracked(id))}
              hover={{ backgroundColor: here() ? ink.selected : ink.hover }}
              style={[row, {
                minHeight: 42,
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: radius.button,
                backgroundColor: here() ? ink.selected : ink.clear,
              }]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                <Text style={[type.label, { fontSize: 14 }]}>{paneLabel(id())}</Text>
                {texts().has(id())
                  ? (
                    <Text
                      style={[type.meta, { fontSize: 12, numberOfLines: 1, color: ink.accent }]}
                    >
                      {texts().get(id())}
                    </Text>
                  )
                  : null}
              </View>
              {small() ? <Icon name="right" size={13} color={ink.muted} /> : null}
            </Tap>
          );
        }}
      </Each>
    </Scroll>
  );
  return (
    <Modal
      form
      tall
      width={780}
      label="Filter the library"
      title="Filters"
      closeId="library-filters-close"
      close={p.close}
    >
      <View testID="library-filters" style={{ flex: 1, minHeight: 0 }}>
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row" }}>
          {!small() || !pane() ? fields() : null}
          <Each of={pane() ? [pane()!] : []} key={(id) => id}>
            {(id) => (
              <View style={{ flex: 1, minWidth: 0, minHeight: 0, padding: 16, gap: 12 }}>
                <View style={[row, { gap: 6 }]}>
                  {small()
                    ? (
                      <Circle
                        id="filter-back"
                        label="All filters"
                        icon="left"
                        size={16}
                        press={() => pane.set(undefined)}
                      />
                    )
                    : null}
                  <Text role="header" style={[type.section, { flex: 1, fontSize: 17 }]}>
                    {paneLabel(id())}
                  </Text>
                  {texts().has(id())
                    ? (
                      <Button
                        small
                        quiet
                        id="filter-pane-clear"
                        label="Clear"
                        press={() => draft.set(withoutPane(untracked(draft), untracked(id)))}
                      />
                    )
                    : null}
                </View>
                <PaneBody
                  pane={id()}
                  draft={draft()}
                  change={(set) => draft.set(set)}
                  load={p.load}
                  chosen={chosen}
                  toggle={toggle}
                  wrongYears={upsideDown()}
                />
              </View>
            )}
          </Each>
        </View>
        <View
          style={[row, {
            gap: 10,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderColor: ink.rule,
          }]}
        >
          <Text style={[type.meta, { flex: 1 }]}>
            {countFilters(draft()) ? "A title has to fit every filter." : "No filters chosen"}
          </Text>
          {countFilters(draft())
            ? (
              <Button
                quiet
                id="library-filters-reset"
                label="Clear all"
                press={() => draft.set({ values: {} })}
              />
            )
            : null}
          <Button
            primary
            id="library-filters-apply"
            label="Show titles"
            disabled={upsideDown()}
            press={() => p.apply(countFilters(untracked(draft)) ? untracked(draft) : undefined)}
          />
        </View>
      </View>
    </Modal>
  );
}

function PaneBody(p: {
  pane: Pane;
  draft: FilterSet;
  change: (set: FilterSet) => void;
  load: LoadValues;
  chosen: (field: FilterField) => { id: string; label: string }[];
  toggle: (field: FilterField, value: { id: string; label: string }) => void;
  wrongYears: boolean;
}) {
  const scope = modalScope();
  const pane = untracked(() => p.pane);
  if (pane === "watched") {
    return (
      <View style={{ gap: 2 }}>
        <Each of={watchedValues} key={(v) => v.id}>
          {(v) => (
            <ValueRow
              id={"filter-watched-" + v().id}
              label={v().label}
              on={p.draft.watched?.includes(v().id) ?? false}
              press={() => {
                const { id } = untracked(v);
                const now = untracked(() => p.draft.watched) ?? [];
                const next = now.includes(id) ? now.filter((w) => w !== id) : [...now, id];
                scope.changed();
                p.change({ ...p.draft, watched: next.length ? next : undefined });
              }}
            />
          )}
        </Each>
      </View>
    );
  }
  if (pane === "years") {
    return (
      <View style={{ gap: 10 }}>
        <View style={[row, { gap: 12 }]}>
          <YearInput
            id="filter-year-from"
            label="From"
            value={untracked(() => p.draft.yearFrom)}
            set={(yearFrom) => {
              scope.changed();
              p.change({ ...p.draft, yearFrom });
            }}
          />
          <YearInput
            id="filter-year-to"
            label="To"
            value={untracked(() => p.draft.yearTo)}
            set={(yearTo) => {
              scope.changed();
              p.change({ ...p.draft, yearTo });
            }}
          />
        </View>
        <Text
          accessibilityLiveRegion="polite"
          style={[type.meta, p.wrongYears ? { color: ink.poor } : {}]}
        >
          {p.wrongYears
            ? "The first year is after the last one."
            : "Leave one empty for no limit on that side."}
        </Text>
      </View>
    );
  }
  if (pane === "rating") {
    return (
      <Choices
        id="filter-rating"
        items={ratings.map((n) => ({ id: String(n), label: n ? n + "%+" : "Any" }))}
        value={String(p.draft.minRating ?? 0)}
        choose={(id) => p.change({ ...p.draft, minRating: Number(id) || undefined })}
      />
    );
  }
  if (pane === "length") {
    return (
      <View style={{ gap: 10 }}>
        <Choices
          id="filter-length"
          items={lengths.map((n) => ({ id: String(n), label: n ? "Up to " + n + " min" : "Any" }))}
          value={String(p.draft.maxMinutes ?? 0)}
          choose={(id) => p.change({ ...p.draft, maxMinutes: Number(id) || undefined })}
        />
        <Text style={type.meta}>Series are never left out by length.</Text>
      </View>
    );
  }
  return (
    <Values
      field={pane}
      load={p.load}
      chosen={() => p.chosen(pane)}
      toggle={(value) => {
        scope.changed();
        p.toggle(pane, value);
      }}
    />
  );
}

import {
  batch,
  cleanup,
  computed,
  type JSX,
  List,
  type ListRef,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  windowSize,
} from "nsh";
import { Input, Menu, type MenuProps, MenuSeparator, Slider, Submenu } from "nsh/base";
import { inside, later, number, plural, said, t } from "../i18n";
import { fromServer } from "../i18n/server";
import type { FacetPage } from "../api/facets";
import {
  countFilters,
  type FacetField,
  type FacetValue,
  fieldLabels,
  filterLabels,
  type LibraryLook,
  type LibraryOptions,
  type LibraryQuery,
  type QuickFilter,
  type SortField,
  sortLabels,
  startsDescending,
  type ViewMode,
} from "../api/libraryQuery";
import {
  center,
  eases,
  fieldText,
  handheld,
  ink,
  popupGlass,
  radius,
  raised,
  ring,
  rounding,
  row,
  sunken,
  thumbRing,
  type,
  width,
} from "../theme";
import { Circle, menuRing, Tap, Tip } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import { facetValues } from "./facetValues";
import { FilterChips, LibraryFilters, type LoadValues } from "./LibraryFilters";
import { type MenuChoice, MenuRow, menuSurface } from "./Menu";
import { Modal, modalScope } from "./Modal";
import { PhoneLibraryBar, type PhoneTool } from "./PhoneLibraryBar";
import { notify } from "./Toast";

type LoadFacets = (field: FacetField, q: string, offset: number) => Promise<FacetPage>;

interface ToolbarProps {
  query: () => LibraryQuery;
  setQuery: (q: LibraryQuery) => void;
  /** Makes a smart list of the filters, where rules can say the same. */
  saveFilters?: () => (() => void) | undefined;
  look: () => LibraryLook;
  setLook: (l: LibraryLook) => void;
  options: () => LibraryOptions | undefined;
  total: () => number | undefined;
  facets: LoadFacets;
  /** Values for the Filters dialog, which a server library offers. */
  filterValues?: LoadValues;
  play?: () => void;
  shuffle?: () => void;
  playNext?: () => void;
  addToQueue?: () => void;
  /** Music plays and has covers, where a film is watched and has a poster. */
  music?: boolean;
  /** Without a table of details. */
  simple?: boolean;
}

const modes = (): { id: ViewMode; label: string; icon: SymbolName }[] => [
  { id: "posters", label: t("Posters"), icon: "grid" },
  { id: "list", label: t("List"), icon: "libraryList" },
  { id: "details", label: t("Details"), icon: "libraryDetails" },
];
const musicFilters: Partial<Record<QuickFilter, string>> = {
  unwatched: later("Unplayed"),
  in_progress: later("Started"),
  watched: later("Played"),
};
const musicSorts: Partial<Record<SortField, string>> = { viewed: later("Last Played") };
const smallFacetLimit = 25;

function ToolbarMenu(p: {
  id: string;
  name: string;
  label?: string;
  icon?: SymbolName;
  active?: boolean;
  align?: MenuProps["align"];
  open?: boolean;
  onOpenChange?: MenuProps["onOpenChange"];
  node?: (node: ViewRef) => void;
  children: JSX.Element;
}) {
  const focus = menuRing();
  return (
    <Menu
      accessibilityLabel={p.name}
      align={p.align}
      open={p.open}
      onOpenChange={p.onOpenChange}
      style={[eases(), {
        minWidth: 44,
        flexShrink: p.id === "library-filter" ? 1 : 0,
        ...rounding.button,
      }]}
      onFocusIn={focus.focus}
      onFocusOut={focus.blur}
      hoverStyle={{ backgroundColor: ink.hover }}
      popupMacos={popupGlass()}
      popupStyle={menuSurface()}
      tooltip={!p.label ? <Tip label={p.name} /> : undefined}
      trigger={
        <View
          testID={p.id}
          ref={p.node}
          style={[row, center, {
            gap: 6,
            minHeight: 44,
            minWidth: 44,
            paddingHorizontal: p.label ? 9 : 8,
            ...rounding.button,
            backgroundColor: p.active ? ink.selected : p.label ? ink.glass : ink.clear,
            ...(p.label ? raised() : {}),
          }, focus.style()]}
        >
          {p.icon
            ? <Icon name={p.icon} size={17} color={p.active ? ink.accent : ink.text} />
            : null}
          {p.label
            ? (
              <Text
                style={[type.mono, {
                  color: p.active ? ink.accent : ink.text,
                  fontSize: 11,
                  letterSpacing: 0.3,
                  flexShrink: 1,
                  numberOfLines: 1,
                }]}
              >
                {p.label}
              </Text>
            )
            : null}
          {p.id === "library-more"
            ? null
            : (
              <View style={{ transform: [{ rotate: "90deg" }], flexShrink: 0 }}>
                <Icon name="right" size={11} color={p.active ? ink.accent : ink.secondary} />
              </View>
            )}
        </View>
      }
    >
      {p.children}
    </Menu>
  );
}

function Choice(p: {
  id: string;
  label: string;
  run?: () => void;
  checked?: boolean;
  icon?: SymbolName;
  note?: string;
  nested?: boolean;
  disabled?: boolean;
  keepOpen?: boolean;
}) {
  return (
    <MenuRow
      id={p.id}
      icon={p.icon}
      label={p.label}
      note={p.note}
      checked={p.checked}
      disabled={p.disabled}
      items={p.nested ? [] : undefined}
      stay={p.keepOpen}
      run={p.run}
    />
  );
}

const needsPicker = (page: FacetPage) => page.next != null || page.values.length > smallFacetLimit;

interface FacetMenuProps {
  field: FacetField;
  load: LoadFacets;
  selected: (id: string) => boolean;
  select: (value: FacetValue) => void;
  picker: (page: FacetPage) => void;
}

function FacetMenu(p: FacetMenuProps) {
  let explicit = false;
  return (
    <Submenu
      trigger={<Choice id={"library-field-" + p.field} label={said(fieldLabels[p.field])} nested />}
      onOpenChange={({ open, reason }) => {
        explicit = open && reason === "triggerPress";
      }}
    >
      <FacetMenuValues {...p} requested={() => explicit} />
    </Submenu>
  );
}

function FacetMenuValues(p: FacetMenuProps & { requested: () => boolean }) {
  const page = signal<FacetPage | undefined>();
  const failed = signal(false);
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  function load() {
    failed.set(false);
    void p.load(p.field, "", 0).then((result) => {
      if (!alive) return;
      if (p.requested() && needsPicker(result)) p.picker(result);
      else page.set(result);
    }).catch(() => {
      if (alive) failed.set(true);
    });
  }
  load();
  return (
    <>
      {failed()
        ? <Choice id="facet-retry" label={t("Retry loading values")} keepOpen run={load} />
        : !page()
        ? <Choice id="facet-loading" label={t("Loading…")} disabled />
        : needsPicker(page()!)
        ? (
          <Choice
            id="facet-open-picker"
            label={t("Search {fieldLabels}…", { fieldLabels: inside(said(fieldLabels[p.field])) })}
            icon="search"
            run={() => p.picker(page()!)}
          />
        )
        : page()!.values.length
        ? (
          <Each of={page()!.values} key={(value) => value.id}>
            {(value) => (
              <Choice
                id={"facet-" + value().id}
                label={fromServer(value().label)}
                note={String(value().count)}
                checked={p.selected(value().id)}
                run={() => p.select(value())}
              />
            )}
          </Each>
        )
        : <Choice id="facet-empty" label={t("No values")} disabled />}
    </>
  );
}

function FacetSearch(p: { field: FacetField; search: (text: string) => void }) {
  const scope = modalScope();
  return (
    <View
      style={[row, {
        paddingHorizontal: 12,
        gap: 8,
        ...rounding.button,
        backgroundColor: ink.glass,
        ...sunken(),
      }]}
      focusWithinStyle={ring()}
    >
      <Icon name="search" size={16} color={ink.secondary} />
      <Input
        testID="facet-search"
        accessibilityLabel={t("Search {fieldLabels}", {
          fieldLabels: inside(said(fieldLabels[p.field])),
        })}
        placeholder={t("Search values")}
        ref={(node) => scope.claim(node, "input")}
        onChange={(e) => p.search(e.value.trim())}
        style={{
          flex: 1,
          height: 44,
          fontSize: fieldText(15),
          color: ink.text,
          placeholderColor: ink.muted,
        }}
      />
    </View>
  );
}

function FacetPicker(p: {
  field: FacetField;
  initial: FacetPage;
  load: LoadFacets;
  selected: (id: string) => boolean;
  select: (value: FacetValue) => void;
  close: () => void;
}) {
  let list: ListRef | undefined;
  const { values, next, loading, failed, more, search: find } = facetValues(
    (words, offset) => p.load(p.field, words, offset),
    untracked(() => p.initial),
  );
  function search(text: string) {
    list?.scrollToOffset({ offset: 0, animated: false });
    find(text);
  }
  const heading = () => said(fieldLabels[p.field]);
  return (
    <Modal
      form
      label={t("Filter by {heading}", { heading: inside(heading()) })}
      title={heading()}
      closeId="facet-close"
      close={p.close}
      width={460}
    >
      <View testID="facet-picker" style={{ gap: 10 }}>
        <FacetSearch field={p.field} search={search} />
        <List
          testID="facet-values"
          each={values()}
          keyExtractor={(item) => item.id}
          estimatedItemSize={44}
          style={{ height: Math.max(100, Math.min(308, windowSize().height - 258)) }}
          ref={(node) => (list = node)}
          loadMoreThreshold={0.65}
          onLoadMore={() => {
            if (!failed()) more();
          }}
          empty={
            <Text style={[type.body, { padding: 12 }]}>
              {loading() || failed() ? "" : t("No matching values")}
            </Text>
          }
        >
          {(value) => (
            <Tap
              id={"facet-" + value().id}
              label={fromServer(value().label) + ", " + value().count}
              selected={p.selected(value().id)}
              press={() => p.select(value())}
              style={[row, {
                height: 44,
                gap: 10,
                paddingHorizontal: 12,
                ...rounding.button,
                backgroundColor: p.selected(value().id) ? ink.selected : ink.clear,
              }]}
            >
              <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>
                {fromServer(value().label)}
              </Text>
              <Text style={type.mono}>{value().count}</Text>
            </Tap>
          )}
        </List>
        {loading()
          ? (
            <Text accessibilityLiveRegion="polite" style={[type.meta, { padding: 8 }]}>
              {t("Loading values…")}
            </Text>
          )
          : failed() || next() != null
          ? (
            <Tap
              depth="raised"
              id="facet-load-more"
              label={failed() ? t("Retry loading values") : t("Load more values")}
              press={more}
              style={[center, {
                minHeight: 44,
                ...rounding.button,
                backgroundColor: ink.glass,
              }]}
            >
              <Text style={type.label}>
                {failed() ? t("Retry loading values") : t("Load more values")}
              </Text>
            </Tap>
          )
          : null}
      </View>
    </Modal>
  );
}

function sortDirection(q: LibraryQuery) {
  if (["title", "artist", "album", "content_rating"].includes(q.sort)) {
    return q.descending ? t("Z to A") : t("A to Z");
  }
  return q.descending ? "descending" : "ascending";
}

function changeSort(query: LibraryQuery, sort: SortField): LibraryQuery {
  const seed = sort === "random" ? Math.floor(Math.random() * 0x7fffffff) : undefined;
  return {
    ...query,
    sort,
    descending: query.sort === sort ? !query.descending : startsDescending(sort),
    seed: seed !== undefined && seed === query.seed ? seed + 1 : seed,
  };
}

function PosterSize(
  p: { size: number; narrow: boolean; music?: boolean; change: (size: number) => void },
) {
  const name =
    () => (p.music
      ? t("Cover size: {size}%", { size: Math.round(p.size * 100) })
      : t("Poster size: {size}%", { size: Math.round(p.size * 100) }));
  const choices = [{ size: 0, label: t("Smaller") }, { size: 1, label: t("Larger") }] as const;
  return p.narrow
    ? (
      <View
        testID="library-size"
        accessibilityLabel={name()}
        style={[row, { ...rounding.button, backgroundColor: ink.glass, ...raised() }]}
      >
        <Each of={choices} key={(choice) => String(choice.size)}>
          {(choice) => {
            const picked = () => choice().size === (p.size <= 0.5 ? 0 : 1);
            return (
              <Tap
                id={"library-size-" + (choice().size ? "larger" : "smaller")}
                label={p.music
                  ? choice().size ? t("Larger covers") : t("Smaller covers")
                  : choice().size
                  ? t("Larger posters")
                  : t("Smaller posters")}
                selected={picked()}
                press={() => p.change(choice().size)}
                style={[center, {
                  minWidth: 44,
                  height: 44,
                  paddingHorizontal: 8,
                  ...rounding.button,
                  backgroundColor: picked() ? ink.selected : ink.clear,
                }]}
              >
                <Text
                  style={[type.mono, { color: picked() ? ink.accent : ink.text, letterSpacing: 0 }]}
                >
                  {choice().label}
                </Text>
              </Tap>
            );
          }}
        </Each>
      </View>
    )
    : (
      <Slider
        testID="library-size"
        accessibilityLabel={name()}
        min={0}
        max={1}
        step={0.25}
        value={p.size}
        onChange={({ value }) => {
          if (typeof value === "number") p.change(value);
        }}
        style={{ width: 112, height: 44, paddingHorizontal: 8 }}
        trackStyle={{ height: 44, justifyContent: "center" }}
        indicatorStyle={{ height: 3, borderRadius: radius.round, backgroundColor: ink.track }}
        rangeStyle={{ backgroundColor: ink.accent, borderRadius: radius.round }}
        thumbStyle={{
          boxShadow: ink.thumbShadow,
          width: 15,
          height: 15,
          borderRadius: radius.round,
          backgroundColor: ink.text,
        }}
        thumbClass={thumbRing()}
      />
    );
}

/** The size of the posters and the kind of view, for every page that shows titles as a grid. */
export function DisplayTools(p: {
  look: () => LibraryLook;
  setLook: (look: LibraryLook) => void;
  narrow: boolean;
  /** Without a table of details. */
  simple?: boolean;
  music?: boolean;
}) {
  const offered = () =>
    modes().filter(({ id }) => !p.simple || id !== "details").map((mode) =>
      p.music && mode.id === "posters" ? { ...mode, label: t("Covers") } : mode
    );
  const mode = () => offered().find(({ id }) => p.look().mode === id) ?? modes()[1];
  return (
    <View style={[row, { gap: p.narrow ? 2 : 5, flexShrink: 0 }]}>
      {mode().id === "posters"
        ? (
          <PosterSize
            size={p.look().size}
            narrow={p.narrow}
            music={p.music}
            change={(size) => p.setLook({ ...p.look(), size })}
          />
        )
        : null}
      <ToolbarMenu
        id="library-view"
        name={t("View: {label}", { label: mode().label })}
        icon={mode().icon}
        align="end"
      >
        <Each of={offered()} key={({ id }) => id}>
          {(entry) => (
            <Choice
              id={"library-view-" + entry().id}
              label={entry().label}
              icon={entry().icon}
              checked={mode().id === entry().id}
              run={() => p.setLook({ ...p.look(), mode: entry().id })}
            />
          )}
        </Each>
      </ToolbarMenu>
    </View>
  );
}

/** Filters, playback commands, and display controls for the selected library. */
export function LibraryToolbar(p: ToolbarProps) {
  const available = signal(0);
  const narrow = computed(() => Math.min(width(), available() || width()) < 760);
  const filterOpen = signal(false);
  const picker = signal<{ field: FacetField; page: FacetPage } | undefined>();
  const dialog = signal<{ start?: Parameters<Parameters<typeof FilterChips>[0]["open"]>[0] }>();
  const combined = () => !!p.filterValues && !!p.options()?.filterFields.length;
  let filterNode: ViewRef | undefined;
  const quickLabel = (id: QuickFilter) =>
    (p.music && said(musicFilters[id])) || said(filterLabels[id]);
  const sortLabel = (id: SortField) => (p.music && said(musicSorts[id])) || said(sortLabels[id]);
  // Changing the query can replace the menu before the submenu reports
  // dismissal. Close the controlled menu in the same update as the filter.
  const applyFilter = (quick: QuickFilter, field?: LibraryQuery["field"]) =>
    batch(() => {
      filterOpen.set(false);
      p.setQuery({ ...p.query(), quick, field });
    });
  const selectQuick = (quick: QuickFilter) => applyFilter(quick);
  const selectFacet = (field: FacetField, value: FacetValue) =>
    applyFilter("all", { field, value: value.id, label: value.label });
  const isSelected = (field: FacetField, value: string) =>
    p.query().field?.field === field && p.query().field?.value === value;
  const closePicker = () => {
    picker.set(undefined);
    queueMicrotask(() => filterNode?.focus());
  };
  const showPicker = (field: FacetField, page: FacetPage) =>
    batch(() => {
      filterOpen.set(false);
      picker.set({ field, page });
    });
  const filterName = () => {
    const { field, quick } = p.query();
    return field
      ? (field.field === "keyword" ? t("Keyword") : said(fieldLabels[field.field])) + ": " +
        fromServer(field.label)
      : quickLabel(quick);
  };
  const active = () => !!p.query().field || p.query().quick !== "all";
  const typeOption = () =>
    p.options()?.types.find(({ id }) => id === p.query().type) ?? p.options()?.types[0];
  const sortName = () => sortLabel(p.query().sort);
  const count = () => p.total();
  const quickFilters = computed(() =>
    (p.options()?.filters ?? []).filter(({ id }) => id !== "all")
  );
  const allCount = () =>
    p.options()?.filters.find(({ id }) => id === "all")?.count ?? (active() ? undefined : count());
  const views = () =>
    modes().filter(({ id }) => !p.simple || id !== "details").map((mode) =>
      p.music && mode.id === "posters" ? { ...mode, label: t("Covers") } : mode
    );
  /** The same tools as one row, for a phone. */
  const phone = () => {
    const tools: PhoneTool[] = [];
    if (p.options()?.filters.length || p.options()?.fields.length) {
      tools.push({
        id: "library-filter",
        title: t("Filters"),
        label: filterName(),
        icon: "filters",
        active: active() || !!p.query().filters,
        items: () => [
          {
            id: "quick:all",
            label: said(filterLabels.all),
            note: allCount()?.toString(),
            checked: !active(),
          },
          ...quickFilters().map((filter) => ({
            id: "quick:" + filter.id,
            label: quickLabel(filter.id),
            note: String(filter.count),
            checked: !p.query().field && p.query().quick === filter.id,
          })),
          ...(combined()
            ? [{ id: "filters", label: t("More filters"), icon: "filters" as const, divided: true }]
            : (p.options()?.fields ?? []).map((field, i) => ({
              id: "field:" + field,
              label: said(fieldLabels[field]),
              icon: "search" as const,
              divided: !i,
            }))),
        ],
        choose: (id) => {
          if (id === "filters") return dialog.set({});
          if (id.startsWith("quick:")) return selectQuick(id.slice(6) as QuickFilter);
          const field = id.slice(6) as FacetField;
          void p.facets(field, "", 0).then(
            (page) => showPicker(field, page),
            () => notify(t("Could not load"), { tone: "poor" }),
          );
        },
      });
    }
    if ((p.options()?.types.length ?? 0) > 1) {
      tools.push({
        id: "library-type",
        title: t("Kind"),
        label: fromServer(typeOption()?.label) ?? "",
        icon: "grid",
        items: () =>
          (p.options()?.types ?? []).map((entry) => ({
            id: entry.id,
            label: fromServer(entry.label),
            checked: entry.id === typeOption()?.id,
          })),
        choose: (id) => {
          const entry = p.options()?.types.find((one) => one.id === id);
          if (entry) p.setQuery({ ...p.query(), type: entry.id });
        },
      });
    }
    if (p.options()?.sorts.length) {
      tools.push({
        id: "library-sort",
        title: t("Sort"),
        label: sortName(),
        icon: "sort",
        items: () =>
          (p.options()?.sorts ?? []).map((sort) => ({
            id: sort,
            label: sortLabel(sort),
            note: p.query().sort === sort ? (p.query().descending ? "↓" : "↑") : undefined,
            checked: p.query().sort === sort,
          })),
        choose: (id) => p.setQuery(changeSort(p.query(), id as SortField)),
      });
    }
    const small = () => p.look().size <= 0.5;
    const more: MenuChoice[] = [
      ...(p.playNext ? [{ id: "next", label: t("Play Next"), icon: "playNext" as const }] : []),
      ...(p.addToQueue ? [{ id: "queue", label: t("Add to Queue"), icon: "queue" as const }] : []),
      ...views().map((mode, i) => ({
        id: "view:" + mode.id,
        label: mode.label,
        icon: mode.icon,
        checked: p.look().mode === mode.id,
        divided: !i && !!(p.playNext || p.addToQueue),
      })),
      ...(p.look().mode === "posters"
        ? [{
          id: "size",
          label: p.music
            ? small() ? t("Larger covers") : t("Smaller covers")
            : small()
            ? t("Larger posters")
            : t("Smaller posters"),
          icon: small() ? "plus" as const : "minus" as const,
          divided: true,
        }]
        : []),
    ];
    return (
      <PhoneLibraryBar
        tools={tools}
        more={more}
        chooseMore={(id) => {
          if (id === "next") p.playNext?.();
          else if (id === "queue") p.addToQueue?.();
          else if (id === "size") p.setLook({ ...p.look(), size: small() ? 1 : 0 });
          else p.setLook({ ...p.look(), mode: id.slice(5) as ViewMode });
        }}
        count={count()}
        play={p.play}
        shuffle={p.shuffle}
      />
    );
  };
  return (
    <View style={{ gap: 10 }}>
      {handheld() ? phone() : (
        <View
          onLayout={(e) => available.set(e.bounds.size.width)}
          style={{
            flexDirection: narrow() ? "column" : "row",
            alignItems: narrow() ? "stretch" : "center",
            justifyContent: "space-between",
            gap: narrow() ? 6 : 12,
            minWidth: 0,
          }}
        >
          <View
            testID="library-query-row"
            style={[row, { gap: narrow() ? 4 : 7, minWidth: 0, flexShrink: 1 }]}
          >
            {p.options()?.filters.length || p.options()?.fields.length
              ? (
                <ToolbarMenu
                  id="library-filter"
                  name={t("Filter: {filterName}", { filterName: filterName() })}
                  label={filterName()}
                  active={active()}
                  open={filterOpen()}
                  onOpenChange={({ open }) => filterOpen.set(open)}
                  node={(node) => (filterNode = node)}
                >
                  <Choice
                    id="library-quick-all"
                    label={said(filterLabels.all)}
                    note={allCount()?.toString()}
                    checked={!active()}
                    run={() => selectQuick("all")}
                  />
                  <Each of={quickFilters()} key={({ id }) => id}>
                    {(filter) => (
                      <Choice
                        id={"library-quick-" + filter().id}
                        label={quickLabel(filter().id)}
                        note={String(filter().count)}
                        checked={!p.query().field && p.query().quick === filter().id}
                        run={() => selectQuick(filter().id)}
                      />
                    )}
                  </Each>
                  {p.options()?.fields.length
                    ? (
                      <MenuSeparator
                        style={{
                          height: 1,
                          backgroundColor: ink.rule,
                          marginVertical: 5,
                          marginHorizontal: 6,
                        }}
                      />
                    )
                    : null}
                  <Each of={p.options()?.fields ?? []} key={(field) => field}>
                    {(field) => (
                      <FacetMenu
                        field={field()}
                        load={p.facets}
                        selected={(value) => isSelected(field(), value)}
                        select={(value) => selectFacet(field(), value)}
                        picker={(page) => showPicker(field(), page)}
                      />
                    )}
                  </Each>
                </ToolbarMenu>
              )
              : null}
            {active()
              ? (
                <Circle
                  id="library-filter-clear"
                  label={t("Clear filter: {filterName}", { filterName: filterName() })}
                  icon="close"
                  size={14}
                  press={() => {
                    selectQuick("all");
                    queueMicrotask(() => filterNode?.focus());
                  }}
                />
              )
              : null}
            {combined()
              ? (
                <Circle
                  id="library-filters"
                  label={p.query().filters
                    ? plural(
                      countFilters(p.query().filters),
                      "More filters, {n} active",
                      "More filters, {n} active",
                    )
                    : t("More filters")}
                  icon="filters"
                  size={17}
                  selected={!!p.query().filters}
                  press={() => dialog.set({})}
                />
              )
              : null}
            {(p.options()?.types.length ?? 0) > 1
              ? (
                <ToolbarMenu
                  id="library-type"
                  name={t("Type: {label}", { label: fromServer(typeOption()?.label) ?? "" })}
                  label={fromServer(typeOption()?.label)}
                >
                  <Each of={p.options()?.types ?? []} key={({ id }) => id}>
                    {(entry) => (
                      <Choice
                        id={"library-type-" + entry().id}
                        label={fromServer(entry().label)}
                        checked={entry().id === typeOption()?.id}
                        run={() => p.setQuery({ ...p.query(), type: entry().id })}
                      />
                    )}
                  </Each>
                </ToolbarMenu>
              )
              : null}
            {p.options()?.sorts.length
              ? (
                <ToolbarMenu
                  id="library-sort"
                  name={p.query().sort === "random"
                    ? t("Sort: {sortName}", { sortName: sortName() })
                    : t("Sort: {sortName}, {query}", {
                      sortName: sortName(),
                      query: sortDirection(p.query()),
                    })}
                  label={p.query().sort === "random" || (narrow() && active())
                    ? sortName()
                    : t("By {sortName}", { sortName: sortName() })}
                >
                  <Each of={p.options()?.sorts ?? []} key={(sort) => sort}>
                    {(sort) => (
                      <Choice
                        id={"library-sort-" + sort()}
                        label={sortLabel(sort())}
                        note={p.query().sort === sort()
                          ? (p.query().descending ? "↓" : "↑")
                          : undefined}
                        checked={p.query().sort === sort()}
                        run={() => p.setQuery(changeSort(p.query(), sort()))}
                      />
                    )}
                  </Each>
                </ToolbarMenu>
              )
              : null}
            {count() !== undefined
              ? (
                <View
                  style={[center, {
                    minWidth: 34,
                    height: 28,
                    paddingHorizontal: 7,
                    borderRadius: radius.round,
                    borderWidth: 1,
                    borderColor: ink.rule,
                  }]}
                >
                  <Text
                    testID="library-count"
                    accessibilityLabel={plural(count()!, "{n} results", "{n} results")}
                    style={[type.mono, { color: ink.secondary, letterSpacing: 0.2 }]}
                  >
                    {number(count()!)}
                  </Text>
                </View>
              )
              : null}
          </View>
          <View
            testID="library-display-row"
            style={[row, {
              gap: narrow() ? 2 : 5,
              flexShrink: 0,
              flexWrap: narrow() ? "wrap" : "nowrap",
            }]}
          >
            {p.play
              ? (
                <Circle
                  id="library-play"
                  label={t("Play library")}
                  icon="play"
                  size={17}
                  filled
                  press={p.play}
                />
              )
              : null}
            {p.shuffle
              ? (
                <Circle
                  id="library-shuffle"
                  label={t("Shuffle library")}
                  icon="shuffle"
                  size={18}
                  press={p.shuffle}
                />
              )
              : null}
            {p.addToQueue
              ? (
                <Circle
                  id="library-add-to-queue"
                  label={t("Add to queue")}
                  icon="queue"
                  size={19}
                  press={p.addToQueue}
                />
              )
              : null}
            {p.playNext || p.addToQueue
              ? (
                <ToolbarMenu
                  id="library-more"
                  name={t("More library actions")}
                  icon="more"
                  align="end"
                >
                  {p.playNext
                    ? (
                      <Choice
                        id="library-play-next"
                        label={t("Play Next")}
                        icon="playNext"
                        run={p.playNext}
                      />
                    )
                    : null}
                  {p.addToQueue
                    ? (
                      <Choice
                        id="library-queue-menu"
                        label={t("Add to Queue")}
                        icon="queue"
                        run={p.addToQueue}
                      />
                    )
                    : null}
                </ToolbarMenu>
              )
              : null}
            <DisplayTools
              look={p.look}
              setLook={p.setLook}
              narrow={narrow()}
              simple={p.simple}
              music={p.music}
            />
          </View>
        </View>
      )}
      {picker()
        ? (
          <FacetPicker
            field={picker()!.field}
            initial={picker()!.page}
            load={p.facets}
            selected={(value) => isSelected(picker()!.field, value)}
            select={(value) => {
              selectFacet(picker()!.field, value);
              closePicker();
            }}
            close={closePicker}
          />
        )
        : null}
      <FilterChips
        filters={p.query().filters}
        open={(start) => dialog.set({ start })}
        change={(filters) => p.setQuery({ ...p.query(), filters })}
        save={p.saveFilters?.()}
      />
      {dialog()
        ? (
          <LibraryFilters
            filters={p.query().filters}
            options={p.options()!}
            start={dialog()!.start}
            load={p.filterValues!}
            apply={(filters) => {
              dialog.set(undefined);
              p.setQuery({ ...p.query(), filters });
            }}
            close={() => dialog.set(undefined)}
          />
        )
        : null}
    </View>
  );
}

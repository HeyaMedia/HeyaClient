import {
  batch,
  cleanup,
  computed,
  type JSX,
  List,
  type ListRef,
  signal,
  Text,
  View,
  type ViewRef,
  windowSize,
} from "nsh";
import { Input, Menu, MenuItem, type MenuProps, MenuSeparator, Slider, Submenu } from "nsh/base";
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
import { center, ink, radius, ring, row, type, width } from "../theme";
import { Circle, Tap, Tip } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import { FilterChips, LibraryFilters, type LoadValues } from "./LibraryFilters";
import { Modal, modalScope } from "./Modal";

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
  music?: boolean;
}

const modes: { id: ViewMode; label: string; icon: SymbolName }[] = [
  { id: "posters", label: "Posters", icon: "grid" },
  { id: "list", label: "List", icon: "libraryList" },
  { id: "details", label: "Details", icon: "libraryDetails" },
];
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
  return (
    <Menu
      accessibilityLabel={p.name}
      align={p.align}
      open={p.open}
      onOpenChange={p.onOpenChange}
      style={{
        minWidth: 44,
        flexShrink: p.id === "library-filter" ? 1 : 0,
        borderRadius: radius.button,
      }}
      focusVisibleStyle={ring()}
      hoverStyle={{ backgroundColor: ink.hover }}
      popupStyle={{
        padding: 5,
        minWidth: 182,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.raised,
      }}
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
            borderRadius: radius.button,
            backgroundColor: p.active ? ink.selected : p.label ? ink.glass : ink.clear,
          }]}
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
    <MenuItem
      testID={p.id}
      accessibilityLabel={p.note ? p.label + ", " + p.note : p.label}
      checked={p.checked}
      disabled={p.disabled}
      closeOnSelect={!p.keepOpen}
      onSelect={p.run}
      style={[row, { minHeight: 44, gap: 10, paddingHorizontal: 10, borderRadius: radius.button }]}
      hoverStyle={{ backgroundColor: ink.hover }}
      focusStyle={{ backgroundColor: ink.hover }}
    >
      {p.icon
        ? <Icon name={p.icon} size={16} color={p.checked ? ink.accent : ink.secondary} />
        : null}
      <Text style={[type.label, { flex: 1, color: p.checked ? ink.accent : ink.text }]}>
        {p.label}
      </Text>
      {p.note ? <Text style={type.mono}>{p.note}</Text> : null}
      {p.nested ? <Icon name="right" size={13} color={ink.muted} /> : null}
      {p.checked && p.note !== "↑" && p.note !== "↓"
        ? <Icon name="check" size={13} color={ink.accent} />
        : null}
    </MenuItem>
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
      trigger={<Choice id={"library-field-" + p.field} label={fieldLabels[p.field]} nested />}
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
        ? <Choice id="facet-retry" label="Retry loading values" keepOpen run={load} />
        : !page()
        ? <Choice id="facet-loading" label="Loading…" disabled />
        : needsPicker(page()!)
        ? (
          <Choice
            id="facet-open-picker"
            label={"Search " + fieldLabels[p.field].toLowerCase() + "…"}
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
                label={value().label}
                note={String(value().count)}
                checked={p.selected(value().id)}
                run={() => p.select(value())}
              />
            )}
          </Each>
        )
        : <Choice id="facet-empty" label="No values" disabled />}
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
        borderRadius: radius.button,
        backgroundColor: ink.glass,
      }]}
      focusWithinStyle={ring()}
    >
      <Icon name="search" size={16} color={ink.secondary} />
      <Input
        testID="facet-search"
        accessibilityLabel={"Search " + fieldLabels[p.field].toLowerCase()}
        placeholder="Search values"
        ref={(node) => scope.claim(node, "input")}
        onChange={(e) => p.search(e.value.trim())}
        style={{ flex: 1, height: 44, fontSize: 15, color: ink.text, placeholderColor: ink.muted }}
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
  const values = signal(p.initial.values);
  const next = signal(p.initial.next);
  const loading = signal(false);
  const failed = signal(false);
  let version = 0;
  let q = "";
  let list: ListRef | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    version++;
    clearTimeout(timer);
  });
  async function load(offset: number) {
    const current = version;
    batch(() => {
      loading.set(true);
      failed.set(false);
    });
    try {
      const page = await p.load(p.field, q, offset);
      if (current !== version) return;
      const present = new Set(offset ? values().map(({ id }) => id) : []);
      const rows = page.values.filter(({ id }) => {
        if (present.has(id)) return false;
        present.add(id);
        return true;
      });
      batch(() => {
        values.set(offset ? [...values(), ...rows] : rows);
        next.set(page.next != null && page.next > offset ? page.next : null);
      });
    } catch {
      if (current === version) failed.set(true);
    } finally {
      if (current === version) loading.set(false);
    }
  }
  function search(text: string) {
    if (text === q) return;
    q = text;
    version++;
    clearTimeout(timer);
    batch(() => {
      list?.scrollToOffset({ offset: 0, animated: false });
      loading.set(true);
      failed.set(false);
      values.set([]);
      next.set(0);
    });
    timer = setTimeout(() => void load(0), 160);
  }
  function more() {
    const offset = next();
    if (offset != null && !loading()) void load(offset);
  }
  const heading = () => fieldLabels[p.field];
  return (
    <Modal
      form
      label={"Filter by " + heading().toLowerCase()}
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
              {loading() || failed() ? "" : "No matching values"}
            </Text>
          }
        >
          {(value) => (
            <Tap
              id={"facet-" + value().id}
              label={value().label + ", " + value().count}
              selected={p.selected(value().id)}
              press={() => p.select(value())}
              style={[row, {
                height: 44,
                gap: 10,
                paddingHorizontal: 12,
                borderRadius: radius.button,
                backgroundColor: p.selected(value().id) ? ink.selected : ink.clear,
              }]}
            >
              <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>{value().label}</Text>
              <Text style={type.mono}>{value().count}</Text>
            </Tap>
          )}
        </List>
        {loading()
          ? (
            <Text accessibilityLiveRegion="polite" style={[type.meta, { padding: 8 }]}>
              Loading values…
            </Text>
          )
          : failed() || next() != null
          ? (
            <Tap
              id="facet-load-more"
              label={failed() ? "Retry loading values" : "Load more values"}
              press={more}
              style={[center, {
                minHeight: 44,
                borderRadius: radius.button,
                backgroundColor: ink.glass,
              }]}
            >
              <Text style={type.label}>
                {failed() ? "Retry loading values" : "Load more values"}
              </Text>
            </Tap>
          )
          : null}
      </View>
    </Modal>
  );
}

function sortDirection(q: LibraryQuery) {
  if (q.sort === "title" || q.sort === "content_rating") return q.descending ? "Z to A" : "A to Z";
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

function PosterSize(p: { size: number; narrow: boolean; change: (size: number) => void }) {
  const name = () => "Poster size: " + Math.round(p.size * 100) + "%";
  const choices = [{ size: 0, label: "Smaller" }, { size: 1, label: "Larger" }] as const;
  return p.narrow
    ? (
      <View
        testID="library-size"
        accessibilityLabel={name()}
        style={[row, { borderRadius: radius.button, backgroundColor: ink.glass }]}
      >
        <Each of={choices} key={(choice) => String(choice.size)}>
          {(choice) => {
            const picked = () => choice().size === (p.size <= 0.5 ? 0 : 1);
            return (
              <Tap
                id={"library-size-" + choice().label.toLowerCase()}
                label={choice().label + " posters"}
                selected={picked()}
                press={() => p.change(choice().size)}
                style={[center, {
                  minWidth: 44,
                  height: 44,
                  paddingHorizontal: 8,
                  borderRadius: radius.button,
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
          width: 15,
          height: 15,
          borderRadius: radius.round,
          backgroundColor: ink.text,
        }}
        thumbClass="focus-visible:ring-2"
      />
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
  const selectQuick = (quick: QuickFilter) => p.setQuery({ ...p.query(), quick, field: undefined });
  const selectFacet = (field: FacetField, value: FacetValue) =>
    p.setQuery({
      ...p.query(),
      quick: "all",
      field: { field, value: value.id, label: value.label },
    });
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
      ? (field.field === "keyword" ? "Keyword" : fieldLabels[field.field]) + ": " + field.label
      : filterLabels[quick];
  };
  const active = () => !!p.query().field || p.query().quick !== "all";
  const typeOption = () =>
    p.options()?.types.find(({ id }) => id === p.query().type) ?? p.options()?.types[0];
  const mode = () => modes.find(({ id }) => p.look().mode === id)!;
  const sortName = () => sortLabels[p.query().sort];
  const count = () => p.total();
  const quickFilters = computed(() =>
    (p.options()?.filters ?? []).filter(({ id }) => id !== "all")
  );
  const allCount = () =>
    p.options()?.filters.find(({ id }) => id === "all")?.count ?? (active() ? undefined : count());
  return (
    <View style={{ gap: 10 }}>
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
                name={"Filter: " + filterName()}
                label={filterName()}
                active={active()}
                open={filterOpen()}
                onOpenChange={({ open }) => filterOpen.set(open)}
                node={(node) => (filterNode = node)}
              >
                <Choice
                  id="library-quick-all"
                  label={filterLabels.all}
                  note={allCount()?.toString()}
                  checked={!active()}
                  run={() => selectQuick("all")}
                />
                <Each of={quickFilters()} key={({ id }) => id}>
                  {(filter) => (
                    <Choice
                      id={"library-quick-" + filter().id}
                      label={filterLabels[filter().id]}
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
                label={"Clear filter: " + filterName()}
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
                label={"More filters" +
                  (p.query().filters ? ", " + countFilters(p.query().filters) + " active" : "")}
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
                name={"Type: " + typeOption()?.label}
                label={typeOption()?.label}
              >
                <Each of={p.options()?.types ?? []} key={({ id }) => id}>
                  {(entry) => (
                    <Choice
                      id={"library-type-" + entry().id}
                      label={entry().label}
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
                name={"Sort: " + sortName() +
                  (p.query().sort === "random" ? "" : ", " + sortDirection(p.query()))}
                label={p.query().sort === "random" || (narrow() && active())
                  ? sortName()
                  : "By " + sortName()}
              >
                <Each of={p.options()?.sorts ?? []} key={(sort) => sort}>
                  {(sort) => (
                    <Choice
                      id={"library-sort-" + sort()}
                      label={sortLabels[sort()]}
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
                  accessibilityLabel={count() + " results"}
                  style={[type.mono, { color: ink.secondary, letterSpacing: 0.2 }]}
                >
                  {String(count())}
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
                label="Play library"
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
                label="Shuffle library"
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
                label="Add to queue"
                icon="queue"
                size={19}
                press={p.addToQueue}
              />
            )
            : null}
          {p.playNext || p.addToQueue
            ? (
              <ToolbarMenu id="library-more" name="More library actions" icon="more" align="end">
                {p.playNext
                  ? (
                    <Choice
                      id="library-play-next"
                      label="Play Next"
                      icon="playNext"
                      run={p.playNext}
                    />
                  )
                  : null}
                {p.addToQueue
                  ? (
                    <Choice
                      id="library-queue-menu"
                      label="Add to Queue"
                      icon="queue"
                      run={p.addToQueue}
                    />
                  )
                  : null}
              </ToolbarMenu>
            )
            : null}
          {p.look().mode === "posters"
            ? (
              <PosterSize
                size={p.look().size}
                narrow={narrow()}
                change={(size) => p.setLook({ ...p.look(), size })}
              />
            )
            : null}
          <ToolbarMenu
            id="library-view"
            name={"View: " + mode().label}
            icon={mode().icon}
            align="end"
          >
            <Each of={modes} key={({ id }) => id}>
              {(entry) => (
                <Choice
                  id={"library-view-" + entry().id}
                  label={entry().label}
                  icon={entry().icon}
                  checked={p.look().mode === entry().id}
                  run={() => p.setLook({ ...p.look(), mode: entry().id })}
                />
              )}
            </Each>
          </ToolbarMenu>
        </View>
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
      </View>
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

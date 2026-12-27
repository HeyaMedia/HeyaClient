// The rule editor of smart playlists and smart lists. A kit names the fields,
// orders and examples; the rows, inputs and menus are the same for both.
import { computed, effect, type Signal, signal, Text, untracked, View } from "nsh";
import { Input } from "nsh/base";
import { inside, plural, t, tx } from "../i18n";
import { fromServer } from "../i18n/server";
import { describe } from "../api/client";
import { loadFacets } from "../api/facets";
import type { FacetValue, FilterField } from "../api/libraryQuery";
import type { SmartField, SmartRule, SmartRules } from "../api/smart";
import { findSeeds } from "../pages/music/Stations";
import { playing, trackId } from "../store";
import { center, ink, radius, raised, ring, rounding, row, sunken, type } from "../theme";
import { Button, Circle, Tap } from "./Controls";
import { MenuButton } from "./Menu";
import { mixReady, MixRules, type SongMix } from "./MixRules";
import { Icon } from "./Icon";

/** What a rule takes: numbers, words, one or several of a few choices, or values that the library has. */
type Kind = "days" | "range" | "text" | "seed" | "flag" | "choice" | "choices" | "facet" | "person";
export interface RuleField {
  id: SmartField;
  label: string;
  kind: Kind;
  is: string;
  not: string;
  hint?: string;
  choices?: { id: string; label: string }[];
}
export type RuleSort = NonNullable<SmartRules["sort"]>;
export interface RuleKit {
  /** What the rules pick, such as "songs". */
  noun: "songs" | "titles";
  fields: RuleField[];
  sorts: { id: RuleSort; label: string }[];
  /** How many to pick at most. 0 has no limit. */
  limits: number[];
  starters: { id: string; label: string; make: () => Partial<RulePage> }[];
}
export const fieldOf = (kit: RuleKit, id: SmartField) =>
  kit.fields.find((field) => field.id === id) ?? kit.fields[0];

/** A rule as the page edits it. Numbers stay text until the rule is sent. */
export interface Draft {
  key: number;
  field: SmartField;
  not: boolean;
  days: string;
  from: string;
  to: string;
  text: string;
  seed?: { id: string; title: string };
  /** The values of a field with several, any of which is enough. */
  values: { id: string; label: string }[];
}
let keys = 0;
export const blank = (field: SmartField, more: Partial<Draft> = {}): Draft => ({
  key: ++keys,
  field,
  not: false,
  days: "30",
  from: "",
  to: "",
  text: "",
  values: [],
  ...more,
});

export interface RulePage {
  match: "all" | "any";
  rules: Draft[];
  sort: RuleSort;
  limit: number;
  /** Playlists only: the sources of the songs, and the days on which they change. */
  mix?: SongMix;
  /** Which titles a list holds. Playlists have none. */
  media?: SmartRules["media"];
}
export const changePage = (draft: Signal<RulePage>, more: Partial<RulePage>) =>
  draft.update((page) => ({ ...page, ...more }));

/** Saved rules as the page edits them. */
export function pageOf(kit: RuleKit, saved: SmartRules): RulePage {
  const text = (n?: number | null) => (n == null ? "" : String(n));
  const rules = (saved.rules ?? []).map((rule) =>
    blank(rule.field, {
      not: !!rule.not,
      ...(rule.days == null ? {} : { days: text(rule.days) }),
      from: text(rule.from),
      to: text(rule.to),
      text: rule.text ?? "",
      values: (rule.any?.length ? rule.any : rule.text ? [rule.text] : [])
        .map((id) => ({ id, label: "…" })),
      seed: rule.id ? { id: rule.id, title: "…" } : undefined,
    })
  );
  return {
    match: saved.match ?? "all",
    rules,
    sort: saved.sort ?? kit.sorts[0].id,
    limit: saved.limit ?? (kit.limits.includes(0) ? 0 : 100),
    media: saved.media ?? undefined,
    mix: saved.mix ?? undefined,
  };
}
/** The rule for the server, or undefined while it misses a value. */
function ruleOf(kit: RuleKit, d: Draft): SmartRule | undefined {
  const base = { field: d.field, ...(d.not ? { not: true } : {}) };
  const number = (text: string) => (/^\d{1,5}$/.test(text.trim()) ? Number(text) : undefined);
  switch (fieldOf(kit, d.field).kind) {
    case "flag":
      return base;
    case "days": {
      const days = number(d.days);
      return days && days <= 3650 ? { ...base, days } : undefined;
    }
    case "range": {
      const from = number(d.from);
      const to = number(d.to);
      if ((from === undefined && to === undefined) || (from ?? 0) > (to ?? Infinity)) {
        return undefined;
      }
      return {
        ...base,
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      };
    }
    case "choices":
    case "facet": {
      const ids = d.values.map((value) => value.id);
      if (!ids.length) return;
      return ids.length === 1 ? { ...base, text: ids[0] } : { ...base, any: ids };
    }
    case "choice":
    case "text":
      return d.text.trim() ? { ...base, text: d.text.trim() } : undefined;
    case "seed":
    case "person":
      return d.seed ? { ...base, id: d.seed.id } : undefined;
  }
}
export function rulesOf(kit: RuleKit, page: RulePage): SmartRules | undefined {
  const rules = page.rules.flatMap((d) => ruleOf(kit, d) ?? []);
  if (page.mix) {
    // Its songs come in an order of their own.
    return mixReady(page.mix)
      ? { match: page.match, rules, mix: page.mix, limit: page.limit || 100 }
      : undefined;
  }
  if (!rules.length) return undefined;
  const sound = rules.some((rule) =>
    !rule.not && (rule.field === "similar" || rule.field === "describe")
  );
  return {
    match: page.match,
    rules,
    sort: page.sort === "closest" && !sound ? "random" : page.sort,
    ...(page.limit ? { limit: page.limit } : {}),
    ...(page.media ? { media: page.media } : {}),
  };
}

const box = () => ({
  minHeight: 40,
  paddingHorizontal: 12,
  color: ink.text,
  caretColor: ink.accent,
  placeholderColor: ink.muted,
  backgroundColor: ink.glass,
  ...sunken(),
  ...rounding.button,
});

export function Pick(p: {
  id: string;
  label: string;
  value: string;
  items: { id: string; label: string; checked?: boolean }[];
  choose: (id: string) => void;
}) {
  return (
    <MenuButton
      testID={p.id}
      accessibilityLabel={p.label + ": " + p.value}
      items={p.items}
      onSelect={(e) => p.choose(e.id)}
      style={[row, {
        minHeight: 40,
        gap: 8,
        paddingHorizontal: 12,
        ...rounding.button,
        backgroundColor: ink.glass,
        ...raised(),
      }]}
    >
      <Text style={[type.label, { fontSize: 13 }]}>{p.value}</Text>
      <View style={{ transform: [{ rotate: "90deg" }] }}>
        <Icon name="right" size={13} color={ink.muted} />
      </View>
    </MenuButton>
  );
}

/** Finds the song, artist or album that a sound rule compares with. */
function SeedPicker(p: { rule: Draft; choose: (seed: Draft["seed"]) => void }) {
  const query = signal("");
  const found = signal<{ id: string; title: string; note: string }[]>([]);
  const problem = signal("");
  effect(() => {
    const words = query().trim();
    if (!words) return;
    let active = true;
    const timer = setTimeout(() => {
      void Promise.all([
        findSeeds("track", words),
        findSeeds("artist", words),
        findSeeds("album", words),
      ])
        .then(([tracks, artists, albums]) => {
          if (!active) return;
          problem.set("");
          found.set([
            ...tracks.slice(0, 4).map((c) => ({
              id: c.id,
              title: c.title,
              note: t("Song · {note}", { note: c.note ?? "" }),
            })),
            ...artists.slice(0, 2).map((c) => ({ id: c.id, title: c.title, note: t("Artist") })),
            ...albums.slice(0, 2).map((c) => ({
              id: c.id,
              title: c.title,
              note: t("Album · {note}", { note: c.note ?? "" }),
            })),
          ]);
        })
        .catch((e) => {
          if (active) problem.set(describe(e));
        });
    }, 220);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const now = () => {
    const item = playing();
    return item?.serverAudio?.kind === "track" ? item : undefined;
  };
  return (
    <View style={{ flex: 1, minWidth: 200, gap: 6 }}>
      {p.rule.seed
        ? (
          <View style={[row, { gap: 4 }]}>
            <Text style={[type.label, { flexShrink: 1, numberOfLines: 1, color: ink.accent }]}>
              {p.rule.seed.title}
            </Text>
            <Circle
              id={"rule-seed-clear-" + p.rule.key}
              label={t("Choose another")}
              icon="close"
              size={14}
              press={() => p.choose(undefined)}
            />
          </View>
        )
        : (
          <>
            <View style={[row, { gap: 8 }]}>
              <Input
                testID={"rule-seed-" + p.rule.key}
                accessibilityLabel={t("Song, artist or album")}
                value={query()}
                onChange={(e) => {
                  query.set(e.value.slice(0, 200));
                  if (!e.value.trim()) found.set([]);
                }}
                placeholder={t("Song, artist or album")}
                focusVisibleStyle={ring()}
                style={[box(), { flex: 1, minWidth: 0 }]}
              />
              {now()
                ? (
                  <Button
                    small
                    quiet
                    label={t("Now playing")}
                    press={() => p.choose({ id: trackId(now()!), title: now()!.title })}
                  />
                )
                : null}
            </View>
            {problem() ? <Text style={type.meta}>{problem()}</Text> : null}
            <Each of={query().trim() ? found() : []} key={(seed) => seed.id}>
              {(seed) => (
                <Tap
                  id={"rule-seed-choice-" + seed().id}
                  label={seed().title + ", " + seed().note}
                  press={() => p.choose({ id: seed().id, title: seed().title })}
                  hover={{ backgroundColor: ink.raised }}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    gap: 2,
                    ...rounding.button,
                  }}
                >
                  <Text style={[type.label, { numberOfLines: 1 }]}>{seed().title}</Text>
                  <Text style={[type.meta, { numberOfLines: 1 }]}>{seed().note}</Text>
                </Tap>
              )}
            </Each>
          </>
        )}
    </View>
  );
}

/** The library group that a list's values come from. */
const facetGroup = (
  media: SmartRules["media"],
) => (media === "shows" ? "series" : media ?? undefined);

interface Value {
  id: string;
  label: string;
}

/** A small pill: a value to choose, or one that is chosen. */
function Pill(p: { id: string; value: Value; count?: number; on?: boolean; press: () => void }) {
  return (
    <Tap
      depth="raised"
      id={p.id}
      label={fromServer(p.value.label) +
        (p.count == null ? "" : (", " + plural(p.count, "{n} title", "{n} titles")))}
      selected={p.on}
      press={p.press}
      hover={{ backgroundColor: p.on ? ink.selected : ink.raised }}
      style={[row, {
        gap: 6,
        minHeight: 32,
        paddingHorizontal: 12,
        borderRadius: radius.round,
        backgroundColor: p.on ? ink.selected : ink.glass,
      }]}
    >
      <Text style={[type.label, { fontSize: 12.5 }, p.on ? { color: ink.accent } : null]}>
        {fromServer(p.value.label)}
      </Text>
      {p.count == null
        ? null
        : <Text style={[type.meta, { fontSize: 11.5 }]}>{String(p.count)}</Text>}
      {p.on && p.count == null ? <Icon name="close" size={10} color={ink.accent} /> : null}
    </Tap>
  );
}

/** Picks values that titles in the library have: the most used first, or by name. */
function ValuePicker(p: {
  rule: Draft;
  label: string;
  hint?: string;
  media: SmartRules["media"];
  /** The facets to ask, such as every role of a person. */
  from: FilterField[];
  /** Any of these is enough. */
  chosen: Value[];
  /** Takes one value, not several. */
  single?: boolean;
  change: (values: Value[]) => void;
}) {
  const query = signal("");
  const found = signal<FacetValue[]>([]);
  const problem = signal("");
  // One value closes the search. More open it again.
  const open = signal(untracked(() => !p.chosen.length));
  const left = computed(() => {
    const taken = new Set(p.chosen.map((value) => value.id));
    return found().filter((value) => !taken.has(value.id)).slice(0, 12);
  });
  effect(() => {
    if (!open()) return;
    const words = query().trim();
    const group = facetGroup(p.media);
    const from = untracked(() => p.from);
    let active = true;
    const timer = setTimeout(() => {
      void Promise.all(from.map((field) => loadFacets(group, undefined, field, words, 0, 100)))
        .then((pages) => {
          if (!active) return;
          const values = new Map(pages.flatMap((page) => page.values).map((v) => [v.id, v]));
          problem.set(
            values.size ? "" : words ? t("Nothing matches.") : t("No titles have a value."),
          );
          found.set([...values.values()].sort((a, b) => b.count - a.count));
        })
        .catch((e) => {
          if (active) problem.set(describe(e));
        });
    }, words ? 220 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const change = (values: Value[]) => {
    query.set("");
    open.set(!values.length);
    p.change(values);
  };
  return (
    <View style={{ flex: 1, minWidth: 220, gap: 8 }}>
      {p.chosen.length
        ? (
          <View style={[row, { gap: 6, minHeight: 40, flexWrap: "wrap" }]}>
            <Each of={p.chosen} key={(value) => value.id}>
              {(value) => (
                <Pill
                  id={"rule-chosen-" + value().id}
                  value={value()}
                  on
                  press={() => change(p.chosen.filter((other) => other.id !== value().id))}
                />
              )}
            </Each>
            {p.single || open() ? null : (
              <Button
                small
                quiet
                id={"rule-value-more-" + p.rule.key}
                icon="plus"
                label={t("Or")}
                press={() => open.set(true)}
              />
            )}
          </View>
        )
        : null}
      {open()
        ? (
          <>
            <Input
              testID={"rule-value-" + p.rule.key}
              accessibilityLabel={p.label}
              value={query()}
              onChange={(e) => query.set(e.value.slice(0, 200))}
              placeholder={p.hint ?? t("Search {label}", { label: inside(p.label) })}
              focusVisibleStyle={ring()}
              style={box()}
            />
            {problem() ? <Text style={type.meta}>{problem()}</Text> : null}
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              <Each of={left()} key={(value) => value.id}>
                {(value) => (
                  <Pill
                    id={"rule-choice-" + value().id}
                    value={value()}
                    count={value().count}
                    press={() =>
                      change([
                        ...(p.single ? [] : p.chosen),
                        { id: value().id, label: value().label },
                      ])}
                  />
                )}
              </Each>
            </View>
          </>
        )
        : null}
    </View>
  );
}

function RuleRow(p: { kit: RuleKit; draft: Signal<RulePage>; rule: Draft }) {
  const draft = p.draft;
  const kit = p.kit;
  const field = () => fieldOf(kit, p.rule.field);
  const edit = (more: Partial<Draft>) =>
    changePage(draft, {
      rules: untracked(draft).rules.map((
        rule,
      ) => (rule.key === p.rule.key ? { ...rule, ...more } : rule)),
    });
  const number = (key: "days" | "from" | "to", label: string) => (
    <Input
      testID={"rule-" + key + "-" + p.rule.key}
      accessibilityLabel={field().label + ", " + label}
      value={p.rule[key]}
      onChange={(e) => edit({ [key]: e.value.replace(/\D/g, "").slice(0, 5) })}
      placeholder={label}
      focusVisibleStyle={ring()}
      style={[box(), { width: 78 }]}
    />
  );
  // The kind decides which inputs show; a computed string keeps them while their text changes.
  const kind = computed(() => field().kind);
  return (
    <View
      testID={"smart-rule-" + p.rule.key}
      style={[row, {
        flexWrap: "wrap",
        gap: 8,
        padding: 8,
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        alignItems: "flex-start",
      }]}
    >
      <Pick
        id={"rule-field-" + p.rule.key}
        label={t("Rule")}
        value={field().label}
        items={kit.fields.map(({ id, label }) => ({ id, label, checked: id === p.rule.field }))}
        choose={(id) =>
          edit({
            ...blank(id as SmartField, {
              text: fieldOf(kit, id as SmartField).choices?.[0].id ?? "",
            }),
            key: p.rule.key,
          })}
      />
      <Pick
        id={"rule-not-" + p.rule.key}
        label={t("Condition")}
        value={p.rule.not ? field().not : field().is}
        items={[
          { id: "is", label: field().is, checked: !p.rule.not },
          { id: "not", label: field().not, checked: p.rule.not },
        ]}
        choose={(id) => edit({ not: id === "not" })}
      />
      {kind() === "days"
        ? (
          <View style={[row, { gap: 8 }]}>
            {number("days", "30")}
            <Text style={type.body}>{t("days")}</Text>
          </View>
        )
        : kind() === "range"
        ? (
          <View style={[row, { gap: 8 }]}>
            {number("from", "from")}
            <Text style={type.body}>{t("and")}</Text>
            {number("to", "to")}
          </View>
        )
        : kind() === "choice"
        ? (
          <Pick
            id={"rule-choice-" + p.rule.key}
            label={field().label}
            value={field().choices?.find((c) => c.id === p.rule.text)?.label ?? t("Choose")}
            items={(field().choices ?? []).map((c) => ({ ...c, checked: c.id === p.rule.text }))}
            choose={(text) => edit({ text })}
          />
        )
        : kind() === "choices"
        ? (
          <View style={[row, { gap: 6, paddingVertical: 4, flexShrink: 1, flexWrap: "wrap" }]}>
            <Each of={field().choices ?? []} key={(value) => value.id}>
              {(value) => {
                const on = () => p.rule.values.some((other) => other.id === value().id);
                return (
                  <Pill
                    id={"rule-choice-" + value().id}
                    value={value()}
                    count={undefined}
                    on={on()}
                    press={() =>
                      edit({
                        values: on()
                          ? p.rule.values.filter((other) => other.id !== value().id)
                          : [...p.rule.values, value()],
                      })}
                  />
                );
              }}
            </Each>
          </View>
        )
        : kind() === "facet"
        ? (
          <ValuePicker
            rule={p.rule}
            label={field().label}
            media={draft().media}
            from={[p.rule.field as FilterField]}
            chosen={p.rule.values}
            change={(values) => edit({ values })}
          />
        )
        : kind() === "person"
        ? (
          <ValuePicker
            rule={p.rule}
            label={field().label}
            hint={t("Search actors, directors and writers")}
            media={draft().media}
            from={["actor", "director", "writer"]}
            single
            chosen={p.rule.seed ? [{ id: p.rule.seed.id, label: p.rule.seed.title }] : []}
            change={([value]) => edit({ seed: value && { id: value.id, title: value.label } })}
          />
        )
        : kind() === "text"
        ? (
          <Input
            testID={"rule-text-" + p.rule.key}
            accessibilityLabel={field().label}
            value={p.rule.text}
            onChange={(e) => edit({ text: e.value.slice(0, 200) })}
            placeholder={field().hint}
            focusVisibleStyle={ring()}
            style={[box(), { flex: 1, minWidth: 180 }]}
          />
        )
        : kind() === "seed"
        ? <SeedPicker rule={p.rule} choose={(seed) => edit({ seed })} />
        : null}
      {["text", "seed", "facet", "person"].includes(kind()) ? null : <View style={{ flex: 1 }} />}
      <Circle
        id={"rule-remove-" + p.rule.key}
        label={t("Remove rule")}
        icon="close"
        size={15}
        press={() =>
          changePage(draft, {
            rules: untracked(draft).rules.filter((rule) => rule.key !== p.rule.key),
          })}
      />
    </View>
  );
}

/** The rules, how they combine, and the order and length of what they pick. */
export function RuleBuilder(p: { kit: RuleKit; draft: Signal<RulePage> }) {
  const { kit, draft } = p;
  /** A rule with a field that the page does not use yet. */
  const next = (rules: Draft[]) => {
    const used = new Set(rules.map((rule) => rule.field));
    const field = kit.fields.find((f) => !used.has(f.id)) ?? kit.fields[0];
    return blank(field.id, { text: field.choices?.[0].id ?? "" });
  };
  const length = (
    n: number,
  ) => (n
    ? kit.noun === "songs"
      ? plural(n, "Up to {n} songs", "Up to {n} songs")
      : plural(n, "Up to {n} titles", "Up to {n} titles")
    : t("Every match"));
  return (
    <View style={{ gap: 12 }}>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Text style={type.meta}>{t("Start from")}</Text>
        <Each of={kit.starters} key={(starter) => starter.id}>
          {(starter) => (
            <Tap
              id={"smart-start-" + starter().id}
              label={starter().label}
              press={() => changePage(draft, { match: "all", mix: undefined, ...starter().make() })}
              hover={{ backgroundColor: ink.raised }}
              style={[center, {
                minHeight: 32,
                paddingHorizontal: 12,
                borderRadius: radius.round,
                borderWidth: 1,
                borderColor: ink.rule,
              }]}
            >
              <Text style={[type.label, { fontSize: 12.5 }]}>{starter().label}</Text>
            </Tap>
          )}
        </Each>
      </View>
      {kit.noun === "songs"
        ? (
          <MixRules
            mix={draft().mix}
            limit={draft().limit}
            change={(mix) => changePage(draft, { mix })}
          />
        )
        : null}
      {draft().rules.length > 1
        ? (
          <View style={[row, { gap: 8 }]}>
            <Text style={type.body}>
              {kit.noun === "songs" ? t("Songs that match") : t("Titles that match")}
            </Text>
            <Pick
              id="smart-match"
              label={t("Match")}
              value={draft().match === "all" ? t("all rules") : t("any rule")}
              items={[
                { id: "all", label: t("all rules"), checked: draft().match === "all" },
                { id: "any", label: t("any rule"), checked: draft().match === "any" },
              ]}
              choose={(id) => changePage(draft, { match: id === "any" ? "any" : "all" })}
            />
          </View>
        )
        : null}
      <Each of={draft().rules} key={(rule) => rule.key}>
        {(rule) => <RuleRow kit={kit} draft={draft} rule={rule()} />}
      </Each>
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <Button
          small
          id="smart-add-rule"
          icon="plus"
          label={t("Add rule")}
          disabled={draft().rules.length >= 20}
          press={() => {
            changePage(draft, {
              rules: [
                ...untracked(draft).rules,
                next(untracked(draft).rules),
              ],
            });
          }}
        />
        <View style={{ flex: 1 }} />
        {draft().mix ? null : (
          <Pick
            id="smart-sort"
            label={t("Order")}
            value={(kit.sorts.find((sort) => sort.id === draft().sort) ?? kit.sorts[0]).label}
            items={kit.sorts.map(({ id, label }) => ({ id, label, checked: id === draft().sort }))}
            choose={(id) => changePage(draft, { sort: id as RuleSort })}
          />
        )}
        <Pick
          id="smart-limit"
          label={tx("how many titles a list holds", "Length")}
          value={length(draft().limit)}
          items={kit.limits.map((n) => ({
            id: String(n),
            label: length(n),
            checked: n === draft().limit,
          }))}
          choose={(id) => changePage(draft, { limit: Number(id) })}
        />
      </View>
    </View>
  );
}

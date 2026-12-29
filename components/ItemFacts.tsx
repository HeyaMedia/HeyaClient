import { computed, context, fontScale, type JSX, signal, Text, View } from "nsh";
import type { Answer, Awards, Link, Source } from "../api/facts";
import { number, plural, t } from "../i18n";
import { factsWidth, handheld, ink, inset, mainWidth, row, type } from "../theme";
import { Tap } from "./Controls";
import { Attribution, Links } from "./FactLinks";
import { Icon } from "./Icon";
import { roleOrder, roles } from "./MusicCredits";

function awardsWon(awards: Awards) {
  const count = awards.best?.won ?? 0;
  switch (count ? awards.best?.key : undefined) {
    case "oscar":
      return plural(count, "Won {n} Oscar", "Won {n} Oscars");
    case "emmy":
      return plural(count, "Won {n} Emmy", "Won {n} Emmys");
    case "golden_globe":
      return plural(count, "Won {n} Golden Globe", "Won {n} Golden Globes");
    case "grammy":
      return plural(count, "Won {n} Grammy", "Won {n} Grammys");
    case "bafta":
      return plural(count, "Won {n} BAFTA", "Won {n} BAFTAs");
    case "palme_dor":
      return plural(count, "Won {n} Palme d’Or", "Won {n} Palmes d’Or");
    case "golden_lion":
      return plural(count, "Won {n} Golden Lion", "Won {n} Golden Lions");
    case "golden_bear":
      return plural(count, "Won {n} Golden Bear", "Won {n} Golden Bears");
    case "screen_actors_guild":
      return plural(count, "Won {n} SAG Award", "Won {n} SAG Awards");
    case "cesar":
      return plural(count, "Won {n} César", "Won {n} Césars");
    case "annie":
      return plural(count, "Won {n} Annie", "Won {n} Annies");
    case "saturn":
      return plural(count, "Won {n} Saturn Award", "Won {n} Saturn Awards");
    case "hugo":
      return plural(count, "Won {n} Hugo", "Won {n} Hugos");
    case "peabody":
      return plural(count, "Won {n} Peabody", "Won {n} Peabodys");
    default:
      return plural(awards.won, "Won {n} award", "Won {n} awards");
  }
}

function summary(awards: Awards) {
  // The server counts wins among nominations.
  const nominations = plural(awards.nominated, "{n} nomination", "{n} nominations");
  if (!awards.won) return nominations;
  if (!awards.nominated) return awardsWon(awards);
  return t("{wins}, {nominations}", { wins: awardsWon(awards), nominations });
}

type Group = {
  id: string;
  title: string;
  summary?: string;
  count: number;
  shown?: number;
  sources: Source[];
  entries: { key: string; caption?: string; links: Link[] }[];
};

/** Omit a group before laying out its column. Roles and order come from the server. */
function groups(answer?: Answer | null) {
  const result: Group[] = [];
  if (!answer) return result;
  function list(id: string, title: string, group: Answer["labels"]) {
    if (!group?.items.length) return;
    result.push({
      id,
      title,
      sources: group.sources,
      count: group.total,
      shown: group.items.length,
      entries: [{ key: id, links: group.items }],
    });
  }
  const awards = answer.awards;
  if (awards?.list.length) {
    result.push({
      id: "awards",
      title: t("Awards"),
      summary: summary(awards),
      count: awards.list.length,
      sources: awards.sources,
      entries: awards.list.map((award, index) => ({
        key: [award.key, award.year, index].join("-"),
        caption: [award.year, award.won ? t("Won") : t("Nominated"), award.name].filter(Boolean)
          .join(" · "),
        links: [...(award.for ? [award.for] : []), ...award.with ?? []],
      })),
    });
  }
  list("soundtracks", t("Soundtracks"), answer.soundtracks);
  list("soundtrack_of", t("Soundtrack for"), answer.soundtrack_of);
  list("based_on", t("Based on"), answer.based_on);
  const orders = answer.orders;
  if (orders?.items.length) {
    result.push({
      id: "orders",
      title: t("Series order"),
      sources: orders.sources,
      count: orders.items.length,
      entries: orders.items.map((order, index) => ({
        key: [order.franchise.key, index].join("-"),
        links: [
          {
            ...order.franchise,
            note: order.position
              ? order.count
                ? t("{shown} of {all}", { shown: order.position, all: order.count })
                : t("Part {partNumber}", { partNumber: number(order.position) })
              : order.franchise.note,
          },
          ...(order.previous ? [{ ...order.previous, note: t("Previous") }] : []),
          ...(order.next ? [{ ...order.next, note: t("Next") }] : []),
        ],
      })),
    });
  }
  list("set_in", t("Set in"), answer.set_in);
  list("filmed_in", t("Filmed in"), answer.filmed_in);
  list("labels", t("Record labels"), answer.labels);
  list("members", t("Members"), answer.members);
  list("other_bands", t("Member of"), answer.other_bands);
  list("original", t("Original recording"), answer.original);
  list("covers", t("Cover versions"), answer.covers);
  list("versions", t("Other versions of this song"), answer.versions);
  list("samples", t("Samples"), answer.samples);
  list("sampled_by", t("Sampled by"), answer.sampled_by);
  list("remix_of", t("Remix of"), answer.remix_of);
  list("remixes", t("Remixes"), answer.remixes);
  list("mashes_up", t("Mashup of"), answer.mashes_up);
  list("mashed_up_in", t("Used in mashups"), answer.mashed_up_in);
  for (const group of answer.credits ?? []) {
    const role = roleOrder.find((role) => role === group.role) ?? "other";
    list("credit-" + group.role, roles()[role][group.total === 1 ? 0 : 1], group);
  }
  const places: Record<string, string> = {
    recorded: t("Recorded at"),
    mixed: t("Mixed at"),
    mastered: t("Mastered at"),
    produced: t("Produced at"),
    engineered: t("Engineered at"),
  };
  for (const group of answer.places ?? []) {
    list("place-" + group.role, places[group.role] ?? t("Places"), {
      items: group.places,
      total: group.places.length,
      sources: group.sources,
    });
  }
  return result;
}

function Disclosure(p: { group: Group; fold: boolean }) {
  const choice = signal<boolean>();
  const open = () => choice() ?? (!handheld() && !p.fold && !p.group.summary && p.group.count <= 3);
  const id = () => "fact-" + p.group.id;
  const count = () => {
    const { id, count, shown } = p.group;
    if (id === "orders" && count === 1) return "";
    return shown && shown < count
      ? t("{shown} of {all}", { shown: number(shown), all: number(count) })
      : number(count);
  };
  const detail = () => p.group.summary ?? count();
  return (
    <View style={{ borderBottomWidth: 1, borderColor: ink.rule }}>
      <Tap
        id={id()}
        label={[p.group.title, detail()].filter(Boolean).join(", ")}
        selected={open()}
        press={() => choice.set(!open())}
        style={[row, { minHeight: 44, gap: 8, paddingVertical: 6 }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={type.label}>{p.group.title}</Text>
          {p.group.summary ? <Text style={type.body}>{p.group.summary}</Text> : null}
        </View>
        {!p.group.summary && count() ? <Text style={type.meta}>{count()}</Text> : null}
        <Icon name={open() ? "down" : "right"} size={14} color={ink.muted} />
      </Tap>
      {open()
        ? (
          <View style={{ gap: 9, paddingBottom: 10 }}>
            <Each of={p.group.entries} key={(entry) => entry.key}>
              {(entry, i) => (
                <View style={{ gap: 6 }}>
                  {entry().caption ? <Text style={type.body}>{entry().caption}</Text> : null}
                  <Links items={entry().links} prefix={id() + "-" + i()} />
                </View>
              )}
            </Each>
            <Attribution sources={p.group.sources} />
          </View>
        )
        : null}
    </View>
  );
}

export function FactRows(p: { answer?: Answer | null }) {
  const rows = computed(() => groups(p.answer));
  const visible = computed(() => rows().length > 0);
  return (
    <>
      {visible()
        ? (
          <View>
            <Each of={rows()} key={(group) => group.id}>
              {(group, i) => <Disclosure group={group()} fold={i() >= 3} />}
            </Each>
          </View>
        )
        : null}
    </>
  );
}

export const spaceForFacts = context<() => number>(() => 0);
const splitFacts = () => !handheld() && mainWidth() >= 1060 * Math.max(1, fontScale());

/** Songs stay in the main column. When space runs out the facts follow them. */
export function BesideFacts(
  p: { answer?: Answer | null; children: JSX.Element; aside?: JSX.Element },
) {
  const visible = computed(() => !!p.aside || groups(p.answer).length > 0);
  const split = () => visible() && splitFacts();
  const reserved = () => split() ? factsWidth() + 22 : 0;
  return (
    <View
      style={{
        flexDirection: split() ? "row" : p.aside ? "column-reverse" : "column",
        gap: visible() ? 22 : 0,
        alignItems: "flex-start",
      }}
    >
      <View style={split() ? { flex: 1, minWidth: 0 } : { width: "100%" }}>
        <spaceForFacts.Provider value={reserved}>{p.children}</spaceForFacts.Provider>
      </View>
      {visible()
        ? (
          <View
            style={split()
              ? { width: factsWidth(), paddingRight: inset() }
              : { width: "100%", paddingHorizontal: inset() }}
          >
            <View style={{ gap: 24 }}>
              {p.aside}
              <FactRows answer={p.answer} />
            </View>
          </View>
        )
        : null}
    </View>
  );
}

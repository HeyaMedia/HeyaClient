import { computed, fontScale, openUrl, Text, untracked, View } from "nsh";
import { capitals, inside, later, plural, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { useFacts } from "../api/facts";
import { FactRows } from "../components/ItemFacts";
import { creditsOf, person } from "../api/catalog";
import { age, castIndex, cover, creditPerson, longDate } from "../library";
import { useBrowseRecords } from "../api/browseList";
import { usePersonDetails } from "../api/person";
import { PageEnd } from "../components/BrowseControls";
import type { ScreenTitle } from "../model";
import { current, openSection, openTitle, selectFilter } from "../store";
import {
  center,
  columns,
  compact,
  factsWidth,
  fill,
  gap,
  ink,
  inset,
  roomWidth,
  rounding,
  row,
  tileWidth,
  type,
} from "../theme";
import { Empty, Tap } from "../components/Controls";
import { Enlarge } from "../components/Enlarge";
import { KnownFor } from "../components/KnownFor";
import { LongText } from "../components/LongText";
import { Card } from "../components/Cards";
import { Cinema } from "../components/Hero";
import { Path, PathBar, sectionPart } from "../components/Path";
import { type Cell, initials, LinkChip, MediaFacts, Section } from "../components/Details";
import { FilterBar, onPageEnd, Page } from "../components/Layout";
import { BrowseLoadState } from "../components/BrowseLoadState";

// A person's page joins their library credits with the metadata service's
// biography when it has one. Credited titles supply the backdrop.
export function PersonPage(p: { id: string }) {
  const page = untracked(current);
  // Credits arrive sixty titles at a time; the next ones load as the page nears its end.
  const remote = useBrowseRecords(
    () => ({ view: "person", person: p.id, library_id: page.libraryScope }),
    page,
  );
  onPageEnd(page, remote.loadMore);
  const details = usePersonDetails(p.id);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {remote.model()
        ? <Credits id={p.id} titles={remote.model()!.screens} details={details} />
        : <BrowseLoadState state={remote} kind="hero" />}
      <PageEnd state={remote} />
    </View>
  );
}
function Credits(p: {
  id: string;
  titles?: ScreenTitle[];
  details?: ReturnType<typeof usePersonDetails>;
}) {
  const page = untracked(current);
  const credits = p.titles
    ? castIndex(p.titles).get(p.id) ?? []
    : creditsOf(p.id).slice().sort((a, b) => b.title.year - a.title.year);
  const base = p.titles ? creditPerson(p.id, credits) : person(p.id);
  const facts = useFacts(() => p.id, true);
  // Keep the biography readable between the portrait and the awards.
  const beside = computed(() =>
    roomWidth() - 2 * inset() - factsWidth() >= 760 * Math.max(1, fontScale())
  );
  const more = () => p.details?.answer();
  const photo = computed(() => base.photo ?? more()?.photo ?? undefined);
  /** Some sources ask to be named beside their photos. */
  const credit = () => more()?.photo_credit;
  const bio = computed(() => more()?.biography || base.bio || "");
  const department = computed(() => more()?.department || base.department);
  const birthplace = computed(() => more()?.birthplace || base.birthplace);
  const names = computed(() => (more()?.also_known_as ?? base.aka ?? []).join("  ·  "));
  const known = computed(() => more()?.known_for ?? []);
  const links = computed(() => more()?.links ?? []);
  const roleOf = (
    c: (typeof credits)[number],
  ) => (c.credit.character ? later("Acting") : c.credit.job ?? "Acting");
  const roles = [...new Set(credits.map(roleOf))];
  // Filter by role when someone both acts and works behind the camera.
  const groups = [later("All"), ...roles];
  const role = () => groups.includes(page.filter) ? page.filter : "All";
  const cells = () => {
    const cells: Cell[] = [
      { label: t("Profession"), value: fromServer(department() ?? roles[0] ?? "Acting") },
      {
        label: t("In library"),
        value: String(credits.length),
        note: plural(credits.length, "title", "titles"),
      },
    ];
    const years = credits.map((c) => c.title.year).filter((y) => !!y);
    if (years.length) {
      const first = Math.min(...years);
      const last = Math.max(...years);
      cells.push({
        label: t("Active"),
        value: first === last ? String(first) : first + "–" + last,
        note: t("in library"),
      });
    }
    const born = more()?.born ?? base.born;
    const died = more()?.died ?? base.died;
    if (born) cells.push({ label: t("Born"), value: longDate(born), note: birthplace() });
    if (died) cells.push({ label: t("Died"), value: longDate(died) });
    if (born) {
      cells.push({
        label: t("Age"),
        value: String(age(born, died)),
        note: died ? t("at death") : undefined,
      });
    }
    return cells;
  };
  const size = () => {
    const n = columns(roomWidth() - inset() * 2, compact() ? 136 : 164);
    return tileWidth(roomWidth() - inset() * 2, n);
  };
  const body = (
    <View>
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: compact() ? 40 : 120,
          paddingBottom: 28,
          flexDirection: compact() ? "column" : "row",
          alignItems: "flex-start",
          gap: compact() ? 20 : 36,
        }}
      >
        <View style={{ gap: 8, alignItems: "flex-start" }}>
          <View
            style={[
              center,
              {
                width: compact() ? 132 : 196,
                aspectRatio: 2 / 3,
                ...rounding.card,
                overflow: "hidden",
              },
            ]}
          >
            {photo()
              ? <Enlarge src={photo()} name={base.name} position="50% 22%" />
              : (
                <View style={[fill, center, { backgroundColor: ink.raised }]}>
                  <Text style={[type.display, { color: ink.muted }]}>{initials(base.name)}</Text>
                </View>
              )}
          </View>
          {photo() && credit()
            ? (
              <Tap
                id="person-photo-credit"
                label={t("Open the source of the photo, {label}", { label: credit()!.label })}
                press={() => void openUrl(credit()!.url)}
              >
                <Text style={[type.meta, { fontSize: 12 }]}>
                  {t("Photo: {label}", { label: credit()!.label })}
                </Text>
              </Tap>
            )
            : null}
        </View>
        <View
          style={{
            flex: compact() ? undefined : 1,
            width: compact() ? "100%" : undefined,
            gap: 14,
            maxWidth: 720,
          }}
        >
          <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
            <Path parts={[sectionPart(page.tab)]} />
            <Text style={[type.mono, { fontSize: 10 }]}>
              {capitals([t("Person"), birthplace()].filter(Boolean).join("  ·  "))}
            </Text>
          </View>
          <Text role="header" style={compact() ? type.page : type.display}>
            {base.name}
          </Text>
          {bio()
            ? (
              <LongText
                id="person-bio-more"
                text={bio()}
                lines={5}
                style={{
                  ...type.body,
                  fontSize: 16,
                  lineHeight: 25,
                  color: ink.text,
                  opacity: 0.88,
                }}
              />
            )
            : (
              <Text style={type.body}>
                {p.details?.waiting()
                  ? t("Looking up a biography…")
                  : t("There is no biography for {name}.", { name: base.name })}
              </Text>
            )}
          {names()
            ? (
              <Text style={[type.meta, { numberOfLines: 2 }]}>
                {t("Also known as  {names}", { names: names() })}
              </Text>
            )
            : null}
          {links().length
            ? (
              <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                <Each of={links()} key={(l) => l.kind}>
                  {(l) => <LinkChip name={fromServer(l().label)} url={l().url} />}
                </Each>
              </View>
            )
            : null}
          {!beside() ? <FactRows answer={facts()} /> : null}
        </View>
        {beside() && facts()?.awards?.list.length
          ? (
            <View style={{ width: factsWidth() }}>
              <FactRows answer={facts()} />
            </View>
          )
          : null}
      </View>
      <MediaFacts cells={cells()} />
      <View style={{ paddingTop: 30, gap: 30 }}>
        {known().length ? <KnownFor items={known()} /> : null}
        <Section title={t("In your library")} count={credits.length}>
          {groups.length > 2
            ? (
              <View style={{ marginHorizontal: -5, marginTop: -4 }}>
                <FilterBar
                  items={groups}
                  active={role()}
                  choose={(role) => selectFilter(role, "All")}
                />
              </View>
            )
            : null}
          {!credits.length
            ? (
              <Empty
                title={t("No titles in your library")}
                text={t("{name} is not credited on any titles here yet.", { name: base.name })}
                action={t("Search library")}
                press={() => openSection("Search")}
              />
            )
            : !credits.filter((c) => role() === "All" || roleOf(c) === role()).length
            ? (
              <Empty
                title={t("No {role} credits", { role: inside(fromServer(role())) })}
                text={t("Switch back to All to see every title.")}
                action={t("Show all")}
                press={() => selectFilter("All", "All")}
              />
            )
            : (
              <View
                style={[row, {
                  flexWrap: "wrap",
                  gap: gap(),
                  rowGap: 26,
                  alignItems: "flex-start",
                }]}
              >
                <Each
                  of={credits.filter((c) => role() === "All" || roleOf(c) === role())}
                  key={(c) => c.title.id}
                >
                  {(c) => (
                    <View style={{ width: size() }}>
                      <Card
                        id={"credit-" + c().title.id}
                        title={c().title.title}
                        subtitle={[c().title.year, ...c().roles].join("  ·  ")}
                        src={cover(c().title)}
                        press={() => openTitle(c().title)}
                      />
                    </View>
                  )}
                </Each>
              </View>
            )}
        </Section>
      </View>
    </View>
  );
  return credits.length
    ? (
      <Cinema
        item={credits[0].title}
        bar={
          <PathBar
            parts={[sectionPart(page.tab), { id: "go-to-person", label: base.name }]}
            art={photo()}
            shape="round"
          />
        }
      >
        {body}
      </Cinema>
    )
    : <Page flush>{body}</Page>;
}

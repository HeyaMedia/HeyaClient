import { Text, untracked, View } from "nsh";
import { creditsOf, person } from "../api/catalog";
import { age, castIndex, cover, creditPerson, longDate } from "../library";
import { fixtures } from "../api/client";
import { useBrowseRecords } from "../api/browseList";
import { PageEnd } from "../components/BrowseControls";
import type { ScreenTitle } from "../model";
import { current, openSection, openTitle, selectFilter } from "../store";
import {
  center,
  columns,
  compact,
  fill,
  gap,
  ink,
  inset,
  radius,
  row,
  tileWidth,
  type,
  width,
} from "../theme";
import { ArtView, Empty } from "../components/Controls";
import { Card } from "../components/Cards";
import { Cinema } from "../components/Hero";
import { type Cell, initials, Ledger, Section } from "../components/Details";
import { FilterBar, onPageEnd, Page } from "../components/Layout";
import { BrowseLoadState } from "../components/BrowseLoadState";

// A person's page joins their library credits with the metadata service's
// biography when it has one. Credited titles supply the backdrop.
export function PersonPage(p: { id: string }) {
  if (untracked(fixtures)) return <Credits id={p.id} />;
  const page = untracked(current);
  // Credits arrive sixty titles at a time; the next ones load as the page nears its end.
  const remote = useBrowseRecords(
    () => ({ view: "person", person: p.id, library_id: page.libraryScope }),
    page,
  );
  onPageEnd(page, remote.loadMore);
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      {remote.model()
        ? <Credits id={p.id} titles={remote.model()!.screens} />
        : <BrowseLoadState state={remote} kind="hero" />}
      <PageEnd state={remote} />
    </View>
  );
}
function Credits(p: { id: string; titles?: ScreenTitle[] }) {
  const page = untracked(current);
  const credits = p.titles
    ? castIndex(p.titles).get(p.id) ?? []
    : creditsOf(p.id).slice().sort((a, b) => b.title.year - a.title.year);
  const who = p.titles ? creditPerson(p.id, credits) : person(p.id);
  const roleOf = (
    c: (typeof credits)[number],
  ) => (c.credit.character ? "Acting" : c.credit.job ?? "Acting");
  const roles = [...new Set(credits.map(roleOf))];
  // Filter by role when someone both acts and works behind the camera.
  const groups = ["All", ...roles];
  const role = () => groups.includes(page.filter) ? page.filter : "All";
  const cells: Cell[] = [
    { label: "Known for", value: who.department ?? roles[0] ?? "Acting" },
    {
      label: "In library",
      value: String(credits.length),
      note: credits.length === 1 ? "title" : "titles",
    },
  ];
  const years = credits.map((c) => c.title.year).filter((y) => !!y);
  if (years.length) {
    const first = Math.min(...years);
    const last = Math.max(...years);
    cells.push({
      label: "Active",
      value: first === last ? String(first) : first + "–" + last,
      note: "in library",
    });
  }
  if (who.born) {
    cells.push(
      { label: "Born", value: longDate(who.born), note: who.birthplace },
      { label: "Age", value: String(age(who.born)), note: who.died ? "at death" : undefined },
    );
  }
  const size = () => {
    const n = columns(width() - inset() * 2, compact() ? 136 : 164);
    return tileWidth(width() - inset() * 2, n);
  };
  const body = (
    <View>
      <View
        style={{
          paddingHorizontal: inset(),
          paddingTop: compact() ? 40 : 120,
          paddingBottom: 28,
          flexDirection: compact() ? "column" : "row",
          alignItems: compact() ? "flex-start" : "flex-end",
          gap: compact() ? 20 : 36,
        }}
      >
        <View
          style={[
            center,
            {
              width: compact() ? 132 : 196,
              aspectRatio: 2 / 3,
              borderRadius: radius.card,
              overflow: "hidden",
            },
          ]}
        >
          {who.photo
            ? <ArtView src={who.photo} position="50% 22%" />
            : (
              <View style={[fill, center, { backgroundColor: ink.raised }]}>
                <Text style={[type.display, { color: ink.muted }]}>{initials(who.name)}</Text>
              </View>
            )}
        </View>
        <View style={{ flex: 1, gap: 14, maxWidth: 720 }}>
          <Text style={[type.mono, { color: ink.accent }]}>
            {["Person", who.department, who.birthplace].filter(Boolean).join("  ·  ").toUpperCase()}
          </Text>
          <Text role="header" style={compact() ? type.page : type.display}>
            {who.name}
          </Text>
          {who.bio
            ? (
              <Text
                style={[type.body, {
                  fontSize: 16,
                  lineHeight: 25,
                  color: ink.text,
                  opacity: 0.88,
                }]}
              >
                {who.bio}
              </Text>
            )
            : (
              <Text style={type.body}>
                No biography available for {who.name} yet. Credits come from your library.
              </Text>
            )}
        </View>
      </View>
      <Ledger cells={cells} />
      <View style={{ paddingTop: 30 }}>
        <Section title="In your library" count={credits.length}>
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
                title="No titles in your library"
                text={who.name + " is not credited on any titles here yet."}
                action="Search library"
                press={() => openSection("Search")}
              />
            )
            : !credits.filter((c) => role() === "All" || roleOf(c) === role()).length
            ? (
              <Empty
                title={"No " + role().toLowerCase() + " credits"}
                text="Switch back to All to see every title."
                action="Show all"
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
    ? <Cinema item={credits[0].title}>{body}</Cinema>
    : <Page flush>{body}</Page>;
}

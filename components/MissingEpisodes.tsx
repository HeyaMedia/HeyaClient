// The aired episodes of a series that are not on the server, under its seasons.
import { computed, signal, Text, untracked, View } from "nsh";
import { request, type Schema } from "../api/client";
import { live } from "../api/live";
import { longDate } from "../library";
import { compact, ink, radius, row, type } from "../theme";
import { Tap } from "./Controls";
import { Section } from "./Details";

type Report = Schema["SeriesMissingEpisodes"];

export interface Line {
  key: string;
  season: number;
  title: string;
  note: string;
}

/** "3, 5–8" for 3, 5, 6, 7 and 8. */
function ranges(numbers: number[]) {
  const runs: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? String(a) : a + "–" + b)).join(", ");
}

/** One line per episode, or one for a season that misses more than four. */
function parts(report: Report): Line[] {
  const seasons = new Map<number, Report["parts"]>();
  for (const part of report.parts) {
    seasons.set(part.season, [...(seasons.get(part.season) ?? []), part]);
  }
  return [...seasons].flatMap(([season, list]) =>
    list.length > 4
      ? [{
        key: "parts-" + season,
        season,
        title: "Season " + season,
        note: list.length + " episodes: " + ranges(list.map((part) => part.number)),
      }]
      : list.map((part) => ({
        key: "part-" + season + "-" + part.number,
        season,
        title: part.name || "Episode " + part.number,
        note: "S" + season + " E" + part.number + "  ·  " + longDate(part.date),
      }))
  );
}

export function missingLines(report: Report): Line[] {
  return [
    ...report.absent_seasons.map((season) => ({
      key: "season-" + season,
      season,
      title: "Season " + season,
      note: "The whole season",
    })),
    ...report.gaps.map((gap) => ({
      key: "gap-" + gap.season,
      season: gap.season,
      title: (gap.numbers.length === 1 ? "Episode " : "Episodes ") + ranges(gap.numbers),
      note: "Season " + gap.season,
    })),
    ...parts(report),
  ].sort((a, b) => a.season - b.season);
}

/** The known missing episodes. A season without any known number counts as none. */
export const missingTotal = (report: Report) =>
  report.parts.length + report.gaps.reduce((sum, gap) => sum + gap.numbers.length, 0);

/** Shows nothing when every aired episode is here, or when the numbering is uncertain. */
export function MissingEpisodes(p: { series: string }) {
  const answer = live(() => request("GET", "/v1/series/{id}/missing", { path: { id: p.series } }));
  const all = computed(() => {
    const report = answer.data();
    return report?.state === "ready" ? missingLines(report) : [];
  });
  const total = computed(() => {
    const report = answer.data();
    return report ? missingTotal(report) : 0;
  });
  const open = signal(false);
  const shown = () => (open() ? all() : all().slice(0, 6));
  return (
    <>
      {all().length
        ? (
          <Section flush title="Not found on this server" count={total() || all().length}>
            <View style={[row, { flexWrap: "wrap", gap: 8, alignItems: "stretch" }]}>
              <Each of={shown()} key={(line) => line.key}>
                {(line) => (
                  <View
                    testID={"missing-" + line().key}
                    accessible
                    accessibilityLabel={line().title + ", " + line().note}
                    style={{
                      width: compact() ? "100%" : 232,
                      gap: 3,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      borderRadius: radius.card,
                      backgroundColor: ink.surface,
                    }}
                  >
                    <Text style={[type.label, { numberOfLines: 1, color: ink.secondary }]}>
                      {line().title}
                    </Text>
                    <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
                      {line().note}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
            {all().length > 6
              ? (
                <Tap
                  id="missing-more"
                  label={open() ? "Show fewer missing episodes" : "Show all missing episodes"}
                  press={() => open.set(!untracked(open))}
                  style={{ alignSelf: "flex-start", paddingVertical: 8 }}
                >
                  <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
                    {open() ? "Show fewer" : "Show all " + all().length}
                  </Text>
                </Tap>
              )
              : null}
          </Section>
        )
        : null}
    </>
  );
}

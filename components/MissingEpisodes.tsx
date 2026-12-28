// The aired episodes of a series that are not on the server, under its seasons.
import { computed, signal, Text, untracked, View } from "nsh";
import { plural, t } from "../i18n";
import { request, type Schema } from "../api/client";
import { live } from "../api/live";
import { longDate, ranges } from "../library";
import { compact, ink, rounding, row, slab, type } from "../theme";
import { Tap } from "./Controls";
import { Section } from "./Details";
import { RequestButton, useRequests } from "./RequestButton";

type Report = Schema["SeriesMissingEpisodes"];

export interface Line {
  key: string;
  season: number;
  title: string;
  note: string;
  /** Nothing of the season is here, so it can be requested. */
  whole?: boolean;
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
        title: t("Season {season}", { season }),
        note: plural(list.length, "{n} episodes: {list}", "{n} episodes: {list}", {
          list: ranges(list.map((part) => part.number)),
        }),
      }]
      : list.map((part) => ({
        key: "part-" + season + "-" + part.number,
        season,
        title: part.name || t("Episode {number}", { number: part.number }),
        note: "S" + season + " E" + part.number + "  ·  " + longDate(part.date),
      }))
  );
}

export function missingLines(report: Report): Line[] {
  return [
    ...report.absent_seasons.map((season) => ({
      key: "season-" + season,
      season,
      title: t("Season {season}", { season }),
      note: t("The whole season"),
      whole: true,
    })),
    ...report.gaps.map((gap) => ({
      key: "gap-" + gap.season,
      season: gap.season,
      title: plural(gap.numbers.length, "Episode {numbers}", "Episodes {numbers}", {
        numbers: ranges(gap.numbers),
      }),
      note: t("Season {season}", { season: gap.season }),
    })),
    ...parts(report),
  ].sort((a, b) => a.season - b.season);
}

/** The known missing episodes. A season without any known number counts as none. */
export const missingTotal = (report: Report) =>
  report.parts.length + report.gaps.reduce((sum, gap) => sum + gap.numbers.length, 0);

/** Shows nothing when every aired episode is here, or when the numbering is uncertain. */
export function MissingEpisodes(p: { series: string; title: string }) {
  useRequests();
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
          <Section flush title={t("Not found on this server")} count={total() || all().length}>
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
                      ...rounding.card,
                      backgroundColor: ink.surface,
                      ...slab(),
                    }}
                  >
                    <Text style={[type.label, { numberOfLines: 1, color: ink.secondary }]}>
                      {line().title}
                    </Text>
                    <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
                      {line().note}
                    </Text>
                    {line().whole
                      ? (
                        <RequestButton
                          id={"season-" + line().season}
                          title={p.title + ", " + line().title}
                          wanted={{ kind: "series", item_id: p.series, seasons: [line().season] }}
                        />
                      )
                      : null}
                  </View>
                )}
              </Each>
            </View>
            {all().length > 6
              ? (
                <Tap
                  id="missing-more"
                  label={open() ? t("Show fewer missing episodes") : t("Show all missing episodes")}
                  press={() => open.set(!untracked(open))}
                  style={{ alignSelf: "flex-start", paddingVertical: 8 }}
                >
                  <Text style={[type.label, { fontSize: 13, color: ink.secondary }]}>
                    {open() ? t("Show fewer") : t("Show all {all}", { all: all().length })}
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

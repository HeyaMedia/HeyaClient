// The third part of Administration › Music analysis: how far the server is with the beats of
// songs, which DJ mixing and the tempo of songs come from.
import { Text, View } from "nsh";
import { plural, t } from "../../i18n";
import { type } from "../../theme";
import type { BeatsProgress } from "../../api/admin";
import { count } from "./format";
import { Badge, Meter, Part } from "./parts";

type Tone = "good" | "fair" | "quiet" | "accent";

function stateOf(state: BeatsProgress["state"]): { label: string; tone: Tone; note?: string } {
  switch (state) {
    case "running":
      return { label: t("Running"), tone: "accent" };
    case "waiting":
      return {
        label: t("Waiting"),
        tone: "quiet",
        note: t("The analysis of songs goes first. The beats follow after it."),
      };
    case "paused":
      return {
        label: t("Paused"),
        tone: "fair",
        note: t("The beats go on when you resume the music analysis in Activity."),
      };
    case "off":
      return {
        label: t("Off"),
        tone: "fair",
        note: t("The model for beats is missing, or its task is off."),
      };
    case "done":
      return { label: t("Done"), tone: "good" };
  }
}

/** Roughly how long the rest takes at the pace of now. */
function rest(p: BeatsProgress) {
  const left = Math.max(0, p.tracks - p.measured);
  if (!left || !p.per_hour || p.state !== "running") return "";
  const hours = left / p.per_hour;
  if (hours < 1) return t("Less than an hour to go.");
  return hours < 48
    ? plural(Math.round(hours), "About {n} hour to go.", "About {n} hours to go.")
    : plural(Math.round(hours / 24), "About {n} day to go.", "About {n} days to go.");
}

export function BeatsPart(p: { beats: BeatsProgress }) {
  const state = () => stateOf(p.beats.state);
  const figures = () =>
    [
      t("{n} of {all} songs", { n: count(p.beats.measured), all: count(p.beats.tracks) }),
      plural(
        [p.beats.steady, count(p.beats.steady)],
        "{n} with a steady beat",
        "{n} with a steady beat",
      ),
      p.beats.per_hour != null && p.beats.state === "running"
        ? plural(
          [p.beats.per_hour, count(p.beats.per_hour)],
          "{n} song per hour",
          "{n} songs per hour",
        )
        : "",
    ].filter(Boolean).join(" · ");
  const note = () => state().note ?? rest(p.beats);
  return (
    <Part
      id="analysis-beats"
      title={t("Beats and tempo")}
      extra={<Badge id="beats-state" label={state().label} tone={state().tone} />}
    >
      <Text style={[type.meta, { lineHeight: 19 }]}>
        {t(
          "Heya finds the beats at the beginning and the end of each song. DJ mixing lays songs on each other with them, and they give the tempo of a song. Songs in a queue go first.",
        )}
      </Text>
      <View style={{ gap: 6 }}>
        <Text testID="beats-figures" style={[type.time, { fontSize: 13 }]}>{figures()}</Text>
        <Meter
          label={t("Songs whose beats are known")}
          fraction={p.beats.tracks ? p.beats.measured / p.beats.tracks : 0}
        />
        {note() ? <Text style={type.meta}>{note()}</Text> : null}
      </View>
    </Part>
  );
}

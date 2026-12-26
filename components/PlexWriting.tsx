// What a write to a playlist in Plex would change, title by title, before anything is written.
import { computed, signal, Text, View } from "nsh";
import { plural, t } from "../i18n";
import type { WriteLine, WritePlan } from "../api/imports";
import { count } from "../pages/admin/format";
import { ink, row, type } from "../theme";
import { Button } from "./Controls";

const step = 50;
const about = (l: WriteLine) => [l.artist, l.album].filter(Boolean).join("  ·  ");

function Lines(p: { id: string; title: string; note?: string; lines: WriteLine[] }) {
  const shown = signal(step);
  // A title can stand in a playlist twice, so a line is known by its place.
  const lines = computed(() =>
    p.lines.slice(0, shown()).map((line, at) => ({ ...line, key: String(at) }))
  );
  const rest = () => p.lines.length - shown();
  return (
    <View testID={p.id} style={{ gap: 4 }}>
      <Text role="header" style={type.label}>
        {p.title + "  " + count(p.lines.length)}
      </Text>
      {p.note ? <Text style={type.meta}>{p.note}</Text> : null}
      <View>
        <Each of={lines()} key={(l) => l.key}>
          {(l) => (
            <View
              style={{ paddingVertical: 8, gap: 2, borderBottomWidth: 1, borderColor: ink.rule }}
            >
              <Text style={[type.label, { numberOfLines: 1 }]}>
                {l().title || t("Unknown title")}
              </Text>
              {about(l())
                ? <Text style={[type.meta, { numberOfLines: 1 }]}>{about(l())}</Text>
                : null}
            </View>
          )}
        </Each>
      </View>
      {rest() > 0
        ? (
          <View style={[row, { paddingTop: 8 }]}>
            <Button
              small
              quiet
              id={p.id + "-more"}
              label={plural(Math.min(step, rest()), "Show {n} more", "Show {n} more")}
              press={() => shown.update((n) => n + step)}
            />
          </View>
        )
        : null}
    </View>
  );
}

/** Whether the plan changes nothing in Plex. */
export const unchanged = (p: WritePlan) => !p.add.length && !p.remove.length && !p.move.length;

export function PlexChanges(p: { plan: WritePlan; back?: boolean }) {
  const here = () =>
    [
      p.plan.here_added ? plural(p.plan.here_added, "{n} song added", "{n} songs added") : "",
      p.plan.here_removed
        ? plural(p.plan.here_removed, "{n} song removed", "{n} songs removed")
        : "",
    ].filter(Boolean).join(", ");
  return (
    <View testID="plex-changes" style={{ gap: 18 }}>
      {unchanged(p.plan)
        ? <Text style={type.body}>{t("Nothing in the Plex playlist needs to change now.")}</Text>
        : null}
      {p.plan.remove.length
        ? <Lines id="plex-remove" title={t("Removed in Plex")} lines={p.plan.remove} />
        : null}
      {p.plan.add.length
        ? <Lines id="plex-add" title={t("Added in Plex")} lines={p.plan.add} />
        : null}
      {!p.back && p.plan.not_there.length
        ? (
          <Lines
            id="plex-not-there"
            title={t("Not found in Plex")}
            note={t("These stay in Heya only.")}
            lines={p.plan.not_there}
          />
        )
        : null}
      {p.plan.move.length
        ? <Lines id="plex-move" title={t("Moved in Plex")} lines={p.plan.move} />
        : null}
      {!p.back && here()
        ? <Text style={type.body}>{t("In Heya, from Plex: {here}.", { here: here() })}</Text>
        : null}
    </View>
  );
}

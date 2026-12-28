// The films of a collection that are not in the library, under its grid.
import { openById } from "./KnownFor";
import { computed, Text, View } from "nsh";
import { capitals, plural, t } from "../i18n";
import type { MissingPart, MissingParts as MissingPartsAnswer } from "../api/collections";
import { compact, ink, radius, rounding, row, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Icon } from "./Icon";
import { RequestButton, useRequests } from "./RequestButton";

function Part(p: { part: MissingPart; width: number }) {
  const note = () => p.part.year ? String(p.part.year) : p.part.released ? "" : t("No date yet");
  return (
    <View style={{ width: p.width, gap: 8, alignItems: "flex-start" }}>
      <View
        testID={"missing-" + p.part.tmdb_id}
        accessible
        accessibilityLabel={p.part.released
          ? t("{title}, {note}, not in your library", {
            title: p.part.title,
            note: note() || t("no date"),
          })
          : t("{title}, {note}, not released yet", {
            title: p.part.title,
            note: note() || t("no date"),
          })}
        style={{ width: p.width, gap: 8 }}
      >
        <View
          style={{
            height: Math.round(p.width * 1.5),
            ...rounding.art,
            overflow: "hidden",
            opacity: 0.55,
          }}
        >
          <ArtView src={p.part.image ?? undefined} radius={radius.art} fallbackIcon="movie" />
        </View>
        <View style={{ gap: 2 }}>
          <Text style={[type.label, { numberOfLines: 1, color: ink.secondary }]}>
            {p.part.title}
          </Text>
          <Text style={[type.meta, { numberOfLines: 1 }]}>
            {p.part.released ? note() : t("{note}  ·  Upcoming", { note: note() })}
          </Text>
        </View>
      </View>
      <RequestButton
        id={"movie-" + p.part.tmdb_id}
        title={p.part.title}
        wanted={{ kind: "movie", tmdb_id: p.part.tmdb_id }}
      />
    </View>
  );
}

/** Above a collection: how much of it is here and watched, and the film to go on with. */
export function CollectionState(p: { answer: () => MissingPartsAnswer | undefined }) {
  const facts = () => {
    const a = p.answer();
    if (!a?.owned) return "";
    return [
      a.total > a.owned
        ? plural(a.total, "{owned} of {n} films here", "{owned} of {n} films here", {
          owned: a.owned,
        })
        : plural(a.owned, "{n} films", "{n} films"),
      a.watched >= a.owned
        ? t("all watched")
        : a.watched
        ? plural(a.watched, "{n} watched", "{n} watched")
        : "",
    ].filter(Boolean).join("  ·  ");
  };
  const next = () => p.answer()?.next;
  return (
    <>
      {facts()
        ? (
          <View testID="collection-state" style={[row, { gap: 14, flexWrap: "wrap" }]}>
            <Text style={[type.meta, { fontSize: 14 }]}>{facts()}</Text>
            {next()
              ? (
                <Tap
                  id="collection-next"
                  label={t("Next: {title}", { title: next()!.title })}
                  press={() => void openById(next()!.item_id)}
                  style={[row, {
                    gap: 6,
                    paddingVertical: 6,
                    paddingHorizontal: 12,
                    borderRadius: radius.round,
                    backgroundColor: ink.selected,
                  }]}
                >
                  <Text style={[type.label, { color: ink.accent }]}>
                    {next()!.year
                      ? t("Next: {title} ({year})", { title: next()!.title, year: next()!.year! })
                      : t("Next: {title}", { title: next()!.title })}
                  </Text>
                  <Icon name="right" size={14} color={ink.accent} />
                </Tap>
              )
              : null}
          </View>
        )
        : null}
    </>
  );
}

/** Shows nothing until the server knows the collection, or when every film is here. */
export function MissingParts(p: { answer: () => MissingPartsAnswer | undefined }) {
  useRequests();
  const answer = p.answer;
  const parts = computed(() => answer()?.parts ?? []);
  const any = computed(() => parts().length > 0);
  const width = () => compact() ? 104 : 124;
  return (
    <>
      {any()
        ? (
          <View testID="missing-parts" style={{ gap: 16, paddingTop: 30 }}>
            <View style={[row, { gap: 10 }]}>
              <Text style={type.section}>{t("Not in your library")}</Text>
              <Text style={[type.mono, { color: ink.muted }]}>
                {capitals(t("{shown} of {all}", { shown: parts().length, all: answer()!.total }))}
              </Text>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 22 }}>
              <Each of={parts()} key={(part) => part.tmdb_id}>
                {(part) => <Part part={part()} width={width()} />}
              </Each>
            </View>
          </View>
        )
        : null}
    </>
  );
}

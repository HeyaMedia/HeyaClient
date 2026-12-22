// The films of a collection that are not in the library, under its grid.
import { computed, Text, View } from "nsh";
import { hydrate } from "../api/catalog";
import type { MissingPart, MissingParts as MissingPartsAnswer } from "../api/collections";
import { openTitle } from "../store";
import { compact, ink, radius, row, type } from "../theme";
import { ArtView, Tap } from "./Controls";
import { Icon } from "./Icon";

function Part(p: { part: MissingPart; width: number }) {
  const note = () => p.part.year ? String(p.part.year) : p.part.released ? "" : "No date yet";
  return (
    <View
      testID={"missing-" + p.part.tmdb_id}
      accessible
      accessibilityLabel={p.part.title + ", " + (note() || "no date") +
        (p.part.released ? ", not in your library" : ", not released yet")}
      style={{ width: p.width, gap: 8 }}
    >
      <View
        style={{
          height: Math.round(p.width * 1.5),
          borderRadius: radius.art,
          overflow: "hidden",
          opacity: 0.55,
        }}
      >
        <ArtView src={p.part.image ?? undefined} radius={radius.art} fallbackIcon="movie" />
      </View>
      <View style={{ gap: 2 }}>
        <Text style={[type.label, { numberOfLines: 1, color: ink.secondary }]}>{p.part.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>
          {p.part.released ? note() : note() + "  ·  Upcoming"}
        </Text>
      </View>
    </View>
  );
}

/** Above a collection: how much of it is here and watched, and the film to go on with. */
export function CollectionState(p: { answer: () => MissingPartsAnswer | undefined }) {
  const facts = () => {
    const a = p.answer();
    if (!a?.owned) return "";
    return [
      a.total > a.owned ? a.owned + " of " + a.total + " films here" : a.owned + " films",
      a.watched >= a.owned ? "all watched" : a.watched ? a.watched + " watched" : "",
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
                  label={"Next: " + next()!.title}
                  press={() => {
                    const id = next()!.item_id;
                    void hydrate([id]).then((model) => {
                      const title = model.titlesOn("results")[0];
                      if (title) openTitle(title);
                    }).catch(() => {});
                  }}
                  style={[row, {
                    gap: 6,
                    paddingVertical: 6,
                    paddingHorizontal: 12,
                    borderRadius: radius.round,
                    backgroundColor: ink.selected,
                  }]}
                >
                  <Text style={[type.label, { color: ink.accent }]}>
                    {"Next: " + next()!.title + (next()!.year ? " (" + next()!.year + ")" : "")}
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
              <Text style={type.section}>Not in your library</Text>
              <Text style={[type.mono, { color: ink.muted }]}>
                {parts().length + " OF " + answer()!.total}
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

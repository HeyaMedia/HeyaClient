// Under the results of a search: titles that the library lacks, to request them.
import { signal, Text, untracked, View } from "nsh";
import { t } from "../i18n";
import { describe } from "../api/client";
import { mayRequest, type Outside, searchOutside, wantedOf } from "../api/requests";
import { compact, ink, radius, rounding, row, type } from "../theme";
import { ArtView, Button } from "./Controls";
import { RequestButton, useRequests } from "./RequestButton";

const keyOf = (one: Outside) => one.kind + "-" + (one.tmdb_id ?? one.record ?? one.release_group);

/** Shows nothing for an account that cannot request titles. */
export function OutsideSearch(p: { words: () => string }) {
  useRequests();
  const found = signal<{ words: string; titles: Outside[] } | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  // Other words make the answer an old one.
  const shown = () => found()?.words === p.words().trim() ? found() : undefined;
  async function look() {
    const words = untracked(p.words).trim();
    if (!words || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      // HeyArr cannot add an album yet.
      const titles = (await searchOutside(words)).titles.filter((one) => one.kind !== "album");
      found.set({ words, titles });
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  const width = () => compact() ? 104 : 124;
  return (
    <>
      {mayRequest() && p.words().trim()
        ? (
          <View testID="outside-search" style={{ gap: 14, alignItems: "flex-start" }}>
            <Text style={type.section}>{t("Not in your library")}</Text>
            {!shown()
              ? (
                <>
                  <Button
                    small
                    id="outside-look"
                    icon="search"
                    label={busy() ? t("Searching…") : t("Search for titles to request")}
                    disabled={busy()}
                    press={() => void look()}
                  />
                  <Text style={[type.meta, { color: ink.muted }]}>
                    {error() || t("Your words go to heya.media.")}
                  </Text>
                </>
              )
              : !shown()!.titles.length
              ? <Text style={type.meta}>{t("Nothing found outside your library.")}</Text>
              : (
                <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 22 }}>
                  <Each of={shown()!.titles} key={keyOf}>
                    {(one) => (
                      <View style={{ width: width(), gap: 8, alignItems: "flex-start" }}>
                        <View
                          style={{
                            width: width(),
                            height: one().kind === "album" ? width() : Math.round(width() * 1.5),
                            ...rounding.art,
                            overflow: "hidden",
                          }}
                        >
                          <ArtView
                            src={one().image ?? undefined}
                            radius={radius.art}
                            fallbackIcon={one().kind === "album" ? "music" : "movie"}
                          />
                        </View>
                        <View style={{ gap: 2, width: width() }}>
                          <Text style={[type.label, { numberOfLines: 2, color: ink.secondary }]}>
                            {one().title}
                          </Text>
                          <Text style={[type.meta, { numberOfLines: 1 }]}>
                            {[one().artist, one().released?.slice(0, 4)].filter(Boolean)
                              .join("  ·  ")}
                          </Text>
                        </View>
                        <View style={row}>
                          <RequestButton
                            id={keyOf(one())}
                            title={one().title}
                            released={one().released}
                            wanted={wantedOf(one())}
                          />
                        </View>
                      </View>
                    )}
                  </Each>
                </View>
              )}
          </View>
        )
        : null}
    </>
  );
}

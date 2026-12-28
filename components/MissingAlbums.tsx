// Under the releases of an artist: the albums and EPs that the library lacks, to request them.
import { computed, signal, Text, View } from "nsh";
import { t } from "../i18n";
import type { Schema } from "../api/client";
import { mayRequest } from "../api/requests";
import { compact, ink, radius, rounding, type } from "../theme";
import { ArtView, Button } from "./Controls";
import { Section } from "./Details";
import { RequestButton, useRequests } from "./RequestButton";

const FEW = 12;

/** Shows nothing for an account that cannot request titles. Singles are left out: most of their
 * songs are on an album. */
export function MissingAlbums(p: { groups: () => Schema["ReleaseGroup"][] }) {
  useRequests();
  const all = signal(false);
  const missing = computed(() =>
    p.groups().filter((g) => g.type !== "Single").flatMap((g) => g.items)
      .filter((one) => !one.album_id)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
  );
  const some = computed(() => mayRequest() && missing().length > 0);
  const shown = () => all() ? missing() : missing().slice(0, FEW);
  const width = () => compact() ? 104 : 124;
  return (
    <>
      {some()
        ? (
          <Section mono title={t("Not in your library")} count={missing().length}>
            <View testID="missing-albums" style={{ gap: 18, alignItems: "flex-start" }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 22 }}>
                <Each of={shown()} key={(one) => one.id}>
                  {(one) => (
                    <View style={{ width: width(), gap: 8, alignItems: "flex-start" }}>
                      <View
                        style={{
                          width: width(),
                          height: width(),
                          ...rounding.art,
                          overflow: "hidden",
                          opacity: 0.55,
                        }}
                      >
                        <ArtView
                          src={one().cover ?? undefined}
                          radius={radius.art}
                          fallbackIcon="music"
                        />
                      </View>
                      <View style={{ gap: 2, width: width() }}>
                        <Text style={[type.label, { numberOfLines: 2, color: ink.secondary }]}>
                          {one().title}
                        </Text>
                        <Text style={[type.meta, { numberOfLines: 1 }]}>
                          {one().date?.slice(0, 4) ?? ""}
                        </Text>
                      </View>
                      <RequestButton
                        id={"album-" + one().id}
                        title={one().title}
                        wanted={{ kind: "album", record: one().id }}
                      />
                    </View>
                  )}
                </Each>
              </View>
              {missing().length > FEW
                ? (
                  <Button
                    small
                    quiet
                    id="more-missing-albums"
                    label={all()
                      ? t("Show fewer")
                      : t("Show all {value}", { value: missing().length })}
                    press={() => all.update((v) => !v)}
                  />
                )
                : null}
            </View>
          </Section>
        )
        : null}
    </>
  );
}

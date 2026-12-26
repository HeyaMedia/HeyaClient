// Songs by how they sound and how fast they are. A mood or tempo opens as a
// list of rules, so it can become a smart playlist.
import { computed, signal, Text, View } from "nsh";
import { plural, t } from "../../i18n";
import { describe, request, type Schema } from "../../api/client";
import { live } from "../../api/live";
import {
  autoArea,
  loadRules,
  smartPreview,
  type SoundField,
  type SoundList,
  soundList,
} from "../../api/smart";
import { liftBox, motion } from "../../components/Cards";
import { Tap } from "../../components/Controls";
import { Heading, Page } from "../../components/Layout";
import { LiquidArt } from "../../components/PlaylistArt";
import { openSection } from "../../store";
import { compact, fill, gap, ink, inset, mainWidth, rounding, row, type } from "../../theme";
import { Retry } from "../../components/Retry";

type Facets = Schema["FacetPage"];
const songs = (n: number) => plural(n, "{n} song", "{n} songs");

const cardWidth = () => {
  const room = mainWidth() - inset() * 2;
  const columns = Math.max(2, Math.floor((room + gap()) / ((compact() ? 158 : 210) + gap())));
  return Math.floor((room - gap() * (columns - 1)) / columns);
};

function SoundCard(p: { list: SoundList; count: number }) {
  const over = signal(false);
  loadRules(p.list);
  const covers = computed(() => [
    ...new Set((smartPreview(p.list.id)?.songs ?? []).flatMap((song) => song.image ?? [])),
  ]);
  return (
    <Tap
      id={p.list.id.replace("/", "-")}
      label={p.list.name + ", " + songs(p.count)}
      press={() => openSection("Music", autoArea(p.list))}
      hover={liftBox()}
      style={[motion, {
        width: cardWidth(),
        boxShadow: ink.coverShadow,
        aspectRatio: 1.5,
        overflow: "hidden",
        ...rounding.card,
        backgroundImage: ink.artFallback,
      }]}
    >
      <View
        style={fill}
        onMouseEnter={() => over.set(true)}
        onMouseLeave={() => over.set(false)}
      >
        <View style={fill}>
          <LiquidArt id={p.list.id} covers={covers()} collage={covers()} still={!over()} />
        </View>
        <View
          style={[fill, {
            backgroundImage: `linear-gradient(to bottom, ${ink.stage}00 25%, ${ink.stage}aa 100%)`,
          }]}
        />
        <View style={[fill, { padding: compact() ? 12 : 16, gap: 3, justifyContent: "flex-end" }]}>
          <Text
            style={{
              fontSize: compact() ? 19 : 23,
              fontWeight: 800,
              letterSpacing: -0.5,
              color: ink.onArt,
              numberOfLines: 1,
            }}
          >
            {p.list.name}
          </Text>
          <Text style={[type.meta, { color: ink.onArt, fontSize: 12 }]}>{songs(p.count)}</Text>
        </View>
      </View>
    </Tap>
  );
}

function SoundSection(
  p: {
    field: SoundField;
    title: string;
    basis: (measured: string, songs: string) => string;
    empty: string;
  },
) {
  const data = live(() =>
    request("GET", "/v1/browse", {
      query: { view: "facets", group: "songs", field: p.field },
    }) as Promise<Facets>
  );
  const lists = computed(() =>
    (data.data()?.values ?? []).map((value) => ({
      list: soundList(p.field, value.id, value.label),
      count: value.count,
    }))
  );
  const covered = () => {
    const page = data.data();
    return page?.songs
      ? p.basis((page.measured ?? 0).toLocaleString(), songs(page.songs))
      : undefined;
  };
  return (
    <View testID={"sound-" + p.field} style={{ gap: 14 }}>
      <Heading title={p.title} mono note={covered()} />
      {data.data()
        ? lists().length
          ? (
            <View style={[row, { flexWrap: "wrap", gap: gap(), alignItems: "flex-start" }]}>
              <Each of={lists()} key={(entry) => entry.list.id}>
                {(entry) => <SoundCard list={entry().list} count={entry().count} />}
              </Each>
            </View>
          )
          : <Text style={[type.body, { maxWidth: 640 }]}>{p.empty}</Text>
        : data.error()
        ? (
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text style={type.body}>{describe(data.error())}</Text>
            <Retry small label={t("Try again")} press={() => void data.refresh()} />
          </View>
        )
        : <Text style={type.body}>{t("Loading…")}</Text>}
    </View>
  );
}

export function Moods() {
  return (
    <Page id="music-moods" restoreAfterLayout>
      <View style={{ gap: 30 }}>
        <View style={{ gap: 6 }}>
          <Text role="header" style={type.page}>{t("Moods and tempo")}</Text>
          <Text style={type.body}>{t("Songs by how they sound, and by how fast they are.")}</Text>
        </View>
        <SoundSection
          field="mood"
          title={t("Moods")}
          basis={(measured, songs) => t("{measured} of {songs} analyzed", { measured, songs })}
          empty={t(
            "No songs have been analyzed yet. An administrator can turn on music analysis for a library.",
          )}
        />
        <SoundSection
          field="tempo"
          title={t("Tempo")}
          basis={(measured, songs) =>
            t("{measured} of {songs} have a tempo in their tags", { measured, songs })}
          empty={t("No songs have a tempo in their tags.")}
        />
      </View>
    </Page>
  );
}

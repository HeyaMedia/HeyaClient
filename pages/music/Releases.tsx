// New and coming albums of the artists that the listener plays or loves.
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, plural, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { shortDay } from "../../i18n/dates";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import { type MusicRelease, musicReleases } from "../../api/releases";
import { SeeAll } from "../../components/BrowseControls";
import { liftBox, motion } from "../../components/Cards";
import { ArtView, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { openById } from "../../components/KnownFor";
import { Page, Rail } from "../../components/Layout";
import { Retry } from "../../components/Retry";
import { openAlbum, openSection } from "../../store";
import {
  cardWidth,
  center,
  compact,
  fill,
  gap,
  ink,
  inset,
  mainWidth,
  radius,
  rounding,
  row,
  type,
} from "../../theme";
import { Segments } from "../settings/controls";
import { albumRecord } from "./Collection";

const quiet = () => 0;
const day = (key: string) => new Date(key + "T12:00:00");
const daysTo = (key: string) => {
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  return Math.round((day(key).getTime() - now.getTime()) / 86_400_000);
};
/** "Today", "In 5 days", "3 days ago", else the date. */
export function when(key: string) {
  const left = daysTo(key);
  if (left === 0) return t("Today");
  if (left === 1) return t("Tomorrow");
  if (left === -1) return t("Yesterday");
  if (left > 0 && left < 14) return plural(left, "In {n} days", "In {n} days");
  if (left < 0 && left > -14) return plural(-left, "{n} days ago", "{n} days ago");
  const at = day(key);
  return shortDay(at.getFullYear(), at.getMonth(), at.getDate());
}

/** Opens the album, or its artist while the library does not have it. */
const open = (of: MusicRelease) => {
  if (!of.album_id) return void openById(of.artist_id);
  const { artist, album } = albumRecord({
    album_id: of.album_id,
    title: of.title,
    year: day(of.date).getFullYear(),
    artist: of.artist,
    artist_id: of.artist_id,
  });
  openAlbum(artist, album);
};

function ReleaseCard(p: { of: MusicRelease; width: number }) {
  const artist = () => p.of.artist_known_as ?? p.of.artist;
  return (
    <Tap
      id={"release-" + p.of.id}
      label={[p.of.title, artist(), when(p.of.date), p.of.album_id ? t("In your library") : ""]
        .filter(Boolean).join(", ")}
      press={() => open(p.of)}
      style={{ width: p.width, gap: 9 }}
    >
      <View
        hoverStyle={liftBox()}
        style={[motion, {
          width: p.width,
          height: p.width,
          ...rounding.art,
          overflow: "hidden",
          boxShadow: ink.coverShadow,
        }]}
      >
        <ArtView src={p.of.cover ?? undefined} fallbackIcon="music" />
        <View style={[fill, { padding: 10, justifyContent: "space-between" }]}>
          <View style={[row, { justifyContent: "space-between" }]}>
            {p.of.type !== "Album" ? <Badge text={fromServer(p.of.type)} /> : <View />}
            {p.of.album_id
              ? (
                <View
                  style={[center, {
                    width: 24,
                    height: 24,
                    borderRadius: radius.round,
                    backgroundColor: ink.badge,
                  }]}
                >
                  <Icon name="check" size={13} color={ink.onArt} />
                </View>
              )
              : null}
          </View>
          <View style={{ alignSelf: "flex-start" }}>
            <Badge text={when(p.of.date)} />
          </View>
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>{p.of.title}</Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{artist()}</Text>
      </View>
    </Tap>
  );
}

const Badge = (p: { text: string }) => (
  <Text
    style={[type.mono, {
      fontSize: 9.5,
      color: ink.onArt,
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 4,
      backgroundColor: ink.badge,
    }]}
  >
    {capitals(p.text)}
  </Text>
);

/** The newest ones on Music's start. Nothing while there are none, or on an older server. */
export function NewReleases() {
  const list = live(() => musicReleases(false), quiet, () => "releases");
  const some = computed(() => !!list.data()?.recent.length);
  return (
    <View>
      {some()
        ? (
          <Rail
            mono
            id="new-releases"
            title={t("New releases")}
            more={() => openSection("Music", "New releases")}
            items={list.data()!.recent.slice(0, 12)}
            keyOf={(one) => one.id}
            itemWidth={cardWidth(mainWidth(), true)}
            extra={
              <SeeAll
                id="see-all-new-releases"
                label={t("New releases")}
                press={() => openSection("Music", "New releases")}
              />
            }
            cell={(one) => <ReleaseCard of={one} width={cardWidth(mainWidth(), true)} />}
          />
        )
        : null}
    </View>
  );
}

/** Both walls. A live list keeps its name, so each choice of kinds has a list of its own. */
function Walls(p: { singles: boolean }) {
  const { singles } = untracked(() => ({ singles: p.singles }));
  const list = live(
    () => musicReleases(singles),
    quiet,
    () => singles ? "releases and singles" : "releases",
  );
  const known = computed(() => !!list.data());
  const none = computed(() =>
    known() && !list.data()!.recent.length && !list.data()!.coming.length
  );
  const width = () => {
    const space = mainWidth() - inset() * 2;
    const many = compact() ? 2 : Math.max(2, Math.floor((space + gap()) / (190 + gap())));
    return Math.floor((space - gap() * (many - 1)) / many);
  };
  const Wall = (p: { id: string; title: string; of: MusicRelease[] }) => (
    <View testID={p.id} style={{ gap: 16 }}>
      <Text style={type.eyebrow}>{capitals(p.title)}</Text>
      <View style={[row, { flexWrap: "wrap", alignItems: "flex-start", gap: gap(), rowGap: 24 }]}>
        <Each
          of={p.of}
          key={(one) =>
            one.id}
        >
          {(one) => <ReleaseCard of={one()} width={width()} />}
        </Each>
      </View>
    </View>
  );
  const coming = computed(() => list.data()?.coming ?? []);
  const recent = computed(() => list.data()?.recent ?? []);
  return (
    <View style={{ gap: 28 }}>
      {list.error() && !known()
        ? (
          <View style={{ gap: 12, alignItems: "flex-start" }}>
            <Text style={type.body}>
              {list.error()!.status === 404
                ? t("This server does not list new releases yet. It needs a newer version.")
                : describe(list.error())}
            </Text>
            <Retry small icon="restart" label={t("Try again")} press={() => list.refresh()} />
          </View>
        )
        : null}
      {none()
        ? (
          <Text style={type.body}>
            {t(
              "Nothing new in the last 90 days. An artist counts after five plays, or once you love them.",
            )}
          </Text>
        )
        : null}
      {coming().length ? <Wall id="coming" title={t("Coming")} of={coming()} /> : null}
      {recent().length ? <Wall id="recent" title={t("Out now")} of={recent()} /> : null}
    </View>
  );
}

const singles = signal(false);
export function ReleasesPage() {
  return (
    <Page id="new-releases-page" restoreAfterLayout>
      <View style={{ gap: 28 }}>
        <View style={{ gap: 14 }}>
          <Text style={compact() ? type.page : type.display}>
            {t("New releases")}
          </Text>
          <Text style={type.body}>{t("From artists that you play or love.")}</Text>
          <Segments
            id="release-kinds"
            name={t("What to show")}
            options={[t("Albums and EPs"), t("Singles too")]}
            value={singles() ? t("Singles too") : t("Albums and EPs")}
            choose={(value) => singles.set(value === t("Singles too"))}
          />
        </View>
        <Each of={[singles()]} key={String}>
          {(on) => <Walls singles={on()} />}
        </Each>
      </View>
    </Page>
  );
}

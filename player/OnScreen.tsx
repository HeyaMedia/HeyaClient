// "Who is on screen?": the people in the picture right now, beside the playing movie or episode.
import { cleanup, computed, Scroll, signal, Text, untracked, View, type ViewStyle } from "nsh";
import { capitals, t } from "../i18n";
import { fromServer } from "../i18n/server";
import { type Live, live } from "../api/live";
import { castOf, type OnScreen, onScreen, peopleAt } from "../api/onScreen";
import { ArtView, Circle, Tap } from "../components/Controls";
import { initials } from "../components/Details";
import { PhoneSheet } from "../components/PhoneSheet";
import type { Playable } from "../library";
import { openPerson, position, stop } from "../store";
import {
  barHeight,
  center,
  compact,
  fill,
  handheld,
  ink,
  inset,
  rounding,
  row,
  type,
} from "../theme";

/** Stays on from one title to the next until somebody closes it. */
export const castShown = signal(false);

interface Face {
  id: string;
  name: string;
  role?: string;
  photo?: string;
}

/** `chrome` lets it come and go with the player's controls. */
export function OnScreenPanel(p: {
  item: Playable;
  file: string;
  chrome: () => ViewStyle;
  /** The space that the controls below take. */
  below: () => number;
}) {
  const id = p.item.episode?.server?.id ?? p.item.video?.server?.id;
  const title = p.item.video?.server?.id;
  // Older servers have no such answer, and then the billed cast shows.
  const found: Live<OnScreen | undefined> = live(
    () => id ? onScreen(id, p.file).catch(() => undefined) : Promise.resolve(undefined),
    () => found.data()?.state === "working" ? 30_000 : 0,
  );
  const known = computed(() => {
    const answer = found.data();
    return !!answer && (answer.state === "ready" || !!answer.people.length);
  });
  const billed = live(() => title ? castOf(title) : Promise.resolve([]));
  const at = computed(() =>
    known() ? peopleAt(found.data()!.people, position() * 1000) : { now: [], near: [] }
  );
  const face = (one: ReturnType<typeof peopleAt>["near"][number]): Face => ({
    id: one.person_id,
    name: one.name,
    role: one.character ?? undefined,
    photo: one.photo ?? undefined,
  });
  const cast = (): Face[] =>
    (billed.data() ?? []).map((one) => ({
      id: one.person,
      name: one.name,
      role: one.character ?? fromServer(one.job),
      photo: typeof one.photo === "string" ? one.photo : undefined,
    }));
  const empty = computed(() => known() && !at().now.length && !at().near.length);
  const people = () => (
    <>
      {known()
        ? (
          <>
            <Faces faces={at().now.map(face)} />
            {empty()
              ? (
                <Text testID="on-screen-nobody" style={[type.meta, { paddingBottom: 8 }]}>
                  {t("Nobody was recognized here.")}
                </Text>
              )
              : null}
            {at().near.length
              ? (
                <Text style={[type.eyebrow, { paddingTop: at().now.length ? 10 : 0 }]}>
                  {capitals(t("Also in this scene"))}
                </Text>
              )
              : null}
            <Faces faces={at().near.map(face)} dim />
          </>
        )
        : null}
      {!known() && !found.loading() || empty() ? <Faces faces={cast()} dim={empty()} /> : null}
    </>
  );
  const working = () => (
    <>
      {found.data()?.state === "working"
        ? (
          <Text style={[type.meta, { fontSize: 11.5 }]}>
            {t("The server is still looking through this video.")}
          </Text>
        )
        : null}
    </>
  );
  if (untracked(handheld)) {
    // A sheet would open again by itself with the next title.
    cleanup(() => castShown.set(false));
    return (
      <PhoneSheet
        label={t("Who is on screen?")}
        title={known() ? t("On screen now") : t("Cast")}
        closeId="on-screen-close"
        close={() => castShown.set(false)}
        scroll
      >
        <View testID="on-screen" style={{ gap: 4, paddingHorizontal: 14 }}>
          {people()}
          {working()}
        </View>
      </PhoneSheet>
    );
  }
  return (
    <View
      testID="on-screen"
      focusable={false}
      onPress={() => {}}
      style={[{
        position: "absolute",
        top: barHeight + 12,
        left: compact() ? 10 : inset(),
        bottom: p.below() + 12,
        width: 300,
        justifyContent: "flex-start",
        pointerEvents: "box-none",
      }, p.chrome()]}
    >
      <View
        style={{
          maxHeight: "100%",
          padding: 14,
          gap: 10,
          ...rounding.card,
          backgroundColor: ink.glass,
          borderWidth: 1,
          borderColor: ink.rule,
        }}
      >
        <View style={[row, { justifyContent: "space-between" }]}>
          <Text style={type.section}>{known() ? t("On screen now") : t("Cast")}</Text>
          <Circle
            id="on-screen-close"
            label={t("Hide who is on screen")}
            icon="close"
            press={() => castShown.set(false)}
          />
        </View>
        <Scroll style={{ flexShrink: 1 }} contentStyle={{ gap: 4 }}>
          {people()}
        </Scroll>
        {working()}
      </View>
    </View>
  );
}

function Faces(p: { faces: Face[]; dim?: boolean }) {
  return (
    <Each of={p.faces} key={(one) => one.id + (one.role ?? "")}>
      {(one) => (
        <Tap
          id={"on-screen-" + one().id}
          label={t("Close the video and open {name}", { name: one().name })}
          press={() => {
            const { id } = one();
            stop();
            openPerson(id);
          }}
          style={[row, { gap: 10, padding: 5, ...rounding.button, opacity: p.dim ? 0.75 : 1 }]}
        >
          <View style={[center, { width: 44, height: 44, borderRadius: 22, overflow: "hidden" }]}>
            {one().photo
              ? <ArtView src={one().photo} position="50% 20%" />
              : (
                <View style={[fill, center, { backgroundColor: ink.raised }]}>
                  <Text style={[type.label, { color: ink.muted }]}>{initials(one().name)}</Text>
                </View>
              )}
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Text style={[type.label, { numberOfLines: 1 }]}>{one().name}</Text>
            {one().role
              ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{one().role}</Text>
              : null}
          </View>
        </Tap>
      )}
    </Each>
  );
}

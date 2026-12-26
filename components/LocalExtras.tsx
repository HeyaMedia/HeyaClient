// Trailers, deleted scenes and other extra videos that are stored with a movie
// or series. They play in a dialog over the page and never change the watch
// state or the queue.
import {
  cleanup,
  effect,
  gpuView,
  Image,
  nativeComponent,
  platform,
  signal,
  Text,
  untracked,
  Video as WebVideo,
  type VideoRef,
  View,
  windowSize,
} from "nsh";
import { Slider } from "nsh/base";
import { later, said, t } from "../i18n";
import { Video, VideoEvents } from "heya-native";
import { useArt } from "../api/artwork";
import { describe, request, server } from "../api/client";
import type { Schema } from "../api/client";
import { live } from "../api/live";
import { seasonName, time } from "../library";
import { paused as mainPaused, volume } from "../store";
import { center, curve, fill, ink, rounding, row, thumbRing, type, width } from "../theme";
import { Circle, Tap } from "./Controls";
import { Icon } from "./Icon";
import { Rail } from "./Layout";
import { Modal } from "./Modal";

type Extra = Schema["Extra"];

const names: Record<Extra["type"], string> = {
  trailer: later("Trailer"),
  featurette: later("Featurette"),
  behind_the_scenes: later("Behind the scenes"),
  deleted_scene: later("Deleted scene"),
  interview: later("Interview"),
  scene: later("Scene"),
  short: later("Short"),
  opening: later("Opening"),
  ending: later("Ending"),
  other: later("Extra"),
};

const note = (extra: Extra) =>
  [
    said(names[extra.type]),
    extra.season == null ? "" : seasonName(extra.season),
  ].filter(Boolean).join("  ·  ");

/** A frame of the video, or its play mark while the server has none. */
function Picture(p: { extra: Extra; accent: string }) {
  const image = useArt(() => p.extra.picture ?? undefined);
  return (
    <View
      style={[center, {
        width: "100%",
        aspectRatio: 16 / 9,
        overflow: "hidden",
        ...rounding.art,
        backgroundColor: ink.raised,
      }]}
    >
      {image() ? <Image src={image()} style={[fill, { objectFit: "cover" }]} /> : null}
      <View
        style={[center, {
          width: 38,
          height: 38,
          borderRadius: 19,
          borderCurve: curve(),
          backgroundColor: image() ? ink.artPill : ink.surface,
        }]}
      >
        <Icon name="play" size={15} color={image() ? ink.onArt : p.accent} />
      </View>
      {p.extra.duration_ms
        ? (
          <View
            style={{
              position: "absolute",
              right: 6,
              bottom: 6,
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 5,
              backgroundColor: ink.artPill,
            }}
          >
            <Text style={[type.time, { fontSize: 11, color: ink.onArt }]}>
              {time(p.extra.duration_ms / 1000)}
            </Text>
          </View>
        )
        : null}
    </View>
  );
}

/** Shows nothing until the server lists at least one extra. */
export function LocalExtras(p: { id: string; accent: string }) {
  // The first read asks the server for missing pictures. A broken file never gets one.
  let reads = 0;
  const data = live(
    () => request("GET", "/v1/items/{id}", { path: { id: p.id } }),
    (): number => untracked(extras).some((extra) => !extra.picture) && reads++ < 8 ? 4000 : 0,
  );
  const extras = (): Extra[] => data.data()?.extras ?? [];
  const open = signal<Extra | null>(null);
  return (
    <>
      {extras().length
        ? (
          <Rail
            flush
            id="extras"
            title={t("On this server")}
            note={String(extras().length)}
            items={extras()}
            itemWidth={220}
            keyOf={(extra) => extra.id}
            cell={(extra) => (
              <Tap
                id={"extra-" + extra.id}
                label={t("Play {title}, {names}", {
                  title: extra.title,
                  names: said(names[extra.type]),
                })}
                press={() => open.set(extra)}
                style={{ gap: 9, ...rounding.art }}
                hover={{ opacity: 0.85 }}
              >
                <Picture extra={extra} accent={p.accent} />
                <View style={{ minWidth: 0, gap: 2 }}>
                  <Text style={[type.title, { fontSize: 13, numberOfLines: 1 }]}>
                    {extra.title}
                  </Text>
                  <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
                    {note(extra)}
                  </Text>
                </View>
              </Tap>
            )}
          />
        )
        : null}
      <Each of={open() ? [open()!] : []} key={(extra) => extra.id}>
        {(extra) => <ExtraPlayer extra={extra()} close={() => open.set(null)} />}
      </Each>
    </>
  );
}

function ExtraPlayer(p: { extra: Extra; close: () => void }) {
  const url = signal("");
  const error = signal("");
  const paused = signal(false);
  const at = signal(0);
  const length = signal((p.extra.duration_ms ?? 0) / 1000);
  const seek = signal<((seconds: number) => void) | undefined>(undefined);
  // One sound at a time. The queue keeps its place.
  mainPaused.set(true);
  let open = true;
  cleanup(() => {
    open = false;
  });
  void request("POST", "/v1/files/{id}/ticket", { path: { id: p.extra.id } }).then(
    (ticket) => {
      if (open) url.set(untracked(server) + ticket.url);
    },
    (e) => {
      if (open) error.set(describe(e));
    },
  );
  const picture = () => {
    const wide = Math.min(1040, width() - 32);
    return Math.min(wide * 9 / 16, windowSize().height - 220);
  };
  const player = { url, error, paused, at, length, seek };
  return (
    <Modal
      label={t("Playing {title}", { title: p.extra.title })}
      eyebrow={note(p.extra)}
      title={p.extra.title}
      closeId="close-extra"
      close={p.close}
      width={1040}
      tall={false}
    >
      <View style={{ gap: 12 }}>
        <View
          style={[center, {
            height: picture(),
            ...rounding.card,
            overflow: "hidden",
            backgroundColor: "#000",
          }]}
        >
          {error()
            ? <Text accessibilityLiveRegion="polite" style={type.body}>{error()}</Text>
            : url()
            ? Video.available() ? <NativePicture {...player} /> : <WebPicture {...player} />
            : <Text style={type.meta}>{t("Opening…")}</Text>}
        </View>
        <View style={[row, { gap: 12, minHeight: 40 }]}>
          <Circle
            id="extra-play"
            label={paused() ? t("Play") : t("Pause")}
            icon={paused() ? "play" : "pause"}
            press={() => {
              if (length() > 0 && at() >= length() - 0.5) seek()?.(0);
              paused.set(!paused());
            }}
          />
          <Text style={type.time}>{time(at())}</Text>
          <Slider
            accessibilityLabel={t("Playback position")}
            style={{ flex: 1, height: 40 }}
            min={0}
            max={Math.max(1, length())}
            value={Math.min(at(), Math.max(1, length()))}
            step={1}
            onChange={(e) => {
              if (typeof e.value === "number") seek()?.(e.value);
            }}
            trackStyle={{ height: 40, justifyContent: "center" }}
            indicatorStyle={{ height: 4, borderRadius: 2, backgroundColor: ink.track }}
            rangeStyle={{ backgroundColor: ink.accent, borderRadius: 2 }}
            thumbStyle={{
              boxShadow: ink.thumbShadow,
              width: 12,
              height: 12,
              backgroundColor: ink.text,
              borderRadius: 6,
              borderCurve: curve(),
            }}
            thumbClass={thumbRing()}
          />
          <Text style={type.time}>{time(length())}</Text>
        </View>
      </View>
    </Modal>
  );
}

interface Playback {
  url: () => string;
  error: { set: (text: string) => void };
  paused: (() => boolean) & { set: (value: boolean) => void };
  at: { set: (seconds: number) => void };
  length: { set: (seconds: number) => void };
  seek: { set: (seek: (seconds: number) => void) => void };
}

const Surface = gpuView<{ session: number }>("heya-native/video", { props: ["session"] });
const EdrSurface = nativeComponent<{ session: number }>("heya-native/edr", { props: ["session"] });

function NativePicture(p: Playback) {
  const id = Video.create();
  if (id == null) {
    p.error.set(t("The video player could not start."));
    return null;
  }
  cleanup(() => Video.dispose(id));
  Video.load(id, untracked(p.url), 0);
  p.seek.set((seconds) => {
    p.at.set(seconds);
    Video.seek(id, seconds);
  });
  effect(() => {
    if (p.paused()) Video.pause(id);
    else Video.play(id);
  });
  effect(() => Video.setVolume(id, volume()));
  return (
    <>
      <Surface session={id} style={fill} />
      {platform.os === "macos"
        ? <EdrSurface session={id} style={[fill, { pointerEvents: "none" }]} />
        : null}
      <VideoEvents
        session={id}
        onTime={(e) => {
          if (Number.isFinite(e.seconds)) p.at.set(e.seconds);
        }}
        onDuration={(e) => p.length.set(e.seconds)}
        onEnd={() => p.paused.set(true)}
        onError={() => p.error.set(t("This video could not be played."))}
      />
    </>
  );
}

function WebPicture(p: Playback) {
  let node: VideoRef | undefined;
  p.seek.set((seconds) => {
    p.at.set(seconds);
    node?.seek(seconds);
  });
  return (
    <WebVideo
      accessible
      accessibilityLabel={t("Extra video")}
      style={[fill, { objectFit: "contain" }]}
      src={p.url()}
      paused={p.paused()}
      volume={volume()}
      progressUpdateInterval={250}
      ref={(ref) => {
        node = ref;
      }}
      onLoad={(e) => p.length.set(e.duration)}
      onProgress={(e) => p.at.set(e.currentTime)}
      onEnd={() => p.paused.set(true)}
      onError={() =>
        p.error.set(t("The browser cannot play this file. Open it in the Heya app instead."))}
    />
  );
}

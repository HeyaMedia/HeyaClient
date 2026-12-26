import {
  type Accessor,
  computed,
  effect,
  linkedSignal,
  platform,
  signal,
  untracked,
  Video,
  type VideoRef,
} from "nsh";
import { t } from "../i18n";
import { hasSelectedSubtitle } from "../api/files";
import type { PlaySource, ServerPlayback } from "../api/library";
import { discardNext, reachedEnd, restartable, streamStart } from "../api/play";
import { paused, position, volume } from "../store";
import { fill } from "../theme";
import { StyledSubtitles } from "./ass/StyledSubtitles";
import { Captions } from "./Captions";

export function endWebVideo(remote: ServerPlayback, duration: number) {
  remote.update(duration, true);
  if (!remote.ended()) paused.set(true);
}

type Dimensions = { width: number; height: number };

interface WebLoad {
  serial: number;
  source: PlaySource;
  node?: VideoRef;
  pendingSeek?: number;
  landing?: { target: number; until: number };
  dimensions?: Dimensions;
}

const sameStream = (a: PlaySource, b: PlaySource) =>
  a.playback.id === b.playback.id && a.url === b.url;

// The browser plays the file itself, or a fragmented MP4 the server starts at
// an offset. Player time 0 is then the stream's start in the file, and the
// store's position, the progress, the markers and Up Next all use file time.
export function webSession(remote: ServerPlayback) {
  // The server's length: a restarted stream's browser only knows it from its offset.
  const duration = signal(untracked(remote.source).duration);
  const buffering = signal(true);
  const error = signal("");
  const attempt = signal(0);
  const captionTime = signal<number | null>(null);
  const captionUrl = computed(() => {
    const { playback: { plan }, subtitleUrl } = remote.source();
    return plan.subtitle_delivery === "cues" && !plan.burn_subtitle && hasSelectedSubtitle(plan)
      ? subtitleUrl
      : undefined;
  });
  // Styled subtitles replace the plain text once their renderer has drawn the same track.
  const styled = computed(() =>
    platform.os === "web" && captionUrl() ? remote.source().styled : undefined
  );
  const hasStyled = computed(() => !!styled());
  const styledDrawn = linkedSignal(() => {
    styled()?.url;
    return "";
  });
  const plainCaptionUrl = computed(() =>
    styled() && styledDrawn() === styled()?.url ? undefined : captionUrl()
  );
  const playRate = signal<{ of: Accessor<number> } | undefined>(undefined);
  const lastTime = linkedSignal<number>(() => captionTime() ?? untracked(position));
  const dimensions = signal<Dimensions | undefined>(undefined);
  let serial = 0;
  const opening = (source: PlaySource, seconds: number): WebLoad => ({
    serial: ++serial,
    source,
    // A restarted stream can begin at the keyframe before the position.
    pendingSeek:
      !restartable(source.playback.plan) || seconds - streamStart(source.playback.plan) > 0.5
        ? seconds
        : undefined,
  });
  const active = signal(opening(untracked(remote.source), untracked(position)));
  const loads = signal([untracked(active)]);
  let staged: WebLoad | undefined;

  effect(() => {
    const next = remote.source();
    const candidate = remote.qualitySwitch?.()?.candidate;
    untracked(() => {
      const previous = active();
      if (!sameStream(next, previous.source)) {
        const start = remote.seekTarget() ?? next.start;
        const promoted = staged && sameStream(next, staged.source) ? staged : undefined;
        const load = promoted ?? opening(next, start);
        staged = undefined;
        active.set(load);
        loads.set([load]);
        position.set(start);
        duration.set(next.duration);
        dimensions.set(load.dimensions);
        captionTime.set(promoted ? start : null);
        error.set("");
        buffering.set(!promoted);
        if (!promoted) attempt.update((n) => n + 1);
      }
      if (candidate && !sameStream(candidate, next)) {
        if (staged && sameStream(candidate, staged.source)) return;
        staged = opening(candidate, candidate.start);
        loads.set([active(), staged]);
      } else if (staged) {
        staged = undefined;
        loads.set([active()]);
      }
    });
  });

  function seekVideo(load: WebLoad, fileTime: number, start: number) {
    if (!load.node) return;
    load.landing = { target: fileTime, until: Date.now() + 2000 };
    load.node.seek(fileTime - start);
    if (load === untracked(active)) captionTime.set(fileTime);
  }

  function seek(seconds: number) {
    if (remote.qualitySwitch?.()) return;
    const load = untracked(active);
    discardNext(untracked(remote.source).playback.id);
    const limit = duration() || seconds;
    const target = Math.max(
      0,
      Math.min(restartable(untracked(remote.source).playback.plan) ? limit - 0.1 : limit, seconds),
    );
    position.set(target);
    remote.update(target);
    if (!restartable(untracked(remote.source).playback.plan)) {
      if (load.pendingSeek !== undefined) load.pendingSeek = target;
      else seekVideo(load, target, 0);
      return;
    }
    // VideoRef does not expose the buffered range. Restart at the requested file time.
    void remote.restartAt(target);
  }

  function renderLoad(
    load: WebLoad,
    rate: Accessor<number>,
    muted: Accessor<boolean>,
    title: string,
  ) {
    const { source } = load;
    const id = source.playback.id;
    const start = streamStart(source.playback.plan);
    const current = () => active() === load;
    const currentTicket = () => untracked(current) && sameStream(untracked(remote.source), source);
    const candidate = () =>
      staged === load && remote.qualitySwitch?.()?.candidate?.playback.id === id;
    const priming = signal(false);
    const failure = t("The browser could not play this stream. Check the connection or try again.");
    return (
      <Video
        testID={current() ? "web-video" : undefined}
        accessible={current()}
        accessibilityLabel={current() ? t("Video: {title}", { title }) : undefined}
        style={[fill, { objectFit: "contain", opacity: current() ? 1 : 0, pointerEvents: "none" }]}
        src={source.url}
        paused={current() ? paused() || !!remote.qualitySwitch?.() : !priming()}
        muted={!current() || muted()}
        volume={volume()}
        rate={current() ? rate() : 1}
        progressUpdateInterval={150}
        ref={(ref) => {
          load.node = ref;
        }}
        onLoad={(e) => {
          const preparing = candidate();
          if (!preparing && !currentTicket()) return;
          // NSH's web host sends flat dimensions, while native hosts use `size`.
          const size = e.size ?? (e as typeof e & Partial<Dimensions>);
          if (size.width && size.height) {
            load.dimensions = { width: size.width, height: size.height };
          }
          const seekAt = load.pendingSeek;
          load.pendingSeek = undefined;
          // The End key can come before the file has loaded: that seek is to the very end.
          if (seekAt && (source.duration <= 0 || seekAt <= source.duration)) {
            seekVideo(
              load,
              seekAt,
              start,
            );
          }
          if (preparing) {
            // Metadata alone cannot confirm a playable stream. Decode silently
            // on the hidden element and promote it after its first progress tick.
            priming.set(true);
            return;
          }
          if (!load.landing) captionTime.set(start);
          dimensions.set(load.dimensions);
          buffering.set(false);
        }}
        onProgress={(e) => {
          if (!Number.isFinite(e.currentTime)) return;
          const seconds = start + e.currentTime;
          if (candidate()) {
            // A stream that starts before the position proves itself there too.
            const early = !restartable(source.playback.plan) && source.start - seconds > 1;
            if (!priming() || early || seconds - source.start > 1) return;
            priming.set(false);
            seekVideo(load, source.start, start);
            remote.qualityReady?.(id);
            return;
          }
          if (
            !currentTicket() || remote.qualitySwitch?.() || remote.seekTarget() !== undefined ||
            load.pendingSeek !== undefined
          ) return;
          if (
            load.landing && Date.now() < load.landing.until &&
            Math.abs(load.landing.target - seconds) > 1
          ) return;
          load.landing = undefined;
          if (untracked(error)) error.set("");
          captionTime.set(seconds);
          position.set(seconds);
          remote.update(seconds);
        }}
        onBuffer={(e) => {
          if (currentTicket() && !remote.qualitySwitch?.()) buffering.set(e.isBuffering);
        }}
        onEnd={() => {
          if (candidate()) {
            remote.qualityReady?.(id, t("The replacement stream ended before it could play."));
            return;
          }
          if (
            !currentTicket() || remote.qualitySwitch?.() || remote.seekTarget() !== undefined ||
            (load.landing && Date.now() < load.landing.until &&
              load.landing.target + 1.5 < duration())
          ) return;
          captionTime.set(null);
          if (duration() > 0 && untracked(position) + 1.5 < duration()) {
            buffering.set(false);
            error.set(t("The stream ended early. Try again to continue watching."));
            return;
          }
          reachedEnd(id, duration());
          endWebVideo(remote, duration());
        }}
        onError={() => {
          if (candidate()) {
            remote.qualityReady?.(id, failure);
            return;
          }
          if (!currentTicket()) return;
          captionTime.set(null);
          error.set(failure);
          buffering.set(false);
        }}
      />
    );
  }

  return {
    duration,
    dimensions,
    buffering,
    error,
    attempt,
    seek,
    retry() {
      void remote.restartAt(position());
    },
    renderCaptions(height: Accessor<number>, controlsInset: Accessor<number>) {
      return (
        <>
          {hasStyled()
            ? (
              <StyledSubtitles
                track={styled}
                time={lastTime}
                playing={() =>
                  !paused() && !buffering() && !remote.qualitySwitch?.() &&
                  captionTime() != null}
                rate={() => playRate()?.of() ?? 1}
                videoWidth={() => dimensions()?.width ?? 0}
                videoHeight={() => dimensions()?.height ?? 0}
                onDrawn={(url) => styledDrawn.set(url)}
              />
            )
            : null}
          <Captions
            url={plainCaptionUrl}
            fileTime={captionTime}
            height={height}
            controlsInset={controlsInset}
          />
        </>
      );
    },
    render(rate: Accessor<number>, muted: Accessor<boolean>, title: string) {
      playRate.set({ of: rate });
      return (
        <Each of={loads()} key={(load) => String(load.serial)}>
          {(load) => renderLoad(untracked(load), rate, muted, title)}
        </Each>
      );
    },
  };
}

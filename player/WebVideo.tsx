import { Video, computed, effect, signal, untracked, type Accessor, type VideoRef } from "nsh";
import { hasSelectedSubtitle } from "../api/files";
import type { ServerPlayback } from "../api/library";
import { discardNext, reachedEnd, restartable, streamStart } from "../api/play";
import { paused, position, volume } from "../store";
import { fill } from "../theme";
import { Captions } from "./Captions";

export function endWebVideo(remote: ServerPlayback, duration: number) {
  remote.update(duration, true);
  if (!remote.ended()) paused.set(true);
}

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
    return plan.subtitle_delivery === "cues" && !plan.burn_subtitle && hasSelectedSubtitle(plan) ? subtitleUrl : undefined;
  });
  let node: VideoRef | undefined;
  // A restarted stream already begins at its offset; a file seeks to the server's start.
  const opening = () => (restartable(untracked(remote.source).playback.plan) ? undefined : untracked(position));
  let pendingSeek: number | undefined = opening();
  let landing: { target: number; until: number } | undefined;

  // The next part, a renewed ticket or other tracks open a new element at
  // the server's start.
  let shown = untracked(remote.source);
  effect(() => {
    const next = remote.source();
    if (next.playback.id === shown.playback.id && next.url === shown.url) return;
    shown = next;
    untracked(() => {
      position.set(remote.seekTarget() ?? next.start);
      duration.set(next.duration);
      pendingSeek = opening();
      landing = undefined;
      captionTime.set(null);
      node = undefined;
      error.set("");
      buffering.set(true);
      attempt.update((n) => n + 1);
    });
  });

  function seekVideo(fileTime: number, start: number) {
    if (!node) return;
    landing = { target: fileTime, until: Date.now() + 2000 };
    node.seek(fileTime - start);
    // The browser's progress timer stops while paused.
    captionTime.set(fileTime);
  }

  function seek(seconds: number) {
    discardNext(untracked(remote.source).playback.id);
    const limit = duration() || seconds;
    const target = Math.max(0, Math.min(restartable(untracked(remote.source).playback.plan) ? limit - 0.1 : limit, seconds));
    position.set(target);
    remote.update(target);
    if (!restartable(untracked(remote.source).playback.plan)) {
      if (pendingSeek !== undefined) pendingSeek = target;
      else seekVideo(target, 0);
      return;
    }
    // VideoRef does not expose the buffered range. Restart at the requested file time.
    void remote.restartAt(target);
  }

  return {
    duration,
    buffering,
    error,
    attempt,
    seek,
    retry() {
      void remote.restartAt(position());
    },
    renderCaptions(height: Accessor<number>, controlsInset: Accessor<number>) {
      return <Captions url={captionUrl} fileTime={captionTime} height={height} controlsInset={controlsInset} />;
    },
    render(rate: Accessor<number>, muted: Accessor<boolean>, title: string) {
      const source = untracked(remote.source);
      const start = streamStart(source.playback.plan);
      const version = untracked(attempt);
      const current = () => untracked(remote.source).playback.id === source.playback.id && untracked(attempt) === version;
      return (
        <Video
          testID="web-video"
          accessible
          accessibilityLabel={"Video: " + title}
          style={[fill, { objectFit: "contain" }]}
          src={source.url}
          paused={paused()}
          muted={muted()}
          volume={volume()}
          rate={rate()}
          progressUpdateInterval={150}
          ref={(ref) => { if (current()) node = ref; }}
          onLoad={() => {
            if (!current()) return;
            const seekAt = pendingSeek;
            pendingSeek = undefined;
            if (seekAt && seekAt < duration()) seekVideo(seekAt, 0);
            else captionTime.set(start);
            buffering.set(false);
          }}
          onProgress={(e) => {
            if (!current() || remote.seekTarget() !== undefined || pendingSeek !== undefined || !Number.isFinite(e.currentTime)) return;
            const time = start + e.currentTime;
            if (landing && Date.now() < landing.until && Math.abs(landing.target - time) > 1) return;
            landing = undefined;
            if (untracked(error)) error.set("");
            captionTime.set(time);
            position.set(time);
            remote.update(time);
          }}
          onBuffer={(e) => { if (current()) buffering.set(e.isBuffering); }}
          onEnd={() => {
            if (!current() || remote.seekTarget() !== undefined || (landing && Date.now() < landing.until && landing.target + 1.5 < duration())) return;
            captionTime.set(null);
            if (duration() > 0 && untracked(position) + 1.5 < duration()) {
              buffering.set(false);
              error.set("The stream ended early. Try again to continue watching.");
              return;
            }
            reachedEnd(source.playback.id, duration());
            endWebVideo(remote, duration());
          }}
          onError={() => {
            if (!current()) return;
            captionTime.set(null);
            error.set("The browser could not play this stream. Check the connection or try again.");
            buffering.set(false);
          }}
        />
      );
    },
  };
}

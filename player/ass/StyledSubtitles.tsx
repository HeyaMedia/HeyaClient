// Styled (ASS) subtitles in the browser. `host.js` draws them; native players use libass in mpv.
import { type Accessor, nativeComponent } from "nsh";
import script from "./vendor/subtitles-octopus.js?url";
import worker from "./vendor/subtitles-octopus-worker.js?url";
import wasm from "./vendor/subtitles-octopus-worker.wasm?url";
import font from "./vendor/default.woff2?url";

interface Engine {
  script: string;
  worker: string;
  wasm: string;
  font: string;
}

const engine: Engine = { script, worker, wasm, font };

const Layer = nativeComponent<
  {
    engine: Engine;
    src: string;
    fonts: string;
    time: number;
    playing: boolean;
    rate: number;
    videoWidth: number;
    videoHeight: number;
  },
  { ready: { src: string }; failed: { src: string } }
>("heya.ass-subtitles", {
  props: ["engine", "src", "fonts", "time", "playing", "rate", "videoWidth", "videoHeight"],
  events: ["ready", "failed"],
});

export interface StyledTrack {
  url: string;
  fontsUrl: string;
}

export function StyledSubtitles(p: {
  track: Accessor<StyledTrack | undefined>;
  /** Seconds in the file, not in a restarted stream. */
  time: Accessor<number>;
  playing: Accessor<boolean>;
  rate: Accessor<number>;
  videoWidth: Accessor<number>;
  videoHeight: Accessor<number>;
  onDrawn: (url: string) => void;
}) {
  return (
    <Layer
      testID="web-styled-captions"
      style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, pointerEvents: "none" }}
      engine={engine}
      src={p.track()?.url ?? ""}
      fonts={p.track()?.fontsUrl ?? ""}
      time={p.time()}
      playing={p.playing()}
      rate={p.rate()}
      videoWidth={p.videoWidth()}
      videoHeight={p.videoHeight()}
      onReady={(e) => p.onDrawn(e.src)}
      onFailed={() => p.onDrawn("")}
    />
  );
}

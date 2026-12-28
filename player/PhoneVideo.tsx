// What the video player adds on a phone: big buttons in the middle of the picture, and a tap on
// each side of it that jumps when it comes twice.
import { cleanup, signal, Text, View, type ViewStyle } from "nsh";
import { t } from "../i18n";
import { Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { paused, togglePause } from "../store";
import { center, fill, ink, radius, row, type } from "../theme";

const STEP = 10;
/** So long after a tap a second one belongs to it. */
const TWICE = 280;

export function phoneTaps(p: {
  width: () => number;
  /** The controls stood there before the finger came down. */
  shown: () => boolean;
  hide: () => void;
  jump: (seconds: number) => void;
}) {
  /** Seconds of the running series of jumps: 30 after three of them. */
  const jumped = signal(0);
  let last = 0;
  let side = 0;
  let single: ReturnType<typeof setTimeout> | undefined;
  let gone: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    clearTimeout(single);
    clearTimeout(gone);
  });
  function tap(x: number) {
    const now = Date.now();
    const at = x < p.width() * 0.38 ? -1 : x > p.width() * 0.62 ? 1 : 0;
    const twice = now - last < TWICE && at === side;
    const going = jumped() !== 0 && at !== 0 && Math.sign(jumped()) === at;
    clearTimeout(single);
    last = now;
    side = at;
    if (at && (twice || going)) {
      jumped.set(going ? jumped() + at * STEP : at * STEP);
      p.jump(at * STEP);
      clearTimeout(gone);
      gone = setTimeout(() => jumped.set(0), 700);
      return;
    }
    if (p.shown()) single = setTimeout(p.hide, TWICE);
  }
  const mark = () => (
    <>
      {jumped()
        ? (
          <View
            style={[center, {
              position: "absolute",
              top: 0,
              bottom: 0,
              width: "38%",
              left: jumped() < 0 ? 0 : undefined,
              right: jumped() > 0 ? 0 : undefined,
              pointerEvents: "none",
            }]}
          >
            <View
              style={[center, {
                gap: 4,
                width: 96,
                height: 96,
                borderRadius: 48,
                backgroundColor: ink.artPill,
              }]}
            >
              <Icon name={jumped() < 0 ? "skipBack" : "skipForward"} size={30} color={ink.onArt} />
              <Text style={[type.label, { color: ink.onArt }]}>
                {(jumped() > 0 ? "+" : "−") + Math.abs(jumped()) + " s"}
              </Text>
            </View>
          </View>
        )
        : null}
    </>
  );
  return { tap, mark, jumping: () => jumped() !== 0 };
}

/** The three buttons in the middle. They come and go with the other controls. */
export function PhoneTransport(p: { chrome: ViewStyle; jump: (seconds: number) => void }) {
  const side = (by: number) => (
    <Tap
      id={by < 0 ? "video-back" : "video-forward"}
      label={by < 0 ? t("Back 10 seconds") : t("Forward 10 seconds")}
      press={() => p.jump(by * STEP)}
      style={[center, {
        width: 58,
        height: 58,
        borderRadius: radius.round,
        backgroundColor: ink.artPill,
      }]}
    >
      <Icon name={by < 0 ? "skipBack" : "skipForward"} size={34} color={ink.onArt} />
      <Text style={[type.label, { position: "absolute", fontSize: 10, color: ink.onArt }]}>
        {STEP}
      </Text>
    </Tap>
  );
  return (
    <View
      style={[fill, center, p.chrome, {
        // Between the buttons, a tap goes to the picture.
        pointerEvents: p.chrome.pointerEvents === "none" ? "none" : "box-none",
      }]}
    >
      <View style={[row, { gap: 34 }]}>
        {side(-1)}
        <Tap
          id="play-pause"
          label={paused() ? t("Play") : t("Pause")}
          press={togglePause}
          style={[center, {
            width: 78,
            height: 78,
            borderRadius: 39,
            backgroundColor: ink.artPill,
          }]}
        >
          <Icon name={paused() ? "play" : "pause"} size={36} color={ink.onArt} />
        </Tap>
        {side(1)}
      </View>
    </View>
  );
}

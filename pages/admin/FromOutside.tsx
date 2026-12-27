// Administration › Network › From outside: how devices that are not at home get in, and how much
// they may use.
import { signal, Text, untracked, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import { describe } from "../../api/client";
import { live, onNews } from "../../api/live";
import { type OutsideLimits, readStreamLimits, setStreamLimits } from "../../api/outside";
import type { StreamLimits as Limits } from "../../api/outside";
import { musicBitrates, pictureLimits } from "../../preferences";
import { type } from "../../theme";
import { OwnCertificate } from "./Certificate";
import { OwnDomain } from "./Domain";
import { Limit, mbps } from "./EditUser";
import { count } from "./format";
import { Explain, outcome, Panel, Part, Pending } from "./parts";
import { RouterPort } from "./RouterPort";
import { SecureConnections } from "./SecureConnections";

const lasting = (minutes: number) =>
  minutes % 60
    ? plural(minutes, "{n} minute", "{n} minutes")
    : plural(minutes / 60, "{n} hour", "{n} hours");

function StreamLimits() {
  const say = outcome();
  const state = live(readStreamLimits, onNews, () => "stream-limits");
  const busy = signal(false);
  async function save(part: Partial<Limits>) {
    const now = untracked(state.data);
    if (!now || untracked(busy)) return;
    busy.set(true);
    try {
      state.set(await setStreamLimits({ ...now, ...part }));
      say.say(t("Saved."));
    } catch (e) {
      say.say(describe(e), "poor");
    } finally {
      busy.set(false);
    }
  }
  const outside = (part: OutsideLimits) =>
    void save({ outside: { ...untracked(state.data)!.outside, ...part } });
  return (
    <View style={{ gap: 28 }}>
      {state.error()?.status === 404
        ? null
        : <Pending live={state} id="outside-limits" what={t("the limits")} />}
      {state.data()
        ? (
          <Part id="outside-limits" title={t("Limits outside your home")}>
            <Text style={type.meta}>
              {sentences(
                t("They keep your internet connection free. At home nothing changes."),
                t(
                  "An account can have its own limits, under Users. Administrators have none.",
                ),
              )}
            </Text>
            <Limit
              id="outside-height"
              label={t("Best video picture")}
              none={t("Original")}
              values={[2160, ...pictureLimits]}
              value={state.data()!.outside.max_video_height}
              say={(n) => n === 2160 ? "4K" : n + "p"}
              change={(max_video_height) => outside({ max_video_height })}
            />
            <Limit
              id="outside-video"
              label={t("Most data for video")}
              none={t("No limit")}
              values={[20000, 8000, 4000, 2000]}
              value={state.data()!.outside.max_video_kbps}
              say={mbps}
              change={(max_video_kbps) => outside({ max_video_kbps })}
            />
            <Limit
              id="outside-music"
              label={t("Best music quality")}
              none={t("Original")}
              values={musicBitrates}
              value={state.data()!.outside.max_music_kbps}
              say={mbps}
              change={(max_music_kbps) => outside({ max_music_kbps })}
            />
            <Limit
              id="outside-streams"
              label={t("Devices that play at once, for each account")}
              none={t("No limit")}
              values={[1, 2, 3, 5]}
              value={state.data()!.outside.max_streams}
              say={count}
              change={(max_streams) => outside({ max_streams })}
            />
          </Part>
        )
        : null}
      {state.data()
        ? (
          <Part id="pause-limit" title={t("Paused videos")}>
            <Text style={type.meta}>
              {t(
                "Heya can end a video that stays paused, at home and outside. The place in it is kept. Music, audiobooks and podcasts never end this way.",
              )}
            </Text>
            <Limit
              id="pause"
              label={t("End a paused video after")}
              none={t("Never")}
              values={[30, 60, 180, 720]}
              value={state.data()!.pause_minutes}
              say={lasting}
              change={(pause_minutes) => void save({ pause_minutes })}
            />
          </Part>
        )
        : null}
      {say.view("outside-outcome")}
    </View>
  );
}

export function FromOutsidePanel() {
  return (
    <Panel wide>
      <Explain
        id="outside-about"
        text={[
          t("Here you let devices in that are not at home. You need https for that, and a port that is open at your router."),
          t("Start with a domain or a certificate. Then require https, and open the port."),
        ]}
      />
      <OwnDomain />
      <OwnCertificate />
      <SecureConnections />
      <RouterPort />
      <StreamLimits />
    </Panel>
  );
}

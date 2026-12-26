// A followed show's own switch for system notifications, while they are on.
import { computed, View } from "nsh";
import { t } from "../i18n";
import { podcastNotices, quietShows, setShowNotices } from "../api/podcastNotices";
import { isSubscribed } from "../api/podcasts";
import { SwitchChoice } from "../pages/settings/controls";

export function ShowNotices(p: { show: string }) {
  const on = computed(() => podcastNotices() && isSubscribed(p.show));
  return (
    <View>
      {on()
        ? (
          <SwitchChoice
            id="show-notices"
            name={t("Notify me")}
            description={t("A notification for a new episode of this show.")}
            checked={!quietShows().includes(p.show)}
            change={(value) => setShowNotices(p.show, value)}
          />
        )
        : null}
    </View>
  );
}

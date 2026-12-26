import { t } from "../i18n";
import { detailOf, latest } from "../api/catalog";
import { episodeCode } from "../api/library";
import { time } from "../library";
import type { Episode, ScreenTitle, Season } from "../model";
import type { HeroPlayback } from "../components/Hero";
import { playRoot } from "../store";

/** Display the server's pick and send the page's own ID when Play is pressed. */
export function detailPlayback(
  title: ScreenTitle,
  root: ScreenTitle | Season | Episode,
  context?: Season,
): HeroPlayback {
  const primary = detailOf(root)?.view.primary;
  const next = latest(root.server)?.next;
  const code = episodeCode(primary ?? next);
  const target = primary?.item_id ?? next?.id;
  const episodeTitle = next?.id === target
    ? next?.title
    : title.kind === "movie"
    ? undefined
    : title.seasons.find((season) => season.number === primary?.season)?.episodes.find((episode) =>
      episode.id === target
    )?.title;
  const subtitle = [code, episodeTitle].filter(Boolean).join("  ·  ");
  if (!primary) return { subtitle };
  const resumed = primary.action === "resume";
  const shortLabel = resumed ? t("Resume") : primary.action === "replay" ? t("Replay") : t("Play");
  const label = resumed && primary.position_ms != null
    ? t("Resume at {position}", { position: time(primary.position_ms / 1000) })
    : primary.action === "play" && code
    ? t("Play episode")
    : shortLabel;
  return {
    subtitle,
    action: {
      label,
      shortLabel,
      detail: code || undefined,
      play: () =>
        playRoot(
          title,
          root.id,
          primary.action === "replay" ? "start" : "resume",
          context,
          root.server?.video_versions,
        ),
      restart: resumed
        ? () => playRoot(title, primary.item_id, "start", context, root.server?.video_versions)
        : undefined,
    },
  };
}

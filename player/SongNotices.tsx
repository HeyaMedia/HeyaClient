// Names a new song in a system notification while another app is in front.
import { computed, effect, Notifications, signal, untracked } from "nsh";
import { focusedWindow } from "nsh/desktop";
import { t } from "../i18n";
import { songArtist } from "../library";
import { paused, playing, spoken } from "../store";
import { songNotices } from "../preferences";

const id = "song";
/** Skipping through a queue names only the song that stays. */
const SETTLE = 1000;

/** Asks the system for permission. Returns what is in the way, or nothing. */
export async function allowSongNotices(): Promise<string> {
  const answer = await Notifications.requestPermission().catch(() => "unavailable");
  if (answer === "granted") return "";
  return answer === "unavailable"
    ? t("This system shows no notifications for Heya.")
    : t("Notifications are off for Heya. Turn them on in the system settings.");
}

/** `away`: another app is in front. */
export function SongNotices(p: { away?: () => boolean }) {
  const away = p.away ?? (() => !focusedWindow());
  const song = computed(() => {
    const item = playing();
    return songNotices() && item && !item.video && !item.serverVideo && !item.live && !spoken(item)
      ? item.id
      : "";
  });
  const shown = signal(false);
  effect(() => {
    if (!song()) {
      if (untracked(shown)) void Notifications.close(id).catch(() => {});
      return;
    }
    const timer = setTimeout(() => {
      const item = untracked(playing);
      if (!item || untracked(paused) || !untracked(away)) return;
      const body = [songArtist(item), item.album?.title].filter(Boolean).join("  ·  ");
      void Notifications.show({ id, title: item.title, body, silent: true })
        .then(shown.set, () => {});
    }, SETTLE);
    return () => clearTimeout(timer);
  });
  return null;
}

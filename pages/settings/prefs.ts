// Signed-in sessions hydrate preferences by account. Hardware profiles
// and the TV layout belong to this client in both modes.
import { chooseLanguage } from "../../i18n/choice";
import {
  batch,
  cleanup,
  effect,
  lifecycle,
  platform,
  setColorScheme,
  setFontScale,
  type Signal,
  signal,
  Storage,
  untracked,
} from "nsh";
import { Accessibility } from "heya-native";
import { Audio } from "../../player/audio";
import { validCorrection } from "../../api/autoEq";
import { podcastNotices, quietShows } from "../../api/podcastNotices";
import { OutputDevice } from "../../components/OutputEqualizer";
import {
  ambient,
  audioLanguage,
  autoplay,
  backdropBlur,
  backdropDarkest,
  backdropDefaults,
  backdropLightest,
  backdropShown,
  bannerHeight,
  bannerHeights,
  bannerTrailer,
  compactGrid,
  forgetChosenRates,
  lyricsRomaji,
  lyricsTranslation,
  skipIntros,
  skipPreviews,
  subtitleFormat,
  subtitles,
  subtitlesForeignOnly,
  volume,
} from "../../store";
import {
  audioOutput,
  bands,
  crossfade,
  equalizer,
  type OutputEqualizerProfile,
  outputProfiles,
  outputProfilesReady,
} from "../../player/sound";
import {
  autoUpdates,
  bass,
  comparing,
  crossfeed,
  djMixing,
  homeBanner,
  homeRows,
  loudnessMode,
  loudnessTarget,
  musicBitrates,
  musicQuality,
  normalize,
  pictureLimit,
  pictureLimits,
  preferredEdition,
  songInfoTab,
  songNotices,
  songsAhead,
  songSpace,
  subtitleSize,
  subtitleStyle,
  textScale,
} from "../../preferences";
import {
  fit,
  flow,
  leading,
  paperName,
  spread,
  textSize,
  typeface,
} from "../../components/reader/settings";
import { chosenKeys, readKeys } from "../../shell/hotkeys";
import { seenUpdate } from "../../shell/updates";
import { restore, restored, sessionVersion, signedIn } from "../../api/client";
import { homeBanners, isSubtitleStyle } from "../../api/profile";
import { discord, readDiscord, turnDiscord } from "../../player/Discord";
import { keepProfile, syncSection } from "../../api/userState";
import {
  accent,
  appearanceChoices,
  corners,
  defaultTransparency,
  isAccent,
  light,
  motion,
  squircles,
  surface,
  systemSolid,
  transparency,
  tv,
  tvLayout,
  tvTextScale,
} from "../../theme";

const key = "heya.settings";
// The TV layout belongs to this device in both modes: it never syncs, so a
// phone does not switch to it because the living-room box did.
const deviceKey = "heya.device";
/** Songs after the playing one to keep on this device. */
export const songsAheadChoices = [3, 5, 10, 20];
/** Space for songs on this device, in GB; 0 is off. */
export const songSpaceChoices = [0, 1, 2, 5, 10, 25, 50];
const outputKey = "heya.output-equalizers.v1";

function readOutputProfiles(text: string | null) {
  const saved = JSON.parse(text ?? "{}");
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const profiles: [string, OutputEqualizerProfile][] = [];
  for (const [id, value] of Object.entries<OutputEqualizerProfile>(saved)) {
    if (!value || id.length < 1 || id.length > 1024) continue;
    const { tone, correction } = value;
    const keepTone = tone && typeof tone.on === "boolean" && typeof tone.preset === "string" &&
      Array.isArray(tone.gains) && tone.gains.length === bands.length &&
      tone.gains.every((gain) => Number.isFinite(gain) && gain >= -12 && gain <= 12);
    const keepCorrection = correction && typeof correction.enabled === "boolean" &&
      typeof correction.name === "string" && typeof correction.target === "string" &&
      typeof correction.measurement === "string" && validCorrection(correction.profile);
    if (keepTone || keepCorrection) {
      profiles.push([id, {
        tone: keepTone ? tone : undefined,
        correction: keepCorrection ? correction : undefined,
      }]);
    }
  }
  return Object.fromEntries(profiles);
}

// Each setting by a stable name. Renaming one forgets its saved value.
const kept: Record<string, Signal<any>> = {
  accent,
  surface,
  corners,
  motion,
  compactGrid,
  ambient,
  bannerHeight,
  bannerTrailer,
  textScale,
  homeBanner,
  homeRows,
  audioLanguage,
  subtitleFormat,
  subtitles,
  subtitlesForeignOnly,
  subtitleSize,
  subtitleStyle,
  autoplay,
  skipIntros,
  skipPreviews,
  lyricsRomaji,
  lyricsTranslation,
  preferredEdition,
  crossfade,
  normalize,
  loudnessMode,
  loudnessTarget,
  crossfeed,
  bass,
  equalizer,
  paperName,
  typeface,
  textSize,
  leading,
  flow,
  fit,
  spread,
};
const defaults: Record<string, unknown> = Object.fromEntries(
  Object.entries(kept).map(([k, s]) => [k, untracked(s)]),
);

/** A saved value of the same kind as the default, or undefined. */
function valid(name: string, value: unknown) {
  if (name === "accent") return isAccent(value) ? value : undefined;
  if (name === "homeBanner") {
    return homeBanners.some((choice) => choice === value) ? value : undefined;
  }
  if (name === "bannerHeight") {
    return (bannerHeights as readonly unknown[]).includes(value) ? value : undefined;
  }
  if (name === "subtitleStyle") return isSubtitleStyle(value) ? value : undefined;
  const base = defaults[name];
  if (Object.hasOwn(appearanceChoices, name)) {
    const options: readonly string[] = appearanceChoices[name as keyof typeof appearanceChoices];
    return typeof value === "string" && options.includes(value) ? value : undefined;
  }
  if (Array.isArray(base)) return Array.isArray(value) ? value : undefined;
  if (base && typeof base === "object") {
    return value && typeof value === "object" && !Array.isArray(value)
      ? { ...base, ...value }
      : undefined;
  }
  return typeof value === typeof base ? value : undefined;
}

function apply(text: string | null) {
  if (!text) return;
  let saved: Record<string, unknown>;
  try {
    saved = JSON.parse(text);
  } catch {
    return;
  }
  for (const [name, s] of Object.entries(kept)) {
    let value = valid(name, saved[name]);
    if (name === "homeRows" && Array.isArray(value)) {
      // Keep rows added since the save, and drop rows that no longer exist.
      const known = (defaults.homeRows as { id: string }[]).map((r) => r.id);
      const rows = (value as { id: string; shown: boolean }[]).filter((r) => known.includes(r.id));
      // A row added since goes after the row it follows by default.
      known.forEach((id, i) => {
        if (rows.some((r) => r.id === id)) return;
        const before = known.slice(0, i).findLast((k) => rows.some((r) => r.id === k));
        rows.splice(rows.findIndex((r) => r.id === before) + 1, 0, { id, shown: true });
      });
      value = rows;
    }
    if (value !== undefined) s.set(value);
  }
  // Before the slider, "Reduce transparency" was a setting of the account.
  if (saved.reduceTransparency === true && untracked(transparency) === undefined) {
    transparency.set(0);
  }
}

function resetKept() {
  for (const [name, s] of Object.entries(kept)) s.set(defaults[name]);
}
/** Puts every setting back to its default, the TV layout too; the next write saves that. */
export function resetSettings() {
  void chooseLanguage();
  batch(() => {
    resetKept();
    tvLayout.set(false);
    pictureLimit.set(0);
    songsAhead.set(5);
    songSpace.set(5);
    songNotices.set(false);
    djMixing.set(false);
    songInfoTab.set("track");
    autoUpdates.set(true);
    podcastNotices.set(false);
    transparency.set(defaultTransparency);
    squircles.set(true);
    backdropBlur.set(backdropDefaults.blur);
    backdropShown.set(backdropDefaults.shown);
    backdropDarkest.set(backdropDefaults.darkest);
    backdropLightest.set(backdropDefaults.lightest);
    turnDiscord(false);
    quietShows.set([]);
    chosenKeys.set({});
    outputProfiles.set({});
    forgetChosenRates();
  });
}

/** Mounted once in the shell: loads the settings and the server, then saves changes. */
export function SettingsKeeper() {
  const loaded = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scaled = false;
  void restore();
  const settings = () =>
    Object.fromEntries(
      Object.entries(kept).map(([k, s]) => [k, s()]).filter(([, v]) => v !== undefined),
    );
  effect(() => {
    const known = restored();
    sessionVersion();
    const online = signedIn();
    clearTimeout(timer);
    if (!known) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      loaded.set(false);
      batch(resetKept);
      if (!online) {
        void Storage.getItem(key)
          .catch(() => null)
          .then((text) => {
            if (active) {
              batch(() => {
                apply(text);
                loaded.set(true);
              });
            }
          });
      }
    });
    return () => {
      active = false;
    };
  });
  effect(() => {
    if (!loaded() || signedIn()) return;
    const snapshot = JSON.stringify(settings());
    clearTimeout(timer);
    timer = setTimeout(() => void Storage.setItem(key, snapshot).catch(() => {}), 300);
  });
  syncSection("preferences", settings, (entries) => {
    resetKept();
    apply(JSON.stringify(entries));
  });
  const deviceLoaded = signal(false);
  void Storage.getItem(deviceKey)
    .catch(() => null)
    .then((text) => {
      try {
        const saved = JSON.parse(text ?? "{}");
        if (saved?.volume >= 0 && saved.volume <= 1) volume.set(saved.volume);
        if (typeof saved?.tvLayout === "boolean") tvLayout.set(saved.tvLayout);
        if (pictureLimits.includes(saved?.pictureLimit)) pictureLimit.set(saved.pictureLimit);
        if (musicBitrates.includes(saved?.musicQuality)) {
          musicQuality.set(saved.musicQuality);
        }
        if (saved?.songNotices === true) songNotices.set(true);
        if (saved?.djMixing === true) djMixing.set(true);
        if (saved?.songInfoTab === "playback" || saved?.songInfoTab === "nerd") {
          songInfoTab.set(saved.songInfoTab);
        }
        if (saved?.autoUpdates === false) autoUpdates.set(false);
        if (typeof saved?.seenUpdate === "string") seenUpdate.set(saved.seenUpdate);
        if (saved?.podcastNotices === true) podcastNotices.set(true);
        if (saved?.discord) discord.set(readDiscord(saved.discord));
        if (saved?.squircles === false) squircles.set(false);
        if (saved?.transparency >= 0 && saved.transparency <= 100) {
          transparency.set(saved.transparency);
        }
        const { blur, shown, darkest, lightest } = saved?.backdrop ?? {};
        if (blur >= 0 && blur <= 100) backdropBlur.set(blur);
        if (shown >= 0 && shown <= 100) backdropShown.set(shown);
        if (darkest >= 0 && darkest <= lightest && lightest <= 100) {
          backdropDarkest.set(darkest);
          backdropLightest.set(lightest);
        }
        if (Array.isArray(saved?.quietShows)) {
          quietShows.set(saved.quietShows.filter((id: unknown) => typeof id === "string"));
        }
        chosenKeys.set(readKeys(saved?.keys));
        if (songsAheadChoices.includes(saved?.songsAhead)) songsAhead.set(saved.songsAhead);
        if (songSpaceChoices.includes(saved?.songSpace)) songSpace.set(saved.songSpace);
      } catch {}
      deviceLoaded.set(true);
    });
  let deviceTimer: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    if (!deviceLoaded()) return;
    const snapshot = JSON.stringify({
      volume: volume(),
      tvLayout: tvLayout(),
      ...(pictureLimit() ? { pictureLimit: pictureLimit() } : {}),
      ...(musicQuality() ? { musicQuality: musicQuality() } : {}),
      ...(songNotices() ? { songNotices: true } : {}),
      ...(djMixing() ? { djMixing: true } : {}),
      ...(songInfoTab() !== "track" ? { songInfoTab: songInfoTab() } : {}),
      ...(podcastNotices() ? { podcastNotices: true } : {}),
      ...(autoUpdates() ? {} : { autoUpdates: false }),
      ...(seenUpdate() ? { seenUpdate: seenUpdate() } : {}),
      ...(discord().account || discord().app ? { discord: discord() } : {}),
      squircles: squircles(),
      ...(transparency() === undefined ? {} : { transparency: transparency() }),
      ...(backdropBlur() === backdropDefaults.blur && backdropShown() === backdropDefaults.shown &&
          backdropDarkest() === backdropDefaults.darkest &&
          backdropLightest() === backdropDefaults.lightest
        ? {}
        : {
          backdrop: {
            blur: backdropBlur(),
            shown: backdropShown(),
            darkest: backdropDarkest(),
            lightest: backdropLightest(),
          },
        }),
      ...(quietShows().length ? { quietShows: quietShows() } : {}),
      ...(Object.keys(chosenKeys()).length ? { keys: chosenKeys() } : {}),
      songsAhead: songsAhead(),
      songSpace: songSpace(),
    });
    // Turning the volume changes it many times a second.
    clearTimeout(deviceTimer);
    deviceTimer = setTimeout(() => void Storage.setItem(deviceKey, snapshot).catch(() => {}), 200);
  });
  let watching = true;
  void Storage.getItem(outputKey).then((text) => {
    if (watching) outputProfiles.set(readOutputProfiles(text));
  }).catch(() => {}).finally(() => {
    if (watching) outputProfilesReady.set(true);
  });
  // "Reduce transparency" in macOS wins over the slider. Its change shows when the app comes back
  // to the front.
  effect(() => {
    if (platform.os !== "macos" || lifecycle() !== "active") return;
    void Accessibility.reducesTransparency().then((on) => systemSolid.set(on)).catch(() => {});
  });
  // The system's own blur and controls follow the app's theme, not the system's.
  effect(() => {
    const scheme = light() ? "light" : "dark";
    // Setting it writes a signal, so it happens after this effect.
    queueMicrotask(() => setColorScheme(scheme));
  });
  let outputWrite = Promise.resolve();
  effect(() => {
    if (!outputProfilesReady()) return;
    const snapshot = JSON.stringify(outputProfiles());
    outputWrite = outputWrite.then(() => Storage.setItem(outputKey, snapshot)).catch(() => {});
  });
  effect(() => {
    if (!outputProfilesReady()) return;
    const shaped = !comparing();
    const tone = { ...equalizer(), on: equalizer().on && shaped };
    const profiles = Object.entries(outputProfiles()).map(([id, profile]) => ({
      id,
      tone: profile.tone ? { ...profile.tone, on: profile.tone.on && shaped } : null,
      correction: shaped && profile.correction?.enabled ? profile.correction.profile : null,
    }));
    audioOutput(); // Try again when an output opens after startup.
    if (Audio.available()) Audio.setDeviceEqualizers(tone, profiles);
  });
  keepProfile();
  // Follow the system's text size until someone picks a size. The TV layout
  // enlarges the chosen size, or the default one. `setFontScale` writes
  // NSH's `fontScale` signal, which this effect does not read. The write is
  // untracked, so NSH does not report it as a signal written in an effect.
  effect(() => {
    const scale = tv() ? (textScale() || 1) * tvTextScale : textScale();
    if (scale > 0) {
      scaled = true;
      untracked(() => setFontScale(scale));
    } else if (scaled) {
      scaled = false;
      untracked(() => setFontScale("system"));
    }
  });
  cleanup(() => {
    watching = false;
    outputProfilesReady.set(false);
    clearTimeout(timer);
  });
  return OutputDevice();
}

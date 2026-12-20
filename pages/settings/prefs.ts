// Local settings are confined to offline mode. Signed-in sessions hydrate
// preferences by account and write only the keys the viewer changes.
import { signal, batch, Storage, cleanup, effect, setFontScale, untracked, type Signal } from "nsh";
import {
  ambient,
  audioLanguage,
  autoplay,
  bass,
  compactGrid,
  crossfade,
  equalizer,
  homeRows,
  normalize,
  preferredEdition,
  radioStreams,
  subtitleSize,
  subtitles,
  textScale,
} from "../../store";
import { fit, flow, leading, paperName, spread, textSize, typeface } from "../../components/reader/settings";
import { mode, restore, sessionVersion, signedIn } from "../../api/client";
import { keepProfile, syncSection } from "../../api/userState";
import { accent, appearanceChoices, corners, motion, reduceTransparency, surface, tv, tvLayout, tvTextScale } from "../../theme";

const key = "heya.settings";
// The TV layout belongs to this device in both modes: it never syncs, so a
// phone does not switch to it because the living-room box did.
const deviceKey = "heya.device";

// Each setting by a stable name. Renaming one forgets its saved value.
const kept: Record<string, Signal<any>> = {
  accent,
  surface,
  reduceTransparency,
  corners,
  motion,
  compactGrid,
  ambient,
  textScale,
  homeRows,
  audioLanguage,
  subtitles,
  subtitleSize,
  autoplay,
  radioStreams,
  preferredEdition,
  crossfade,
  normalize,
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
  const base = defaults[name];
  if (Object.hasOwn(appearanceChoices, name)) {
    const options: readonly string[] = appearanceChoices[name as keyof typeof appearanceChoices];
    return typeof value === "string" && options.includes(value) ? value : undefined;
  }
  if (Array.isArray(base)) return Array.isArray(value) ? value : undefined;
  if (base && typeof base === "object")
    return value && typeof value === "object" && !Array.isArray(value) ? { ...base, ...value } : undefined;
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
      value = [
        ...rows,
        ...known.filter((id) => !rows.some((r) => r.id === id)).map((id) => ({ id, shown: true })),
      ];
    }
    if (value !== undefined) s.set(value);
  }
}

function resetKept() {
  for (const [name, s] of Object.entries(kept)) s.set(defaults[name]);
}
/** Puts every setting back to its default, the TV layout too; the next write saves that. */
export function resetSettings() {
  batch(() => {
    resetKept();
    tvLayout.set(false);
  });
}

/** Mounted once in the shell: loads the settings and the server, then saves changes. */
export function SettingsKeeper() {
  const loaded = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let scaled = false;
  void restore();
  const settings = () => Object.fromEntries(Object.entries(kept).map(([k, s]) => [k, s()]));
  effect(() => {
    const source = mode();
    sessionVersion();
    const online = signedIn();
    clearTimeout(timer);
    if (!source) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      loaded.set(false);
      batch(resetKept);
      if (!online)
        void Storage.getItem(key)
          .catch(() => null)
          .then((text) => {
            if (active)
              batch(() => {
                apply(text);
                loaded.set(true);
              });
          });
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
        if (typeof saved?.tvLayout === "boolean") tvLayout.set(saved.tvLayout);
      } catch {}
      deviceLoaded.set(true);
    });
  effect(() => {
    if (!deviceLoaded()) return;
    const snapshot = JSON.stringify({ tvLayout: tvLayout() });
    void Storage.setItem(deviceKey, snapshot).catch(() => {});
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
  cleanup(() => clearTimeout(timer));
  return null;
}

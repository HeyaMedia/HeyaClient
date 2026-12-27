// The language someone chose on this device. Without a choice the client follows the system.
import { effect, localeSettings, signal, Storage, untracked } from "nsh";
import { showLanguage, type Shown } from ".";
import { isLanguage } from "./rules";

const key = "heya.language";

/** The choice; undefined follows the system. */
export const chosenLanguage = signal<Shown | undefined>(undefined);
/** Whether the saved choice and its texts are there, so the first page shows in its language. */
export const languageKnown = signal(false);

export async function chooseLanguage(choice?: Shown) {
  chosenLanguage.set(choice);
  await Promise.all([
    choice ? Storage.setItem(key, choice) : Storage.removeItem(key),
    showLanguage(choice),
  ]).catch(() => {});
}

/** Mounted once in the shell. */
export function keepLanguage() {
  void Storage.getItem(key).catch(() => null).then(async (saved) => {
    if (saved === "en" || saved === "pseudo" || isLanguage(saved)) chosenLanguage.set(saved);
    await showLanguage(untracked(chosenLanguage));
    languageKnown.set(true);
  });
  // The system's language can change while the client runs.
  effect(() => {
    localeSettings();
    if (!untracked(languageKnown) || untracked(chosenLanguage)) return;
    queueMicrotask(() => void showLanguage());
  });
}

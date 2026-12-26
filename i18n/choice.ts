// The language someone chose on this device. Without a choice the client follows the system.
import { effect, localeSettings, signal, Storage, untracked } from "nsh";
import { showLanguage, type Shown } from ".";
import { isLanguage } from "./rules";

const key = "heya.language";
/** Off until the first languages are good: the setting is hidden, and the client is English. */
export const languagesReleased = false;

/** The choice; undefined follows the system. */
export const chosenLanguage = signal<Shown | undefined>(undefined);
/** Whether Settings offers the choice. A choice that is already saved can always be changed. */
export const offersLanguages = () => languagesReleased || chosenLanguage() !== undefined;
/** Whether the saved choice and its texts are there, so the first page shows in its language. */
export const languageKnown = signal(false);

const show = (choice?: Shown) =>
  showLanguage(choice ?? (languagesReleased ? undefined : "en"), !choice);

export async function chooseLanguage(choice?: Shown) {
  chosenLanguage.set(choice);
  await Promise.all([
    choice ? Storage.setItem(key, choice) : Storage.removeItem(key),
    show(choice),
  ]).catch(() => {});
}

/** Mounted once in the shell. */
export function keepLanguage() {
  void Storage.getItem(key).catch(() => null).then(async (saved) => {
    if (saved === "en" || saved === "pseudo" || isLanguage(saved)) chosenLanguage.set(saved);
    // English without a choice needs nothing.
    if (untracked(chosenLanguage) || languagesReleased) await show(untracked(chosenLanguage));
    languageKnown.set(true);
  });
  // The system's language can change while the client runs.
  effect(() => {
    localeSettings();
    if (!languagesReleased || !untracked(languageKnown) || untracked(chosenLanguage)) return;
    queueMicrotask(() => void show());
  });
}

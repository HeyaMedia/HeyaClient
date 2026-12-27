// Chooses in the app's own menus (components/Menu.tsx).
import type { App } from "nsh/test";

/** Presses rows of the open menu by name: "Danish", or "Speed > 1.5×" through a submenu. */
export async function choose(app: App, label: string) {
  const path = label.split(" > ");
  const last = path.pop()!;
  for (const step of path) {
    // A menu that holds one submenu alone shows its rows at once.
    if (app.shows("id:choice-" + last)) break;
    await app.press("id:choice-" + step);
    await app.waitFor("id:choice-" + last);
  }
  await app.waitFor("id:choice-" + last);
  await app.press("id:choice-" + last);
}
/** Whether a row of the open menu is on. */
export const isOn = (app: App, label: string) =>
  app.accessibility("id:choice-" + label)?.checked === "true";

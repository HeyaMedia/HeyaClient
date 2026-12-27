// Opens a page of Settings, also when it is a tab beside another page.
import type { App } from "nsh/test";

/** The link in the side list that holds each tab. */
const parents: Record<string, string> = {
  "Metadata editor": "Metadata",
  Statistics: "History",
  Home: "Appearance",
  Reading: "Playback",
  Keyboard: "This device",
  About: "This device",
  "AI apps": "AI",
  "AI provider": "AI",
  "Server addresses": "Network",
  "From outside": "Network",
  System: "Diagnostics",
  Storage: "Diagnostics",
  Traffic: "Diagnostics",
  Logs: "Diagnostics",
  Database: "Diagnostics",
  "Support report": "Diagnostics",
};

/** Settings must be open. */
export async function openArea(app: App, area: string, timeout?: number) {
  const press = async (id: string) => {
    await app.waitFor("id:" + id, timeout ? { timeout } : undefined);
    await app.press("id:" + id);
  };
  await press("side-" + (parents[area] ?? area));
  if (parents[area]) await press("area-" + area);
}

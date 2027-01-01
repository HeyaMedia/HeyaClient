// Opens a page of Settings, also when it is a tab beside another page.
import type { App } from "nsh/test";

/** The link in the side list that holds each tab. */
const parents: Record<string, string> = {
  Libraries: "Library dashboard",
  "Metadata editor": "Metadata",
  "Match choices": "Metadata",
  "All matches": "Metadata",
  "Online lookups": "Metadata",
  "Music models": "Music analysis",
  "Music settings": "Music analysis",
  "Music to do": "Music analysis",
  Activity: "Dashboard",
  "Clean up": "Diagnostics",
  Conversions: "Streaming",
  Hardware: "Streaming",
  "Skip intro/credits": "Films and TV",
  Trickplay: "Films and TV",
  "Age ratings": "Films and TV",
  "AI key": "Online services",
  "Music services": "Online services",
  Devices: "Profile",
  Security: "Profile",
  Statistics: "History",
  Home: "Appearance",
  Reading: "Playback",
  Keyboard: "This device",
  About: "This device",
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

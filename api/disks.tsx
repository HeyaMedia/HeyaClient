// Library folders whose disks do not answer. An administrator hears of it on any page, and the
// dashboard shows it while it lasts and for a day after.
import { cleanup, effect, untracked } from "nsh";
import { t } from "../i18n";
import { notify } from "../components/Toast";
import { openSection } from "../store";
import { request, type Schema, sessionVersion, signedIn } from "./client";
import { onWritten } from "./events";
import { rights } from "./rights";

export type SilentFolder = Schema["SilentFolder"];
export const silentDisks = () => request("GET", "/v1/admin/disks");

/** Says when the disks of a folder stop answering and when they are back. It shows nothing itself. */
export function DiskNotices() {
  let known: Map<string, boolean> | undefined;
  let session = -1;
  let turn = 0;
  async function read() {
    const mine = ++turn;
    const folders = await silentDisks().catch(() => undefined);
    if (!folders || mine !== turn || session !== untracked(sessionVersion)) return;
    const before = known;
    known = new Map(folders.map((f) => [f.path_id, !f.until]));
    const silent = folders.find((f) => !f.until && !before?.get(f.path_id));
    const well = folders.find((f) => f.until && before?.get(f.path_id));
    if (silent) {
      notify(t("The disks of {library} do not answer.", { library: silent.library }), {
        tone: "poor",
        action: { label: t("Show"), run: () => openSection("Settings", "Diagnostics") },
      });
    } else if (well) {
      notify(t("The disks of {library} answer again.", { library: well.library }), {
        tone: "good",
      });
    }
  }
  effect(() => {
    const now = sessionVersion();
    if (!signedIn() || !rights()?.admin) return;
    // The read writes signals, so it runs after this effect.
    queueMicrotask(() => {
      if (now !== session) known = undefined;
      session = now;
      void read();
    });
  });
  cleanup(onWritten((of) => {
    if (of.includes("/v1/admin/disks") && untracked(rights)?.admin) void read();
  }));
  return null;
}

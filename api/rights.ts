// What the signed-in account may do. The server decides and refuses the rest;
// the client asks so that it can leave out what would be refused.
import { computed, effect, signal, untracked } from "nsh";
import { fixtures, request, type Schema, sessionVersion, signedIn } from "./client";
import { onRevision } from "./events";

type Rights = Schema["Permissions"] & {
  admin: boolean;
  /** Music apps can use this server, so the account can make passwords for them. */
  subsonic: boolean;
  may_share_playing?: boolean;
};
const answer = signal<{ session: number; rights: Rights } | undefined>(undefined);

/** Undefined until the server answered for this session. */
export const rights = computed(() =>
  answer()?.session === sessionVersion() ? answer()!.rights : undefined
);
/** False only once the server said so, so that nothing disappears for a moment. */
export const mayDownload = computed(() => rights()?.may_download !== false);
export const mayFetchSubtitles = computed(() =>
  !!rights()?.admin || rights()?.may_fetch_subtitles !== false
);
/** These two are off for ordinary accounts, so they wait for the answer. */
export const mayEdit = computed(() => !!rights()?.may_edit_metadata);
/** Whether others may see what the account plays, as in Discord. An account with an age limit
 * needs an administrator's word. An older server does not say, so then only administrators may. */
export const maySharePlaying = computed(() =>
  fixtures() || !!rights()?.admin || rights()?.may_share_playing === true
);
export const maySeeActivity = computed(() => fixtures() || !!rights()?.may_see_activity);

let ask = () => {};
/** Reads the rights again, as after an administrator changed what the server offers. */
export const refreshRights = () => ask();

/** Keeps the rights of the account up to date while the app runs. */
export function KeepRights() {
  effect(() => {
    const session = sessionVersion();
    if (!signedIn() || fixtures()) return;
    ask = () =>
      void request("GET", "/v1/sessions/current").then((me) => {
        if (session !== untracked(sessionVersion)) return;
        // An administrator may do everything, also on a server that sends no rights yet.
        answer.set({
          session,
          rights: {
            admin: me.admin !== false,
            subsonic: !!me.subsonic,
            may_share_playing: (me.permissions as { may_share_playing?: boolean } | undefined)
              ?.may_share_playing,
            may_download: me.permissions?.may_download ?? true,
            may_edit_metadata: me.admin || !!me.permissions?.may_edit_metadata,
            may_translate: me.permissions?.may_translate ?? true,
            may_fetch_subtitles: me.permissions?.may_fetch_subtitles ?? true,
            may_see_activity: me.admin || !!me.permissions?.may_see_activity,
          },
        });
      }).catch(() => {}); // The server still checks each request.
    ask();
    // A change of access or a new connection can bring other rights.
    return onRevision((change) => {
      if (change.scope || change.demoted) ask();
    });
  });
  return null;
}

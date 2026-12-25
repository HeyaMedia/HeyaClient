// Connects the app to the parties of its server while somebody is signed in.
import { cleanup, effect, platform, untracked } from "nsh";
import { notify } from "../components/Toast";
import { parked, paused, playing, position, queue, queueIndex } from "../store";
import { followParty, type Opening, serverParties } from "./server";
import { partyEnded, partySource } from "./state";

/** Parties open for everybody once two people have tried them. */
export const partiesOpen = false;

/** What plays here goes along into a new party, with the songs that follow. */
function opening(): Opening | undefined {
  return untracked(() => {
    const now = playing();
    if (!now) return;
    const film = now.serverVideo?.source().item.id;
    const songs = queue().slice(queueIndex()).map((item) =>
      item.serverAudio?.kind === "track" && !item.serverChapter ? item.serverAudio.id : undefined
    );
    const item_ids = film ? [film] : songs[0] ? songs.filter((id) => id !== undefined) : [];
    if (!item_ids.length) return;
    return {
      item_ids: item_ids.slice(0, 100),
      place_ms: Math.max(0, Math.round(position() * 1000)),
      playing: !paused() && !parked(),
    };
  });
}

const endings = {
  ended: "The party has ended.",
  removed: "You are no longer in the party.",
  empty: "The party has ended, because nobody was left.",
};
export function PartyConnection() {
  // A browser cannot start a film or a song at a set time.
  if (platform.os !== "web") {
    partySource.set(serverParties(opening));
    const stop = followParty();
    cleanup(() => {
      stop();
      partySource.set(undefined);
    });
  }
  effect(() => {
    const end = partyEnded();
    if (!end) return;
    partyEnded.set(undefined);
    notify(endings[end.reason]);
  });
  return <></>;
}

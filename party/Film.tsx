// A film or an episode of a party. The player is the usual one; the party says when it runs.
import { Video } from "heya-native";
import { cleanup, computed, effect, untracked } from "nsh";
import { filmSession, seekNative } from "../player/NativeVideo";
import { playForParty, position, showParty } from "../store";
import { Conductor, type Loaded, type Report } from "./conductor";
import { serverNow, toLocal } from "./server";
import { room, you } from "./state";

/** How long a film may take to its first picture before the party goes on without it. */
const patience = 30_000;
interface Film extends Loaded {
  session: number;
}

export function PartyFilm(p: { report: (report: Report) => void }) {
  let gone = false;
  let film: Film | undefined;
  const native = () => {
    const session = untracked(filmSession);
    return session && session.id === film?.session ? session : undefined;
  };
  const conductor = new Conductor<Film>({
    sound: "video",
    now: serverNow,
    room: () => untracked(room),
    apart: () => untracked(you)?.state === "apart",
    place: (ms) => position.set(ms / 1000),
    report: p.report,
    shows: (title, state) => {
      if (!title && !state.item) showParty(undefined);
    },
    deck: {
      load: async (entry, ahead) => {
        const id = entry.item?.id;
        // One film at a time. The next one opens when its turn comes.
        if (ahead || !id || !entry.item) return;
        const remote = await playForParty(id, entry.file_id ?? undefined, {
          id,
          title: entry.item.title,
          subtitle: entry.item.about,
          image: entry.item.art ?? "",
          duration: 0,
        }, () => !gone);
        if (!remote) return;
        const until = Date.now() + patience;
        while (!gone && Date.now() < until) {
          const session = untracked(filmSession);
          if (session?.remote === remote && !untracked(session.opening)) {
            film = { id: "party-film/" + session.id, session: session.id };
            return film;
          }
          await new Promise((done) => setTimeout(done, 50));
        }
      },
      put: (_, place) => {
        const session = native();
        if (!session) return;
        Video.pause(session.id);
        if (place > 0) seekNative(session, place / 1000);
      },
      startAt: (place, time) => {
        const session = native();
        if (!session) return;
        Video.pause(session.id);
        seekNative(session, place / 1000);
        Video.startAt(session.id, toLocal(time));
      },
      pause: () => {
        const session = native();
        if (session) Video.pause(session.id);
      },
      seek: (place) => {
        const session = native();
        if (session) seekNative(session, place / 1000);
      },
      speed: (speed) => {
        const session = native();
        if (session) Video.setSpeed(session.id, speed);
      },
      state: () => {
        const session = native();
        const at = session && Video.place(session.id);
        if (!session || !film || at == null) return;
        return {
          id: film.id,
          place: at * 1000,
          stalled: untracked(session.opening) || untracked(session.buffering),
        };
      },
      drop: () => {},
      clear: () => {},
    },
  });
  effect(() => {
    room();
    untracked(() => queueMicrotask(() => gone || conductor.step()));
  });
  // A film that stalls holds up the others, so they hear of it at once.
  const stalls = computed(() => !!filmSession()?.buffering());
  effect(() => {
    stalls();
    untracked(() => queueMicrotask(() => gone || conductor.step()));
  });
  const beat = setInterval(() => conductor.step(), 1000);
  cleanup(() => {
    gone = true;
    clearInterval(beat);
    conductor.end();
    showParty(undefined);
  });
  return <></>;
}

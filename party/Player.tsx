// Stands in for the account's own player while a party lasts: controls, reports and the music.
import { cleanup, computed, effect, signal, Storage, untracked } from "nsh";
import { plural, t } from "../i18n";
import { opId } from "../api/profile";
import { parkServerQueue, partyControls, paused, position, showParty } from "../store";
import { notify } from "../components/Toast";
import type { Report } from "./conductor";
import { PartyFilm } from "./Film";
import { PartyMusic } from "./Music";
import { act } from "./parts";
import { freshClock } from "./server";
import { partySource, type Room, room, takeMember, takeRoom, you } from "./state";

const deviceKey = "heya.party.device";
let device: Promise<string> | undefined;
/** The same name for this app each time, so that the server knows its reports. */
const deviceId = () =>
  device ??= Storage.getItem(deviceKey).catch(() => null).then((known) => {
    if (known) return known;
    const made = opId();
    void Storage.setItem(deviceKey, made).catch(() => {});
    return made;
  });

/** Somebody closed the film. It opens again when they come back to the party. */
const filmClosed = signal(false);
let last: Report | undefined;
async function send(report: Report, apart?: boolean) {
  const here = untracked(room);
  const source = untracked(partySource);
  if (!here || !source) return;
  await source.output(here.id, { ...report, device_id: await deviceId(), delay_ms: 0, apart });
}
/** Pauses for this person alone, or takes them back to the common time. */
export async function stepAside(apart: boolean) {
  const here = untracked(room);
  const me = untracked(you);
  const source = untracked(partySource);
  const entry = here?.state.entry;
  if (!here || !me || !source || !entry) return;
  const report = last?.entry === entry
    ? last
    : { entry, ready: false, stalled: false, place_ms: 0, at: Math.round(source.now()) };
  const done = await act(
    () => send(report, apart).then(() => true),
    apart ? t("Could not pause for you alone.") : t("Could not go back to the party."),
  );
  if (!done) return;
  if (!apart) filmClosed.set(false);
  takeMember(here.id, { ...me, state: apart ? "apart" : "here" });
}

async function change(work: (here: Room) => Promise<Room>, failed: string) {
  const here = untracked(room);
  if (!here) return false;
  const next = await act(() => work(here), failed);
  if (next) takeRoom(next);
  return !!next;
}
async function previous(here: Room) {
  const source = untracked(partySource)!;
  const { items } = await source.entries(here.id);
  const at = items.findIndex((entry) => entry.id === here.state.entry);
  // Before the first title there is only its own beginning.
  return at > 0 ? source.select(here, items[at - 1].id) : source.seek(here, 0);
}
/** Puts titles right after what plays and goes there, or adds them at the end. */
async function add(here: Room, ids: string[], now: boolean) {
  const source = untracked(partySource)!;
  const entry = here.state.entry;
  const next = await source.add(here, ids, now ? entry ?? undefined : undefined);
  const missing = here.item_count + ids.length - next.item_count;
  if (missing > 0) {
    notify(
      plural(missing, "The party is full. {n} did not fit.", "The party is full. {n} did not fit."),
      { tone: "fair" },
    );
  }
  if (!now) return next;
  const { items } = await source.entries(here.id);
  const at = entry ? items.findIndex((e) => e.id === entry) + 1 : here.item_count;
  if (!items[at]) return next;
  const chosen = await source.select(next, items[at].id);
  return chosen.state.playing ? chosen : source.play(chosen);
}
const controls = {
  add: (ids: string[], now: boolean) => {
    if (!ids.length) {
      return notify(
        t("A party plays songs, movies and episodes. Leave it to play this for yourself."),
      );
    }
    const before = untracked(room)?.item_count ?? 0;
    void change((here) => add(here, ids, now), t("Could not add it to the party.")).then((done) => {
      const all = (untracked(room)?.item_count ?? 0) >= before + ids.length;
      if (done && !now && all) notify(t("Added to the party"));
    });
  },
  toggle: () => {
    const source = untracked(partySource)!;
    if (untracked(you)?.state === "apart") return void stepAside(false);
    const plays = untracked(room)?.state.playing;
    void change(
      (here) => (plays ? source.pause(here) : source.play(here)),
      plays ? t("Could not pause.") : t("Could not play."),
    );
  },
  seek: (seconds: number) => {
    const before = untracked(position);
    // Shown at once. A refusal puts it back.
    position.set(seconds);
    void change(
      (here) => untracked(partySource)!.seek(here, seconds * 1000),
      t("Could not go there."),
    ).then((done) => done || position.set(before));
  },
  advance: (by: number) => {
    void change((here) => {
      const next = here.state.next;
      if (by < 0) return previous(here);
      return next ? untracked(partySource)!.select(here, next.entry) : Promise.resolve(here);
    }, by > 0 ? t("Could not go to the next title.") : t("Could not go to the previous title."));
  },
  canAdvance: (by: number) => by > 0 ? !!room()?.state.next : !!room()?.state.entry,
  stop: () => {
    filmClosed.set(true);
    void stepAside(true);
  },
};

export function PartyPlayer() {
  // One clock for everybody. It is measured again while the party lasts.
  const measured = signal(false);
  let gone = false;
  const measure = () =>
    freshClock().then(() => gone || measured.set(true)).catch(() => {
      // The server is away. Nothing can start before it answers.
      if (!gone && !untracked(measured)) setTimeout(measure, 2000);
    });
  void measure();
  const timer = setInterval(measure, 60_000);
  partyControls.set(controls);
  // What this person had on gives way to the party.
  showParty(undefined);
  cleanup(() => {
    gone = true;
    clearInterval(timer);
    last = undefined;
    filmClosed.set(false);
    partyControls.set(null);
    showParty(undefined);
    // The account's own queue comes back where it was.
    void parkServerQueue();
  });
  const plays = computed(() => {
    const state = room()?.state;
    return !!state?.playing && !state.waiting && you()?.state !== "apart";
  });
  effect(() => paused.set(!plays()));
  const report = (now: Report) => {
    last = now;
    void send(now).catch(() => undefined);
  };
  const film = computed(() => {
    const kind = room()?.state.item?.kind;
    return measured() && !filmClosed() && (kind === "movie" || kind === "episode");
  });
  const music = computed(() => measured() && room()?.state.item?.kind === "track");
  return (
    <>
      {music() ? <PartyMusic report={report} /> : null}
      {film() ? <PartyFilm report={report} /> : null}
    </>
  );
}

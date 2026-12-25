// Stands in for the account's own player while a party lasts: controls, reports and the music.
import { cleanup, computed, signal, Storage, untracked } from "nsh";
import { opId } from "../api/profile";
import { parkServerQueue, partyControls, position, showParty } from "../store";
import type { Report } from "./conductor";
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
    apart ? "Could not pause for you alone." : "Could not go back to the party.",
  );
  if (done) takeMember(here.id, { ...me, state: apart ? "apart" : "here" });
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
const controls = {
  toggle: () => {
    const source = untracked(partySource)!;
    if (untracked(you)?.state === "apart") return void stepAside(false);
    const plays = untracked(room)?.state.playing;
    void change(
      (here) => (plays ? source.pause(here) : source.play(here)),
      plays ? "Could not pause." : "Could not play.",
    );
  },
  seek: (seconds: number) => {
    const before = untracked(position);
    // Shown at once. A refusal puts it back.
    position.set(seconds);
    void change(
      (here) => untracked(partySource)!.seek(here, seconds * 1000),
      "Could not go there.",
    ).then((done) => done || position.set(before));
  },
  advance: (by: number) => {
    void change((here) => {
      const next = here.state.next;
      if (by < 0) return previous(here);
      return next ? untracked(partySource)!.select(here, next.entry) : Promise.resolve(here);
    }, by > 0 ? "Could not go to the next title." : "Could not go to the previous title.");
  },
  canAdvance: (by: number) => by > 0 ? !!room()?.state.next : !!room()?.state.entry,
  stop: () => void stepAside(true),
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
  cleanup(() => {
    gone = true;
    clearInterval(timer);
    last = undefined;
    partyControls.set(null);
    showParty(undefined);
    // The account's own queue comes back where it was.
    void parkServerQueue();
  });
  const music = computed(() => measured() && room()?.state.item?.kind === "track");
  return (
    <>
      {music()
        ? (
          <PartyMusic
            report={(report) => {
              last = report;
              void send(report).catch(() => undefined);
            }}
          />
        )
        : null}
    </>
  );
}

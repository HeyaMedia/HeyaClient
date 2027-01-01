// The door for guests of a party: they scan a code and add songs without an account.
// docs/guests.md of the server describes the page that they see.
import { cleanup, computed, effect, lifecycle, signal, Storage, untracked } from "nsh";
import { describe, failure, localOnly, request, type Schema, signedIn, way } from "../api/client";
import { notify } from "../components/Toast";
import type { Playable } from "../library";
import { queue, trackId } from "../store";

const STORAGE = "heya.party.guests";
/** The server closes a door that nobody asked about for hours, so the screen asks now and then. */
const AGAIN = 5 * 60_000;

/** Runs in the party screen. */
export function partyGuests() {
  const door = signal<Schema["GuestSettings"] | undefined>();
  const busy = signal(false);
  let asked = 0;
  const take = async (answer: Promise<Schema["GuestSettings"]>, quiet: boolean) => {
    const mine = ++asked;
    try {
      const next = await answer;
      if (mine === asked) door.set(next);
    } catch (error) {
      if (mine !== asked) return;
      if (failure(error).kind === "missing") door.set(undefined);
      if (!quiet) notify(describe(error));
    }
  };
  const read = () => take(request("GET", "/v1/account/guests"), true);
  const press = async (open: boolean) => {
    if (busy()) return;
    busy.set(true);
    await take(
      open
        ? request("PUT", "/v1/account/guests", { body: {} })
        : request("DELETE", "/v1/account/guests").then(() => ({ open: false })),
      false,
    );
    busy.set(false);
    // The next party opens the door by itself, if this one did.
    void Storage.setItem(STORAGE, untracked(door)?.open ? "1" : "0").catch(() => {});
  };
  effect(() => {
    if (!signedIn() || lifecycle() === "background") return;
    // A guest's song changes the queue, and the answer knows who added it.
    void queue();
    const soon = setTimeout(() => void read(), 300);
    const again = setInterval(() => void read(), AGAIN);
    return () => {
      clearTimeout(soon);
      clearInterval(again);
    };
  });
  void Storage.getItem(STORAGE).then((last) => {
    if (last === "1" && untracked(signedIn)) void press(true);
  }, () => {});
  cleanup(() => asked++);

  const open = computed(() => {
    const now = door();
    return now && "path" in now ? now : undefined;
  });
  const names = computed(() =>
    new Map(open()?.added.flatMap((song) => song.by ? [[song.item_id, song.by]] : []) ?? [])
  );
  return {
    /** What the code says. Nothing while the door is closed. */
    address: computed(() => open() && !localOnly(way()) ? way() + open()!.path : undefined),
    /** The door is open, but only this computer can reach the server's address. */
    unreachable: computed(() => !!open() && localOnly(way())),
    /** The server has answered, so the door can be opened or closed. */
    known: computed(() => !!door()),
    open: computed(() => !!open()),
    busy,
    set: (on: boolean) => void press(on),
    by: (song: Playable) => names().get(trackId(song)),
  };
}

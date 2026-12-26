// The guest DJ adds songs to the account's queue on the server, so every device sees them.
import { computed, signal, Text, View } from "nsh";
import { describe, sessionVersion } from "../api/client";
import { activeAudio } from "../api/music";
import { chooseDj } from "../api/players";
import type { QueueEntry } from "../api/profile";
import { Button, Tap } from "../components/Controls";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { notify } from "../components/Toast";
import { queueSection, serverQueue } from "../store";
import { center, ink, radius, row, type } from "../theme";
import { Toggle } from "./controls";

type Dj = NonNullable<QueueEntry["dj"]>;
const djs: { id: Dj; name: string; text: string }[] = [
  { id: "echo", name: "Echo", text: "Keeps following the closest musical match." },
  { id: "flow", name: "Flow", text: "Adds two songs for you, then hands back to your queue." },
  { id: "voyage", name: "Voyage", text: "Builds three steps to your next song, or toward calm." },
  { id: "encore", name: "Encore", text: "Adds one more by the artist between your songs." },
  { id: "spotlight", name: "Spotlight", text: "Takes over with the artist's closest songs." },
  { id: "timewarp", name: "Timewarp", text: "Stays within the era of the song." },
];
export const guestDj = () => djs.find((d) => d.id === serverQueue()?.dj);

/** Only a queue that plays from the account's own can take songs. */
export const queueTakesSongs = computed(() => {
  const q = serverQueue();
  const audio = activeAudio();
  return !!q && audio?.item.kind === "track" && q.items[q.index] === audio.item.id &&
    audio.queueRevision != null;
});

/** An edit of the queue on the server is on its way. */
export const queueChanging = signal(false);
export async function changeQueue(run: () => Promise<unknown>, done?: (before: number) => void) {
  if (queueChanging() || queueSection.busy()) return;
  const version = sessionVersion();
  const before = serverQueue()?.items.length ?? 0;
  queueChanging.set(true);
  try {
    await run();
    if (version === sessionVersion()) done?.(before);
  } catch (e) {
    if (version === sessionVersion()) notify("Could not change the queue. " + describe(e));
  } finally {
    queueChanging.set(false);
  }
}

/** The choice of a DJ is open. The bar shows it. */
export const choosingDj = signal(false);
export function GuestDjButton() {
  return (
    <Toggle
      id="guest-dj"
      label={guestDj() ? "Guest DJ: " + guestDj()!.name : "Guest DJ"}
      icon="headphones"
      on={!!guestDj()}
      press={() => choosingDj.set(true)}
    />
  );
}

export function GuestDjs(p: { close: () => void }) {
  const pick = (id: Dj | null) => {
    p.close();
    void changeQueue(async () => {
      await chooseDj(id);
      await queueSection.load();
    });
  };
  return (
    <Modal label="Guest DJ" title="Guest DJ" closeId="close-guest-djs" close={p.close} width={520}>
      <View testID="guest-djs" style={{ gap: 14 }}>
        <Text style={type.body}>A guest DJ adds songs to your queue as it plays.</Text>
        <View style={{ gap: 6 }}>
          <Each of={djs}>
            {(d) => {
              const on = () =>
                guestDj()?.id === d().id;
              return (
                <Tap
                  id={"dj-" + d().id}
                  label={d().name + ". " + d().text}
                  selected={on()}
                  press={() => on() ? p.close() : pick(d().id)}
                  hover={{ backgroundColor: ink.raised }}
                  style={[row, {
                    gap: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    borderRadius: radius.button,
                    borderWidth: 1,
                    borderColor: on() ? ink.accent : ink.rule,
                    backgroundColor: on() ? ink.selected : ink.surface,
                  }]}
                >
                  <View
                    style={[center, {
                      width: 38,
                      height: 38,
                      borderRadius: 19,
                      backgroundColor: on() ? ink.accent : ink.raised,
                    }]}
                  >
                    <Icon
                      name="headphones"
                      size={17}
                      color={on() ? ink.onPrimary : ink.secondary}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={[type.label, { color: on() ? ink.accent : ink.text }]}>
                      {d().name}
                    </Text>
                    <Text style={type.meta}>{d().text}</Text>
                  </View>
                  {on() ? <Icon name="check" size={16} color={ink.accent} /> : null}
                </Tap>
              );
            }}
          </Each>
        </View>
        {guestDj()
          ? (
            <View style={[row, { justifyContent: "flex-end" }]}>
              <Button
                id="dj-off"
                label="Turn the DJ off"
                press={() => pick(null)}
              />
            </View>
          )
          : null}
      </View>
    </Modal>
  );
}

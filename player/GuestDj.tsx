// The guest DJ adds songs to the account's queue on the server, so every device sees them.
import { computed, Scroll, signal, Text, View, windowSize } from "nsh";
import { describe, sessionVersion } from "../api/client";
import { activeAudio } from "../api/music";
import { chooseDj } from "../api/players";
import type { QueueEntry } from "../api/profile";
import { Button, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { notify } from "../components/Toast";
import { queueSection, serverQueue } from "../store";
import { ink, radius, row, type } from "../theme";
import { BarPopover } from "./BarPopover";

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

/** The window with the DJs is open, for a bar without room for the button. */
export const choosingDj = signal(false);

/** The button in the bar, with the DJs in a panel above it. */
export function GuestDjButton() {
  const open = signal(false);
  return (
    <BarPopover
      id="guest-dj"
      label={guestDj() ? "Guest DJ: " + guestDj()!.name : "Guest DJ"}
      icon="headphones"
      on={!!guestDj()}
      open={open}
      width={380}
    >
      <DjPanel close={() => open.set(false)} />
    </BarPopover>
  );
}

function pick(id: Dj | null) {
  void changeQueue(async () => {
    await chooseDj(id);
    await queueSection.load();
  });
}

function DjPanel(p: { close: () => void }) {
  onEscape(p.close);
  return (
    <View testID="guest-djs">
      <View
        style={[row, {
          gap: 8,
          minHeight: 54,
          paddingLeft: 18,
          paddingRight: 12,
          paddingVertical: 9,
          borderBottomWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text role="header" style={type.label}>Guest DJ</Text>
          <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
            Adds songs to your queue as it plays
          </Text>
        </View>
        {guestDj()
          ? (
            <Button
              small
              quiet
              id="dj-off"
              label="Turn off"
              about="Guest DJ"
              press={() => {
                p.close();
                pick(null);
              }}
            />
          )
          : null}
      </View>
      <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 220) }}>
        <DjList close={p.close} />
      </Scroll>
    </View>
  );
}

function DjList(p: { close: () => void }) {
  return (
    <View style={{ padding: 8, gap: 2 }}>
      <Each of={djs} key={(d) => d.id}>
        {(d) => {
          const on = () => guestDj()?.id === d().id;
          return (
            <Tap
              id={"dj-" + d().id}
              label={d().name + ". " + d().text}
              selected={on()}
              press={() => {
                p.close();
                if (!on()) pick(d().id);
              }}
              hover={{ backgroundColor: on() ? ink.selected : ink.hover }}
              style={[row, {
                gap: 12,
                paddingHorizontal: 12,
                paddingVertical: 9,
                borderRadius: radius.button,
                backgroundColor: on() ? ink.selected : ink.clear,
              }]}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={[type.label, { color: on() ? ink.accent : ink.text }]}>
                  {d().name}
                </Text>
                <Text style={[type.meta, { fontSize: 12.5 }]}>{d().text}</Text>
              </View>
              {on() ? <Icon name="check" size={16} color={ink.accent} /> : null}
            </Tap>
          );
        }}
      </Each>
    </View>
  );
}

/** The same choice as a window, from the More menu of a narrow bar. */
export function GuestDjs(p: { close: () => void }) {
  return (
    <Modal label="Guest DJ" title="Guest DJ" closeId="close-guest-djs" close={p.close} width={460}>
      <DjList close={p.close} />
      {guestDj()
        ? (
          <View style={[row, { justifyContent: "flex-end" }]}>
            <Button
              id="dj-off"
              label="Turn off"
              about="Guest DJ"
              press={() => {
                p.close();
                pick(null);
              }}
            />
          </View>
        )
        : null}
    </Modal>
  );
}

// Autopilot adds songs to the account's queue on the server, so every device sees them.
// The server calls it the guest DJ, and its modes echo, flow and so on.
import { computed, Scroll, signal, Text, View, windowSize } from "nsh";
import { t } from "../i18n";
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

type Mode = NonNullable<QueueEntry["dj"]>;
const modes = (): { id: Mode; name: string; text: string }[] => [
  {
    id: "echo",
    name: t("More like this"),
    text: t("Keeps adding songs that sound like the one playing"),
  },
  {
    id: "flow",
    name: t("Two extras"),
    text: t("Adds two songs that fit, then goes back to your queue"),
  },
  {
    id: "voyage",
    name: t("Smooth path"),
    text: t("Adds three songs that lead gently into your next one"),
  },
  {
    id: "encore",
    name: t("One more by them"),
    text: t("Adds another song by the same artist between yours"),
  },
  {
    id: "spotlight",
    name: t("Artist takeover"),
    text: t("Continues with the artist's closest songs"),
  },
  { id: "timewarp", name: t("Same era"), text: t("Sticks to songs from the same years") },
];
export const autopilot = () => modes().find((d) => d.id === serverQueue()?.dj);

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
    if (version === sessionVersion()) {
      notify(t("Could not change the queue. {describe}", { describe: describe(e) }));
    }
  } finally {
    queueChanging.set(false);
  }
}

/** The window with the modes is open, for a bar without room for the button. */
export const choosingMode = signal(false);

/** The button in the bar, with the modes in a panel above it. */
export function AutopilotButton() {
  const open = signal(false);
  return (
    <BarPopover
      id="autopilot"
      label={autopilot() ? t("Autopilot: {name}", { name: autopilot()!.name }) : t("Autopilot")}
      icon="autopilot"
      on={!!autopilot()}
      open={open}
      width={380}
    >
      <ModePanel close={() => open.set(false)} />
    </BarPopover>
  );
}

function pick(id: Mode | null) {
  void changeQueue(async () => {
    await chooseDj(id);
    await queueSection.load();
  });
}

function ModePanel(p: { close: () => void }) {
  onEscape(p.close);
  return (
    <View testID="autopilot-panel">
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
          <Text role="header" style={type.label}>{t("Autopilot")}</Text>
          <Text style={[type.meta, { fontSize: 11.5, numberOfLines: 1 }]}>
            {t("Adds songs to your queue as it plays")}
          </Text>
        </View>
        {autopilot()
          ? (
            <Button
              small
              quiet
              id="autopilot-off"
              label={t("Turn off")}
              about={t("Autopilot")}
              press={() => {
                p.close();
                pick(null);
              }}
            />
          )
          : null}
      </View>
      <Scroll style={{ maxHeight: Math.max(200, windowSize().height - 220) }}>
        <ModeList close={p.close} />
      </Scroll>
    </View>
  );
}

function ModeList(p: { close: () => void }) {
  return (
    <View style={{ padding: 8, gap: 2 }}>
      <Each of={modes()} key={(d) => d.id}>
        {(d) => {
          const on = () => autopilot()?.id === d().id;
          return (
            <Tap
              id={"autopilot-" + d().id}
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
export function AutopilotWindow(p: { close: () => void }) {
  return (
    <Modal
      label={t("Autopilot")}
      title={t("Autopilot")}
      closeId="close-autopilot"
      close={p.close}
      width={460}
    >
      <ModeList close={p.close} />
      {autopilot()
        ? (
          <View style={[row, { justifyContent: "flex-end" }]}>
            <Button
              id="autopilot-off"
              label={t("Turn off")}
              about={t("Autopilot")}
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

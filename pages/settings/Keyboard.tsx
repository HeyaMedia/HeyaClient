// Settings › Keyboard: every shortcut, and a dialog that gives one other keys.
import { cleanup, platform, signal, Text, untracked, View, type ViewRef } from "nsh";
import { isAvailable } from "nsh/desktop";
import { Button, Tap } from "../../components/Controls";
import { Modal, modalScope } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { said, t, tx } from "../../i18n";
import {
  type Area,
  capsOf,
  chosenKeys,
  type HotkeyId,
  hotkeys,
  hotkeysIn,
  keysOf,
  recording,
  refused,
  setKeys,
  strokeOf,
  takenFrom,
} from "../../shell/hotkeys";
import { center, ink, ring, rounding, row, type } from "../../theme";
import { Column, Group, Keys } from "./controls";

const mac = platform.os === "macos";
const spoken = (combos: string[][]) =>
  combos.map((caps) => caps.join(" ")).join(" " + t("or") + " ");
const combosOf = (keys: string[]) => keys.map(capsOf);

const line = () =>
  [row, {
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 10,
    minHeight: 50,
    borderTopWidth: 1,
    borderColor: ink.rule,
  }] as const;

/** The shortcuts of an area. Pressing one opens the dialog that changes it. */
export function HotkeyGroup(p: { title: string; area: Area; note?: string }) {
  const changing = signal<HotkeyId | null>(null);
  return (
    <>
      <Group title={p.title} footer={p.note}>
        <Each of={hotkeysIn(p.area)}>
          {(id) => {
            const name = () => said(hotkeys[id()].label);
            const keys = () => combosOf(keysOf(id()));
            return (
              <Tap
                id={"shortcut-" + id()}
                label={name() + ": " + (keys().length ? spoken(keys()) : t("No keys"))}
                press={() => changing.set(id())}
                style={line()}
              >
                <Text style={[type.label, { flex: 1, fontWeight: 520, color: ink.secondary }]}>
                  {name()}
                </Text>
                {chosenKeys()[id()]
                  ? <Text style={[type.meta, { color: ink.accent }]}>{t("Changed")}</Text>
                  : null}
                {keys().length
                  ? <Keys combos={keys()} />
                  : <Text style={type.meta}>{t("No keys")}</Text>}
              </Tap>
            );
          }}
        </Each>
      </Group>
      {changing() ? <ChangeKeys id={changing()!} close={() => changing.set(null)} /> : null}
    </>
  );
}

/** Keys that the system or the keyboard focus needs. They stay as they are. */
function FixedKeys() {
  const rows = (): [string[][], string][] => [
    [combosOf(["escape"]), t("Close the dialog or view on top, or go back")],
    [[["F6"]], t("Go to the action of the latest message, such as Undo")],
    [combosOf(["home", "end"]), t("First or last item of a library list")],
    ...(isAvailable
      ? [[[mac ? ["⌃", "⌘", "F"] : ["F11"]], t("Full screen")] as [string[][], string]]
      : []),
    [[["←", "↑", "→", "↓"]], t("Move between items in the TV layout")],
  ];
  return (
    <Group title={t("Keys that stay")}>
      <Each of={rows()} key={(r) => r[1]}>
        {(r) => (
          <View
            testID={"fixed-" + r()[1]}
            accessible
            accessibilityLabel={r()[1] + ": " + spoken(r()[0])}
            style={line()}
          >
            <Text style={[type.label, { flex: 1, fontWeight: 520, color: ink.secondary }]}>
              {r()[1]}
            </Text>
            <Keys combos={r()[0]} />
          </View>
        )}
      </Each>
    </Group>
  );
}

/** Shows the keys, and takes the ones that are pressed while it has the focus. */
function KeyField(p: {
  keys: string[];
  adding: boolean;
  node: (node: ViewRef) => void;
  take: (stroke: string) => void;
  leave: () => void;
  done: () => void;
}) {
  const scope = modalScope();
  let own: ViewRef | undefined;
  return (
    <View
      testID="shortcut-field"
      focusable
      role="button"
      accessibilityLabel={t("Press the new keys") + ": " + spoken(combosOf(p.keys))}
      captureKeys="all"
      ref={(node) => {
        own = node;
        scope.claim(node, "input");
        p.node(node);
      }}
      onPress={() => own?.focus()}
      onKeyDown={(e) => {
        if (e.repeat || e.key === "Escape") return;
        if (e.key === "Tab") return p.leave();
        if (e.key === "Enter") return p.done();
        const k = strokeOf(e);
        if (k) p.take(k);
      }}
      style={[center, {
        minHeight: 96,
        gap: 12,
        padding: 16,
        ...rounding.card,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.surface,
      }]}
      focusStyle={ring()}
    >
      {p.keys.length ? <Keys combos={combosOf(p.keys)} /> : null}
      <Text style={type.meta}>
        {p.adding ? t("Press the keys to add") : t("Press the new keys")}
      </Text>
    </View>
  );
}

function ChangeKeys(p: { id: HotkeyId; close: () => void }) {
  const before = untracked(() => keysOf(p.id));
  const draft = signal(before);
  const adding = signal(false);
  const wrong = signal("");
  let save: ViewRef | undefined;
  let field: ViewRef | undefined;
  // The app's own shortcuts wait, so that their keys can be pressed here.
  recording.set(true);
  cleanup(() => recording.set(false));
  const lost = () => takenFrom(p.id, draft()).map((id) => said(hotkeys[id].label));
  const same = () => draft().join(" ") === before.join(" ");
  const standard = () => draft().join(" ") === hotkeys[p.id].keys.join(" ");
  const keep = () => {
    setKeys(p.id, untracked(draft));
    p.close();
  };
  return (
    <Modal
      label={t("Change shortcut")}
      title={said(hotkeys[p.id].label)}
      eyebrow={t("Keyboard")}
      closeId="close-shortcut"
      close={p.close}
      width={480}
    >
      <View style={{ gap: 16 }}>
        <KeyField
          keys={draft()}
          adding={adding()}
          node={(node) => {
            field = node;
          }}
          leave={() => save?.focus()}
          done={() => {
            if (!untracked(same)) keep();
          }}
          take={(k) => {
            if (refused(k)) {
              wrong.set(t("{keys} cannot be a shortcut.", { keys: capsOf(k).join(" ") }));
              return;
            }
            wrong.set("");
            draft.update((keys) =>
              untracked(adding) ? [...keys.filter((one) => one !== k), k] : [k]
            );
            adding.set(false);
          }}
        />
        {wrong()
          ? (
            <Text
              testID="shortcut-wrong"
              accessibilityLiveRegion="polite"
              style={[type.label, { color: ink.poor }]}
            >
              {wrong()}
            </Text>
          )
          : lost().length
          ? (
            <Text
              testID="shortcut-taken"
              accessibilityLiveRegion="polite"
              style={[type.label, { color: ink.fair }]}
            >
              {t("In use for: {actions}. Save takes the keys from there.", {
                actions: lost().join(", "),
              })}
            </Text>
          )
          : null}
        <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
          <Button
            small
            quiet
            id="shortcut-add"
            label={t("Add more keys")}
            selected={adding()}
            disabled={!draft().length}
            press={() => {
              adding.update((on) => !on);
              field?.focus();
            }}
          />
          <Button
            small
            quiet
            id="shortcut-none"
            label={t("No keys")}
            disabled={!draft().length}
            press={() => draft.set([])}
          />
          <Button
            small
            quiet
            id="shortcut-default"
            label={tx("a shortcut's own keys", "Default")}
            disabled={standard()}
            press={() => draft.set(hotkeys[p.id].keys)}
          />
          <View style={{ flex: 1 }} />
          <Tap
            id="shortcut-save"
            label={t("Save")}
            press={keep}
            disabled={same()}
            depth="primary"
            node={(node) => {
              save = node;
            }}
            style={[row, center, {
              minHeight: 39,
              paddingHorizontal: 18,
              ...rounding.button,
              backgroundColor: ink.accent,
            }]}
          >
            <Text style={[type.label, { fontSize: 13, color: ink.onPrimary }]}>{t("Save")}</Text>
          </Tap>
        </View>
      </View>
    </Modal>
  );
}

export function KeyboardSettings() {
  const restore = () => {
    const before = untracked(chosenKeys);
    chosenKeys.set({});
    notify(t("All shortcuts have their own keys again."), {
      action: { label: t("Undo"), run: () => chosenKeys.set(before) },
    });
  };
  return (
    <Column>
      <View style={[row, { gap: 16, flexWrap: "wrap" }]}>
        <Text style={[type.body, { flex: 1, minWidth: 220 }]}>
          {t("Choose a shortcut to give it other keys.")}
        </Text>
        <Button
          small
          id="shortcuts-restore"
          icon="restart"
          label={t("Restore all")}
          disabled={!Object.keys(chosenKeys()).length}
          press={restore}
        />
      </View>
      <HotkeyGroup title={t("Anywhere")} area="anywhere" />
      <HotkeyGroup title={t("Audio playback")} area="playback" />
      <HotkeyGroup title={t("Video player")} area="video" />
      <HotkeyGroup title={t("Visualizer")} area="visualizer" />
      <HotkeyGroup title={tx("the pages that show books and comics", "Reader")} area="reader" />
      <FixedKeys />
    </Column>
  );
}

import { mount, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Button } from "../components/Controls";
import { Modal, modalScope } from "../components/Modal";
import { notify, Toasts } from "../components/Toast";
import { navigationInputs } from "../shell/inputs";

// A test-only screen for Overlays.test.tsx: a form modal whose field
// reports its changes, and toasts with and without an action.

function Name() {
  const scope = modalScope();
  const value = signal("");
  return (
    <Input
      testID="form-name"
      accessibilityLabel="Name"
      ref={(node) => scope.claim(node, "input")}
      value={value()}
      onChange={(e) => {
        scope.changed();
        value.set(e.value);
      }}
    />
  );
}

function Screen() {
  const inputs = navigationInputs();
  const editing = signal(false);
  const undone = signal(0);
  return (
    <View style={{ flex: 1, gap: 12, padding: 20 }} {...inputs}>
      <Button id="open-form" label="Rename" press={() => editing.set(true)} />
      <Button
        id="notify"
        label="Remove"
        press={() =>
          notify("Removed from queue", {
            action: { label: "Undo", run: () => undone.update((n) => n + 1) },
          })}
      />
      <Button id="notify-plain" label="Save" press={() => notify("Saved")} />
      <Text testID="undone">{"Undone " + undone()}</Text>
      {editing()
        ? (
          <Modal
            form
            label="Rename"
            title="Rename"
            closeId="close-form"
            close={() => editing.set(false)}
          >
            <View style={{ gap: 12 }}>
              <Name />
              <Button id="form-save" primary label="Save" press={() => editing.set(false)} />
            </View>
          </Modal>
        )
        : null}
      <Toasts />
    </View>
  );
}

mount(Screen);

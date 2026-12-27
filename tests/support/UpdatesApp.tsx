// The version rows of Settings with an imitated source of versions. A button starts each case.
import { mount, signal, Text, View } from "nsh";
import { Button } from "../../components/Controls";
import { VersionRows } from "../../pages/settings/Updates";
import { autoUpdates } from "../../preferences";
import { KeepUpdated, takeUpdatesFrom, updateNews } from "../../shell/updates";

const notes = "### Music\n\n- Plays in the **browser**.\n- A long entry\n  goes on.\n";
const calls = signal<string[]>([]);
const started = signal(false);
const did = (name: string) => {
  calls.update((all) => [...all, name]);
  return Promise.resolve();
};

function start(o: { off?: boolean; system?: boolean; broken?: boolean }) {
  autoUpdates.set(!o.off);
  takeUpdatesFrom({
    checkForUpdate: async () => {
      await did("check");
      if (o.broken) throw new Error("The signature is not valid.");
      return { version: "9.0.0", notes, url: "", canInstall: !o.system, shell: false };
    },
    downloadUpdate: () => did("download"),
    installOnQuit: () => did("wait"),
    installAndRestart: () => did("restart"),
  });
  started.set(true);
}

mount(() => (
  <View style={{ width: 700 }}>
    <Button label="Start" press={() => start({})} />
    <Button label="Start switched off" press={() => start({ off: true })} />
    <Button label="Start in a package" press={() => start({ system: true })} />
    <Button label="Start broken" press={() => start({ broken: true })} />
    <Text>{"Calls: " + calls().join(", ")}</Text>
    <Text>{updateNews() ? "Told in the bar" : "Nothing in the bar"}</Text>
    {started() ? <VersionRows /> : null}
    {started() ? <KeepUpdated first={10} /> : null}
  </View>
));

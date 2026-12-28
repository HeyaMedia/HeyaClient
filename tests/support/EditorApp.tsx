// The editor window alone, over the stand-in server of fixtures/editor.ts.
import { mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { episodeId, film, show, singer } from "../../fixtures/editor";
import { Tap } from "../../components/Controls";
import { EditorWindow } from "../../pages/admin/editor/Window";
import { fill, ink, type } from "../../theme";

const open = signal<{ id: string; title: string } | undefined>(undefined);
const ready = signal(false);
void restore().then(() => ready.set(true));
const items = [
  { id: show, title: "Frieren: Beyond Journey's End" },
  { id: episodeId(1, 2), title: "It Didn't Have to Be Magic..." },
  { id: film, title: "Blade Runner 2049" },
  { id: singer, title: "Mira Vale" },
];
mount(() => (
  <View style={[fill, { backgroundColor: ink.page, padding: 20, gap: 10 }]}>
    <Each of={ready() ? items : []} key={(i) => i.id}>
      {(i) => (
        <Tap id={"open-" + i().id} label={"Edit " + i().title} press={() => open.set(i())}>
          <Text style={type.label}>{i().title}</Text>
        </Tap>
      )}
    </Each>
    <Each of={open() ? [open()!] : []} key={(i) => i.id}>
      {(i) => <EditorWindow {...i()} close={() => open.set(undefined)} />}
    </Each>
  </View>
));

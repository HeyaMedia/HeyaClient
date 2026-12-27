// Cards that wait for the colors of their covers.
import { effect, mount, signal, Text, View } from "nsh";
import { restore } from "../../api/client";
import { watchPalettes } from "../../api/palettes";
import { Button } from "../../components/Controls";

const cover = (id: string, width = 320) =>
  `/v1/items/${id}/artwork/cover?w=${width}&v=0123456789ab`;

function Card(p: { name: string; covers: string[] }) {
  const line = signal("waits");
  effect(() =>
    watchPalettes(p.covers, (found, settled) => {
      line.set(found.map((c) => c ? c.join("+") || "none" : "?").join(" ") + (settled ? "." : ""));
    })
  );
  return <Text>{p.name + ": " + line()}</Text>;
}

function Palettes() {
  const ready = signal(false);
  const more = signal(false);
  const gone = signal(false);
  void restore().then(() => ready.set(true));
  return (
    <View>
      {ready()
        ? (
          <View>
            <Card name="one" covers={[cover("a"), cover("b")]} />
            <Card name="two" covers={[cover("a", 96), cover("none")]} />
            {gone() ? null : <Card name="three" covers={[cover("a"), cover("slow")]} />}
            {more() ? <Card name="four" covers={[cover("b")]} /> : null}
          </View>
        )
        : null}
      <Button id="more" label="More" press={() => more.set(true)} />
      <Button id="gone" label="Gone" press={() => gone.set(true)} />
    </View>
  );
}
mount(Palettes);

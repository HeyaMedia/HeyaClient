import { mount, signal, Text, View } from "nsh";
import { FilterBar } from "../components/Layout";
import { ink, type } from "../theme";

// Two chips share the label "Library": the whole section and a library of
// that name. Their keys tell them apart.
function Screen() {
  const active = signal("all");
  return (
    <View style={{ flex: 1, backgroundColor: ink.page, padding: 20, gap: 12 }}>
      <FilterBar
        items={["Library", "Library", "Shows"]}
        keys={["all", "library:7d0c", "shows"]}
        active={active()}
        choose={active.set}
      />
      <Text testID="chosen" style={type.body}>{active()}</Text>
    </View>
  );
}

mount(Screen);

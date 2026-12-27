// The list "All matches" of one library.
import { mount, signal, View } from "nsh";
import { restore } from "../../api/client";
import { LibraryReview } from "../../pages/admin/Metadata";
import { fill, ink } from "../../theme";

const ready = signal(false);
void restore().then(() => ready.set(true));
mount(() => (
  <View style={[fill, { backgroundColor: ink.page, padding: 24 }]}>
    {ready() ? <LibraryReview library="a-1" /> : null}
  </View>
));

// The other lyrics that the server has for a song. One press shows them instead.
import { Scroll, Text, View } from "nsh";
import { later, said, t } from "../../i18n";
import { fromServer } from "../../i18n/server";
import { Tap } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { ink, radius, type } from "../../theme";
import type { Sheet } from "./model";

const timings: Record<string, string> = {
  word: later("Word by word"),
  line: later("Line by line"),
  plain: later("Without times"),
  instrumental: later("Instrumental"),
};
const clock = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
};
const about = (other: Sheet["others"][number]) =>
  [
    other.title,
    other.duration_ms ? clock(other.duration_ms) : "",
    said(timings[other.timing ?? ""]),
  ].filter(Boolean).join(" · ");

export function OtherLyrics(p: {
  sheet: Sheet;
  searching: boolean;
  pick: (key: string) => void;
  close: () => void;
}) {
  return (
    // A root of its own: this stands in a condition.
    <View>
      <Modal
        label={t("Other lyrics")}
        title={t("Other lyrics")}
        eyebrow={p.sheet.source
          ? t("Showing {name}", { name: fromServer(p.sheet.source.name) })
          : undefined}
        closeId="lyrics-other-close"
        close={p.close}
        width={440}
      >
        <Scroll style={{ maxHeight: 360 }}>
          <View style={{ padding: 10, gap: 2 }}>
            {p.sheet.others.map((other) => (
              <Tap
                id={"lyrics-other-" + other.key}
                label={t("Show the lyrics from {name}", { name: fromServer(other.name) })}
                press={() => p.pick(other.key)}
                style={{ padding: 10, gap: 2, borderRadius: radius.button, cursor: "pointer" }}
                hover={{ backgroundColor: ink.hover }}
              >
                <Text style={type.body}>{fromServer(other.name)}</Text>
                {about(other) ? <Text style={type.meta}>{about(other)}</Text> : null}
              </Tap>
            ))}
            {p.searching || !p.sheet.others.length
              ? (
                <Text style={[type.meta, { padding: 10 }]}>
                  {p.searching ? t("Looking for lyrics…") : t("No other lyrics were found.")}
                </Text>
              )
              : null}
          </View>
        </Scroll>
      </Modal>
    </View>
  );
}

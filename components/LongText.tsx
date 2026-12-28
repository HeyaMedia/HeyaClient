// A text that starts short, with a button for the rest.
import { signal, Text, type TextStyle, View } from "nsh";
import { t } from "../i18n";
import { ink, type } from "../theme";
import { Tap } from "./Controls";

export function LongText(p: {
  id: string;
  text: string;
  lines: number;
  style?: TextStyle;
  /** About how many letters fit on a line. */
  letters?: number;
}) {
  const open = signal(false);
  const long = () => p.text.length > p.lines * (p.letters ?? 85);
  return (
    <View style={{ gap: 6, alignItems: "flex-start" }}>
      <Text
        style={[p.style ?? type.body, { numberOfLines: long() && !open() ? p.lines : undefined }]}
      >
        {/* A paragraph would leave the dots on a line of their own. */}
        {long() && !open() ? p.text.replace(/\s*\n\s*/g, " ") : p.text}
      </Text>
      {long()
        ? (
          <Tap
            id={p.id}
            label={open() ? t("Show less") : t("Read more")}
            press={() => open.update((v) => !v)}
          >
            <Text style={[type.label, { color: ink.accent }]}>
              {open() ? t("Show less") : t("Read more")}
            </Text>
          </Tap>
        )
        : null}
    </View>
  );
}

// A message from the server's administrator. It shows over every page and over
// video, and stays for a minute or until it is dismissed.
import { signal, Text, View } from "nsh";
import { capitals, t } from "../i18n";
import { Button } from "../components/Controls";
import { ink, radius, row, type } from "../theme";

const life = 60_000;
const serverMessage = signal<{ text: string; from: string } | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function showServerMessage(text: string, from: string) {
  clearTimeout(timer);
  serverMessage.set({ text, from });
  timer = setTimeout(() => serverMessage.set(null), life);
}
function dismiss() {
  clearTimeout(timer);
  serverMessage.set(null);
}

/** Mount once in the shell, after everything it has to cover. */
export function ServerMessage() {
  return (
    <>
      {serverMessage()
        ? (
          <View
            style={{
              position: "absolute",
              top: 76,
              alignSelf: "center",
              maxWidth: "100%",
              paddingHorizontal: 16,
              zIndex: 50,
            }}
          >
            <View
              testID="server-message"
              role="alert"
              accessibilityLiveRegion="assertive"
              style={[row, {
                gap: 16,
                maxWidth: 560,
                paddingLeft: 18,
                paddingRight: 10,
                paddingVertical: 12,
                borderRadius: radius.card,
                borderWidth: 1,
                borderColor: ink.accent,
                backgroundColor: ink.raised,
              }]}
            >
              <View style={{ flexShrink: 1, gap: 4 }}>
                <Text style={[type.mono, { fontSize: 10.5, color: ink.accent }]}>
                  {capitals(t("Message from {from}", { from: serverMessage()!.from }))}
                </Text>
                <Text style={type.body}>{serverMessage()!.text}</Text>
              </View>
              <Button small quiet id="dismiss-server-message" label="OK" press={dismiss} />
            </View>
          </View>
        )
        : null}
    </>
  );
}

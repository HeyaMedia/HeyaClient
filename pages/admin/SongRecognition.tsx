// Administration › Metadata: the AcoustID account that recognizes songs by their sound. The person
// allows it on the website of AcoustID with a short code. Heya never sees a password.
import { computed, openUrl, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import * as admin from "../../api/admin";
import { failure } from "../../api/client";
import { live } from "../../api/live";
import { Button } from "../../components/Controls";
import { ink, row, type } from "../../theme";
import { Group, Row } from "../settings/controls";
import { type Tone } from "./format";
import { Badge, Notice, Pending } from "./parts";

/** While somebody allows it on the website, the page looks this often. */
const LOOK = 5000;

export function SongRecognition() {
  const waits = signal(false);
  const state = live(async () => {
    const now = await admin.soundAccount();
    waits.set(now.state === "waiting");
    return now;
  }, () => waits() ? LOOK : Infinity);
  const busy = signal(false);
  const error = signal("");
  const is = (name: string) => state.data()?.state === name;
  // One answer for all readings, so a new look does not build the page anew.
  const waiting = computed(() => is("waiting"));
  const connected = computed(() => is("connected"));
  const refused = computed(() => is("refused"));
  const known = computed(() => !!state.data());
  const badge = (): [string, Tone] =>
    connected()
      ? [t("Connected"), "good"]
      : refused()
      ? [t("Key refused"), "poor"]
      : waiting()
      ? [t("Waiting"), "fair"]
      : [t("Not connected"), "quiet"];
  async function run(work: () => Promise<admin.SoundAccount>, open = false) {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const now = await work();
      state.set(now);
      waits.set(now.state === "waiting");
      if (open && now.link) await openUrl(now.link);
    } catch (e) {
      const issue = failure(e);
      error.set(
        issue.code === "acoustid_unavailable"
          ? t("AcoustID does not answer. Try again later.")
          : issue.message,
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <View style={{ gap: 16 }}>
      <Pending live={state} id="sound-account" what={t("the AcoustID connection")} />
      {error() ? <Notice id="sound-account-error" tone="poor" text={error()} /> : null}
      {known()
        ? (
          <View style={{ gap: 14 }}>
            <Group>
              <Row
                id="sound-account"
                name="AcoustID"
                description={connected()
                  ? t("Songs without a match are recognized by their sound.")
                  : refused()
                  ? t("AcoustID does not accept the connection any more. Connect it again.")
                  : t(
                    "Off. Connect AcoustID to find songs without good tags by their sound. An account is free.",
                  )}
              >
                <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                  <Badge id="sound-account-state" label={badge()[0]} tone={badge()[1]} />
                  {connected() || waiting()
                    ? (
                      <Button
                        small
                        quiet
                        id="sound-account-remove"
                        label={waiting() ? t("Cancel") : t("Disconnect")}
                        disabled={busy()}
                        press={() => void run(admin.disconnectSound)}
                      />
                    )
                    : (
                      <Button
                        small
                        id="sound-account-connect"
                        label={t("Connect AcoustID")}
                        disabled={busy()}
                        press={() => void run(admin.connectSound, true)}
                      />
                    )}
                </View>
              </Row>
            </Group>
            {waiting()
              ? (
                <View style={{ gap: 12 }}>
                  <Text style={type.body}>
                    {t(
                      "Sign in to AcoustID in your browser, and enter this code if it asks for one:",
                    )}
                  </Text>
                  <Text
                    testID="sound-account-code"
                    style={[type.mono, { fontSize: 26, letterSpacing: 4, color: ink.text }]}
                  >
                    {state.data()?.code ?? ""}
                  </Text>
                  <View style={row}>
                    <Button
                      small
                      id="sound-account-open"
                      label={t("Open AcoustID")}
                      press={() => {
                        const link = untracked(state.data)?.link;
                        if (link) void openUrl(link);
                      }}
                    />
                  </View>
                  <Text style={type.meta}>
                    {t("This page notices by itself when you have allowed it.")}
                  </Text>
                </View>
              )
              : null}
            <Text style={type.meta}>
              {t(
                "Heya only looks songs up. It submits nothing to AcoustID. This server sends it a fingerprint of the sound and the length of the song, with your key, and nothing goes through the Heya metadata service. Your audio stays here.",
              )}
            </Text>
          </View>
        )
        : null}
    </View>
  );
}

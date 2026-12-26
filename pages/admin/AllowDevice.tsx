// Signs a television in with the code on its screen: first who asks, then the press on Allow.
import { cleanup, signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import { failure } from "../../api/client";
import { allowDevice, digits, type WaitingDevice, waitingDevice } from "../../api/deviceCodes";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { ink, radius, row, type } from "../../theme";
import { Field, Notice } from "./parts";

function refusal(e: unknown) {
  const { code, message } = failure(e);
  if (code === "not_found") {
    return t(
      "This code is wrong or has ended. A code works for five minutes. Look at the device again.",
    );
  }
  if (code === "too_many_attempts") {
    return t("Too many wrong codes. Wait five minutes, then try again.");
  }
  if (code === "sign_in_required") return t("Sign in with your password to allow a device.");
  if (code === "route_not_found") return t("This needs a newer Heya server.");
  return message;
}

function Line(p: { name: string; value: string }) {
  return (
    <View style={[row, { gap: 14, minHeight: 32, alignItems: "flex-start" }]}>
      <Text style={[type.meta, { width: 90 }]}>{p.name}</Text>
      <Text style={[type.label, { flex: 1, numberOfLines: 2 }]}>{p.value}</Text>
    </View>
  );
}

export function AllowDevice(p: { close: () => void; allowed: (name: string) => void }) {
  const code = signal("");
  const found = signal<WaitingDevice | undefined>(undefined);
  const busy = signal(false);
  const error = signal("");
  let alive = true;
  cleanup(() => {
    alive = false;
  });
  async function look() {
    const wanted = untracked(code);
    if (untracked(busy)) return;
    if (wanted.length < 6) return error.set(t("Enter the six digits on the device."));
    busy.set(true);
    error.set("");
    try {
      const device = await waitingDevice(wanted);
      if (alive) found.set(device);
    } catch (e) {
      if (!alive) return;
      error.set(refusal(e));
      // A wrong code makes room for the next one.
      if (failure(e).status === 404) code.set("");
    } finally {
      busy.set(false);
    }
  }
  async function allow() {
    const device = untracked(found);
    if (!device || untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await allowDevice(device.code);
      if (alive) p.allowed(device.device?.trim() || device.app?.trim() || t("The device"));
    } catch (e) {
      if (!alive) return;
      error.set(refusal(e));
      // The code has ended: the device shows another one.
      if (failure(e).status === 404) {
        found.set(undefined);
        code.set("");
      }
    } finally {
      busy.set(false);
    }
  }
  const typed = (text: string) => {
    code.set(digits(text));
    if (untracked(error)) error.set("");
    if (untracked(code).length === 6) void look();
  };
  return (
    <Modal
      label={t("Allow a device")}
      title={found() ? t("Allow this device?") : t("Allow a device")}
      closeId="allow-close"
      close={() => {
        if (!untracked(busy)) p.close();
      }}
      width={460}
    >
      {found()
        ? (
          <View style={{ gap: 16 }}>
            <View
              testID="allow-device"
              style={{
                gap: 2,
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: radius.button,
                backgroundColor: ink.page,
              }}
            >
              <Line name={t("Device")} value={found()!.device?.trim() || t("Did not say")} />
              <Line name={t("App")} value={found()!.app?.trim() || t("Did not say")} />
              <Line name={t("Address")} value={found()!.address || t("Unknown")} />
            </View>
            {found()!.home === false
              ? (
                <Notice
                  id="allow-away"
                  tone="poor"
                  text={t("This device is not in your home network.")}
                />
              )
              : null}
            <Text style={[type.body, { color: ink.text }]}>
              {t(
                "Only allow a device that stands in front of you. It can then use Heya with your account, until you sign it out here.",
              )}
            </Text>
          </View>
        )
        : (
          <View style={{ gap: 16 }}>
            <Text style={[type.body, { color: ink.text }]}>
              {t(
                "On the television, choose to sign in with a code. Jellyfin apps call this Quick Connect. Then enter the six digits here.",
              )}
            </Text>
            <Field
              id="allow-code"
              label={t("Code")}
              value={code()}
              change={typed}
              placeholder="000000"
              autoComplete="off"
              submit={() => void look()}
            />
          </View>
        )}
      <View style={{ gap: 12, paddingTop: 16 }}>
        {error() ? <Notice id="allow-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end", flexWrap: "wrap" }]}>
          <Button
            id="allow-cancel"
            quiet
            label={t("Cancel")}
            disabled={busy()}
            press={() => p.close()}
          />
          {found()
            ? (
              <Button
                id="allow-yes"
                primary
                label={busy() ? t("Allowing…") : t("Allow")}
                disabled={busy()}
                press={() => void allow()}
              />
            )
            : (
              <Button
                id="allow-next"
                primary
                label={busy() ? t("Looking…") : t("Next")}
                disabled={busy() || code().length < 6}
                press={() => void look()}
              />
            )}
        </View>
      </View>
    </Modal>
  );
}

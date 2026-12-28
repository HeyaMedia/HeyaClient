// Administration › Users › Signed-in devices: what a device can and cannot play. It wins over
// what its app says, so the server converts for a television whose app promises too much.
import { signal, Text, untracked, View } from "nsh";
import { t } from "../../i18n";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { row, type } from "../../theme";
import { Choices, Notice } from "./parts";

type SignIn = Awaited<ReturnType<typeof admin.sessions>>[number];
type Abilities = SignIn["abilities"];
type Format = Exclude<keyof Abilities, "max_height">;

const formats: { id: Format; name: () => string }[] = [
  { id: "av1", name: () => "AV1" },
  { id: "hevc", name: () => "HEVC (H.265)" },
  { id: "ten_bit", name: () => t("10-bit video") },
  { id: "hdr", name: () => t("HDR and Dolby Vision") },
  { id: "dts", name: () => "DTS" },
  { id: "truehd", name: () => "Dolby TrueHD" },
];
const heights = [2160, 1440, 1080, 720, 480];

export function DeviceAbilities(
  p: { device: SignIn; close: () => void; saved: (name: string) => void },
) {
  const { id, client_name, abilities } = untracked(() => p.device);
  const name = client_name ?? "";
  const chosen = signal<Abilities>(abilities);
  const busy = signal(false);
  const error = signal("");
  const change = (part: Partial<Abilities>) => chosen.set({ ...untracked(chosen), ...part });
  const said = (value?: boolean | null) => value == null ? "app" : value ? "yes" : "no";
  async function save() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      await admin.setDeviceAbilities(id, untracked(chosen));
      p.saved(name);
    } catch (e) {
      error.set(
        failure(e).code === "not_found"
          ? t("This device has signed out meanwhile. Close this window and look again.")
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("What {name} can play", { name })}
      title={t("What {name} can play", { name })}
      closeId="close-abilities"
      close={p.close}
    >
      <View style={{ gap: 16 }}>
        <Text style={type.body}>
          {t(
            "Set this when films stutter, stay black or have no sound on this device. The server then converts what it cannot play. It holds from the next start of a film, also after the device signs in again.",
          )}
        </Text>
        <View style={[row, { flexWrap: "wrap", gap: 16, alignItems: "flex-start" }]}>
          <Each of={formats}>
            {(format) => (
              <Choices
                id={"ability-" + format().id}
                label={format().name()}
                items={[
                  { id: "app", label: t("Ask the app") },
                  { id: "yes", label: t("Can") },
                  { id: "no", label: t("Cannot") },
                ]}
                value={said(chosen()[format().id])}
                choose={(value) =>
                  change({ [format().id]: value === "app" ? null : value === "yes" })}
              />
            )}
          </Each>
        </View>
        <Choices
          id="ability-height"
          label={t("Largest picture")}
          items={[
            { id: "app", label: t("Ask the app") },
            ...heights.map((n) => ({ id: String(n), label: n === 2160 ? "4K" : n + "p" })),
          ]}
          value={String(chosen().max_height ?? "app")}
          choose={(value) => change({ max_height: value === "app" ? null : Number(value) })}
        />
        {error() ? <Notice id="abilities-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Cancel")} press={p.close} />
          <Button
            id="save-abilities"
            primary
            label={busy() ? t("Saving…") : t("Save")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

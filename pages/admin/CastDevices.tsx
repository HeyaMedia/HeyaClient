// Administration › Network › Server addresses: the Chromecasts that the server knows, one more
// by its address, and who may use each.
import { computed, signal, Text, untracked, View } from "nsh";
import { plural, sentences, t } from "../../i18n";
import * as admin from "../../api/admin";
import {
  addCastDevice,
  type CastDevice,
  castDevices,
  limitCastDevice,
  removeCastDevice,
} from "../../api/network";
import { describe, failure } from "../../api/client";
import { live, onNews } from "../../api/live";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { ink, rounding, row, type } from "../../theme";
import { when } from "./format";
import { Choices, confirmation, Field, narrow, Notice, outcome, Part, TickBox } from "./parts";

/** "192.168.1.20" or "192.168.1.20:8009", as somebody types it. */
export function deviceAddress(text: string) {
  const [, address, port] = /^(\d+\.\d+\.\d+\.\d+):(\d{1,5})$/.exec(text) ?? [];
  return address ? { address, port: Number(port) } : { address: text };
}

export function CastDevices() {
  const say = outcome();
  const confirm = confirmation();
  const state = live(castDevices, onNews);
  const typed = signal("");
  const wrong = signal("");
  const busy = signal(false);
  const limiting = signal<CastDevice | undefined>(undefined);

  async function add() {
    const text = untracked(typed).trim();
    if (!text || untracked(busy)) return;
    busy.set(true);
    wrong.set("");
    say.clear();
    try {
      const { name } = await addCastDevice(deviceAddress(text));
      typed.set("");
      say.say(t("Added {name}.", { name }));
      await state.refresh();
    } catch (e) {
      const { code } = failure(e);
      wrong.set(
        code === "device_unreachable"
          ? t("No Chromecast answers there. Is it on, and in the same network as the server?")
          : code === "not_a_private_address"
          ? t("That address is not in your home network.")
          : code === "invalid_input"
          ? t("Write it like {example}.", { example: "192.168.1.20" })
          : describe(e),
      );
    } finally {
      busy.set(false);
    }
  }
  const remove = (device: CastDevice) =>
    confirm.ask({
      title: t("Remove the device {name}?", { name: device.name }),
      text: sentences(
        t("What plays there stops."),
        t("An app at home that still finds the device brings it back, open to everyone."),
        t("To keep others away from it, choose who may use it instead."),
      ),
      action: t("Remove"),
      run: async () => {
        await removeCastDevice(device.id);
        say.say(t("Removed {name}.", { name: device.name }));
        await state.refresh();
      },
    });
  const access = (device: CastDevice) =>
    device.everyone ? t("Everyone may use it") : device.accounts.length
      ? plural(
        device.accounts.length,
        "Administrators and {n} account",
        "Administrators and {n} accounts",
      )
      : t("Only administrators");
  // An older server does not have the list.
  const known = computed(() => !!state.data());
  return (
    <>
      {confirm.view()}
      <If when={limiting()}>
        {(device) => (
          <WhoMayUse
            device={untracked(device)}
            close={() => limiting.set(undefined)}
            saved={() => {
              limiting.set(undefined);
              say.say(t("Saved."));
              void state.refresh();
            }}
          />
        )}
      </If>
      {known()
        ? (
          <Part id="cast-devices" title={t("Chromecasts")}>
            <Text style={type.meta}>
              {t("Heya's apps find them at home. Speaker groups count as devices of their own.")}
            </Text>
            {say.view("cast-devices-outcome")}
            <View>
              <Each of={state.data()!} key={(d) => d.id}>
                {(device) => (
                  <View
                    testID={"cast-" + device().id}
                    style={{
                      flexDirection: narrow() ? "column" : "row",
                      alignItems: narrow() ? "stretch" : "center",
                      gap: 14,
                      minHeight: 60,
                      paddingVertical: 8,
                      borderBottomWidth: 1,
                      borderColor: ink.rule,
                    }}
                  >
                    <View style={[row, { flex: narrow() ? undefined : 1, minWidth: 0, gap: 14 }]}>
                      <Icon name={device().video ? "tv" : "volume"} size={18} color={ink.muted} />
                      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                        <Text style={[type.title, { fontSize: 14, numberOfLines: 1 }]}>
                          {device().name}
                        </Text>
                        <Text style={[type.meta, { numberOfLines: 2 }]}>
                          {[
                            access(device()),
                            device().model,
                            device().address,
                            device().by_hand
                              ? t("Added by hand")
                              : t("Last seen {when}", { when: when(device().seen_at) }),
                          ].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                    </View>
                    <View style={[row, { gap: 8 }]}>
                      <Button
                        small
                        id={"cast-limit-" + device().id}
                        label={t("Who may use it")}
                        about={device().name}
                        press={() => limiting.set(untracked(device))}
                      />
                      <Button
                        small
                        quiet
                        id={"cast-remove-" + device().id}
                        label={t("Remove")}
                        about={device().name}
                        press={() => remove(untracked(device))}
                      />
                    </View>
                  </View>
                )}
              </Each>
              {state.data()!.length
                ? null
                : <Text style={type.meta}>{t("No Chromecast yet.")}</Text>}
            </View>
            <Field
              id="cast-address"
              label={t("Add one by its address")}
              value={typed()}
              change={(text) => {
                typed.set(text);
                wrong.set("");
              }}
              submit={() => void add()}
              autoComplete="off"
              placeholder="192.168.1.20"
              hint={t(
                "For one that the apps do not find, such as in another part of your network.",
              )}
              error={wrong() || undefined}
              disabled={busy()}
            />
            <View style={row}>
              <Button
                id="cast-add"
                icon="plus"
                label={busy() ? t("Adding…") : t("Add")}
                disabled={busy() || !typed().trim()}
                press={() => void add()}
              />
            </View>
          </Part>
        )
        : null}
    </>
  );
}

function WhoMayUse(p: { device: CastDevice; close: () => void; saved: () => void }) {
  const device = untracked(() => p.device);
  const users = live(admin.users, onNews);
  const everyone = signal(device.everyone);
  const chosen = signal(new Set(device.accounts));
  const busy = signal(false);
  const error = signal("");
  const others = () => (users.data() ?? []).filter((user) => !user.admin);
  function toggle(id: string) {
    const next = new Set(untracked(chosen));
    if (!next.delete(id)) next.add(id);
    chosen.set(next);
  }
  async function save() {
    if (untracked(busy)) return;
    busy.set(true);
    error.set("");
    try {
      const all = untracked(everyone);
      await limitCastDevice(device.id, {
        everyone: all,
        accounts: all ? [] : [...untracked(chosen)],
      });
      p.saved();
    } catch (e) {
      error.set(describe(e));
      busy.set(false);
    }
  }
  return (
    <Modal
      label={t("Who may use {name}", { name: device.name })}
      title={device.name}
      eyebrow={t("Who may use it")}
      closeId="cast-limit-close"
      close={p.close}
      width={480}
    >
      <View style={{ gap: 16, padding: 20 }}>
        <Choices
          id="cast-access"
          name={t("Who may use it")}
          items={[
            { id: "everyone", label: t("Every account") },
            { id: "some", label: t("Only some accounts") },
          ]}
          value={everyone() ? "everyone" : "some"}
          choose={(id) => everyone.set(id === "everyone")}
        />
        {everyone() ? null : (
          <View style={{ gap: 4 }}>
            <Each of={others()} key={(user) => user.id}>
              {(user) => (
                <Tap
                  id={"cast-user-" + user().username}
                  label={user().username}
                  selected={chosen().has(user().id)}
                  press={() => toggle(untracked(user).id)}
                  hover={{ backgroundColor: ink.hover }}
                  style={[row, {
                    gap: 12,
                    minHeight: 44,
                    paddingHorizontal: 10,
                    ...rounding.button,
                  }]}
                >
                  <TickBox on={chosen().has(user().id)} />
                  <Text style={type.label}>{user().username}</Text>
                </Tap>
              )}
            </Each>
            <Text style={type.meta}>
              {t("Administrators always may. What another account plays there stops.")}
            </Text>
          </View>
        )}
        {error() ? <Notice id="cast-limit-error" tone="poor" text={error()} /> : null}
        <View style={[row, { justifyContent: "flex-end" }]}>
          <Button
            primary
            id="cast-limit-save"
            label={busy() ? t("Saving…") : t("Save")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

// An administrator's menu of a station in the public directory: the other names that a
// search finds it by, for every account.
import { computed, signal, Text, untracked, View } from "nsh";
import { capitals, t } from "../../i18n";
import { request } from "../../api/client";
import { listenProblem } from "../../api/radio";
import { rights } from "../../api/rights";
import { Button, Circle } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { MenuButton } from "../../components/Menu";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { center, eases, ink, rounding, row, type } from "../../theme";
import { Field, Notice } from "../admin/parts";

const naming = signal<{ id: string; title: string } | undefined>(undefined);
const open = computed(() => !!naming());

/** `directory` is the station's ID there. Nothing shows without admin rights. */
export function StationMenu(p: { directory?: string; title: string }) {
  const may = computed(() => !!p.directory && !!rights()?.admin);
  return (
    <View>
      {may()
        ? (
          <MenuButton
            testID="station-menu"
            accessibilityLabel={t("More for {title}", { title: p.title })}
            items={[{ id: "also", label: t("Also find it as…"), icon: "plus" }]}
            onSelect={() => naming.set({ id: p.directory!, title: p.title })}
            style={[eases(), center, { width: 44, height: 44, ...rounding.button }]}
            hoverStyle={{ backgroundColor: ink.hover }}
          >
            <Icon name="more" size={18} color={ink.secondary} />
          </MenuButton>
        )
        : null}
    </View>
  );
}

function Form() {
  const station = untracked(naming)!;
  const name = signal("");
  const busy = signal(false);
  const error = signal("");
  const close = () => naming.set(undefined);
  const names = signal<string[] | undefined>(undefined);
  const unread = signal("");
  async function read() {
    unread.set("");
    try {
      names.set(
        await request("GET", "/v1/radio/directory/{id}/names", { path: { id: station.id } }),
      );
    } catch (e) {
      unread.set(
        t("Could not read the names. {listenProblem}", { listenProblem: listenProblem(e) }),
      );
    }
  }
  void read();
  async function remove(other: string) {
    error.set("");
    try {
      await request("DELETE", "/v1/radio/directory/{id}/names", {
        path: { id: station.id },
        query: { name: other },
      });
      names.update((all) => all?.filter((n) => n !== other));
    } catch (e) {
      error.set(
        t("Could not remove the name. {listenProblem}", { listenProblem: listenProblem(e) }),
      );
    }
  }
  async function save() {
    const also = untracked(name).trim();
    if (untracked(busy)) return;
    if (!also || also.length > 240) {
      error.set(also ? t("Use at most 240 characters.") : t("Enter a name."));
      return;
    }
    busy.set(true);
    error.set("");
    try {
      await request("POST", "/v1/radio/directory/{id}/names", {
        path: { id: station.id },
        body: { name: also },
      });
      name.set("");
      notify(t("A search for “{also}” now finds {title}.", { also, title: station.title }), {
        tone: "good",
      });
      await read();
    } catch (e) {
      error.set(t("Could not add the name. {listenProblem}", { listenProblem: listenProblem(e) }));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label={t("Also find it as")}
      title={t("Also find it as…")}
      eyebrow={station.title}
      closeId="close-station-name"
      close={close}
      width={480}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="station-name"
          label={t("Another name")}
          value={name()}
          change={(v) => name.set(v)}
          hint={t("Every account can then find the station by this name.")}
          autoComplete="off"
          submit={() => void save()}
        />
        {error() ? <Notice id="station-name-error" tone="poor" text={error()} /> : null}
        <View style={{ gap: 2 }}>
          <Text style={type.mono}>{capitals(t("Other names"))}</Text>
          {unread()
            ? (
              <Notice
                id="station-names-error"
                tone="fair"
                text={unread()}
                action={<Button small label={t("Retry")} press={() => void read()} />}
              />
            )
            : !names()
            ? <Text style={type.meta}>{t("Loading…")}</Text>
            : !names()!.length
            ? <Text style={type.meta}>{t("No other names yet.")}</Text>
            : null}
          <View>
            <Each of={names() ?? []} key={(n) => n}>
              {(n, i) => (
                <View style={[row, { gap: 10, minHeight: 44 }]}>
                  <Text style={[type.body, { flex: 1, minWidth: 0 }]}>{n()}</Text>
                  <Circle
                    id={"station-name-remove-" + i()}
                    label={t("Remove the name {value}", { value: n() })}
                    icon="close"
                    size={16}
                    color={ink.secondary}
                    press={() => void remove(n())}
                  />
                </View>
              )}
            </Each>
          </View>
        </View>
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label={t("Done")} press={close} />
          <Button
            id="station-name-save"
            primary
            icon="plus"
            label={busy() ? t("Adding…") : t("Add name")}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

export function NameDialog() {
  return <View>{open() ? <Form /> : null}</View>;
}

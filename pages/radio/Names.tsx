// An administrator's menu of a station in the public directory: another name that a
// search then finds it by, for every account.
import { computed, signal, untracked, View } from "nsh";
import { request } from "../../api/client";
import { listenProblem } from "../../api/radio";
import { rights } from "../../api/rights";
import { Button } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { MenuButton } from "../../components/Menu";
import { Modal } from "../../components/Modal";
import { notify } from "../../components/Toast";
import { center, ink, radius, row } from "../../theme";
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
            accessibilityLabel={"More for " + p.title}
            items={[{ id: "also", label: "Also find it as…", icon: "plus" }]}
            onSelect={() => naming.set({ id: p.directory!, title: p.title })}
            style={[center, { width: 44, height: 44, borderRadius: radius.button }]}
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
  async function save() {
    const also = untracked(name).trim();
    if (untracked(busy)) return;
    if (!also || also.length > 240) {
      error.set(also ? "Use at most 240 characters." : "Enter a name.");
      return;
    }
    busy.set(true);
    error.set("");
    try {
      await request("POST", "/v1/radio/directory/{id}/names", {
        path: { id: station.id },
        body: { name: also },
      });
      close();
      notify("A search for “" + also + "” now finds " + station.title + ".", { tone: "good" });
    } catch (e) {
      error.set("Could not add the name. " + listenProblem(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Also find it as"
      title="Also find it as…"
      eyebrow={station.title}
      closeId="close-station-name"
      close={close}
      width={480}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="station-name"
          label="Another name"
          value={name()}
          change={(v) => name.set(v)}
          hint="Every account can then find the station by this name."
          autoComplete="off"
          submit={() => void save()}
        />
        {error() ? <Notice id="station-name-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={close} />
          <Button
            id="station-name-save"
            primary
            icon="plus"
            label={busy() ? "Adding…" : "Add name"}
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

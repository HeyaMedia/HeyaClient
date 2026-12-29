// Settings › Requests: what this account asked for and what became of it. An administrator sees
// those of everybody, and connects HeyArr, which gets the titles.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { plural, said, t, tx } from "../../i18n";
import { describe } from "../../api/client";
import { live } from "../../api/live";
import {
  connect,
  disconnect,
  mayRequest,
  readAllRequests,
  readConnection,
  readRequests,
  requests,
  requestsChanged,
  type Wish,
  withdraw,
} from "../../api/requests";
import { fromServer } from "../../i18n/server";
import { rights } from "../../api/rights";
import { ArtView, Button } from "../../components/Controls";
import { openById } from "../../components/KnownFor";
import { states, tint, useRequests } from "../../components/RequestButton";
import { notify } from "../../components/Toast";
import { radius, rounding, row, type } from "../../theme";
import { Badge, Notice, Panel, Pending } from "../admin/parts";
import { SecretDialog } from "../admin/SecretDialog";
import { Group, Row } from "./controls";

const about = (wish: Wish) =>
  [
    wish.kind === "movie" ? t("Movie") : wish.kind === "series" ? t("Series") : t("Album"),
    wish.artist,
    wish.released?.slice(0, 4),
    wish.seasons.length
      ? plural(wish.seasons.length, "Season {list}", "Seasons {list}", {
        list: wish.seasons.join(", "),
      })
      : "",
    wish.account ? t("for {name}", { name: wish.account }) : "",
  ].filter(Boolean).join("  ·  ");

function Line(p: { wish: Wish; admin: boolean; done: () => void }) {
  const busy = signal(false);
  async function remove() {
    if (untracked(busy)) return;
    busy.set(true);
    try {
      await withdraw(p.wish.id);
      p.done();
    } catch (e) {
      notify(describe(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <View testID={"wish-" + p.wish.id} style={[row, { gap: 14, paddingVertical: 10 }]}>
      <View
        style={{
          width: 44,
          height: p.wish.kind === "album" ? 44 : 66,
          ...rounding.art,
          overflow: "hidden",
        }}
      >
        <ArtView
          src={p.wish.image ?? undefined}
          radius={radius.art}
          fallbackIcon={p.wish.kind === "album" ? "music" : "movie"}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Text style={[type.label, { numberOfLines: 1 }]}>{p.wish.title}</Text>
        <Text style={[type.meta, { numberOfLines: 1 }]}>{about(p.wish)}</Text>
        {p.wish.note
          ? <Text style={[type.meta, { numberOfLines: 2 }]}>{fromServer(p.wish.note)}</Text>
          : null}
      </View>
      <Text style={[type.meta, { color: tint(p.wish.state) }]}>{said(states[p.wish.state])}</Text>
      {p.wish.item_id
        ? (
          <Button
            small
            id={"wish-open-" + p.wish.id}
            label={t("Open")}
            about={p.wish.title}
            press={() => void openById(p.wish.item_id!)}
          />
        )
        : p.wish.state === "asked" || p.admin && p.wish.state !== "in_library"
        ? (
          <Button
            small
            quiet
            id={"wish-remove-" + p.wish.id}
            label={t("Withdraw")}
            about={p.wish.title}
            disabled={busy()}
            press={() => void remove()}
          />
        )
        : null}
    </View>
  );
}

const troubles = (state: string) =>
  state === "unreachable"
    ? t("HeyArr does not answer. Requests wait until it does.")
    : state === "key_refused"
    ? t("HeyArr refuses the key. Make a new one there, and enter it here.")
    : state === "address_refused"
    ? t("HeyArr refuses this address. Its name is missing in HEYARR_HOSTS.")
    : "";

function Connection(p: { done: () => void }) {
  const state = live(() => readConnection());
  const editing = signal(false);
  const set = () => !!state.data()?.address;
  const again = () => {
    void state.refresh();
    p.done();
  };
  return (
    <>
      <Pending live={state} id="requests-connection" what="HeyArr" />
      {state.data()
        ? (
          <Group>
            <Row
              id="requests-heyarr"
              name="HeyArr"
              description={state.data()!.address ||
                t("Gets the titles that people ask for. Without it, nobody sees a Request button.")}
            >
              <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
                <Badge
                  label={set()
                    ? tx("a badge: the service is entered", "Set up")
                    : t("Not connected")}
                  tone={set() ? "good" : "quiet"}
                />
                <Button
                  small
                  id="requests-edit"
                  label={set() ? t("Change") : t("Connect")}
                  press={() => editing.set(true)}
                />
              </View>
            </Row>
          </Group>
        )
        : null}
      {editing()
        ? (
          <SecretDialog
            id="requests-connection"
            label={t("Connection to HeyArr")}
            title="HeyArr"
            about={t(
              "Make the key in HeyArr, under Settings, Account, as a key for programs. The server stores it encrypted.",
            )}
            fields={[
              { key: "address", id: "requests-address", label: t("Address"), plain: true },
              { key: "key", id: "requests-key", label: t("Key") },
            ]}
            missing={t("Enter the address and the key.")}
            save={connect}
            saved={t("HeyArr is connected.")}
            remove={set() ? disconnect : undefined}
            removed={t("HeyArr is disconnected.")}
            close={() => editing.set(false)}
            done={again}
          />
        )
        : null}
    </>
  );
}

export function RequestsPanel() {
  useRequests();
  const admin = computed(() => !!rights()?.admin);
  const everybody = signal<Wish[] | undefined>(undefined);
  const readAll = () => {
    if (untracked(admin)) {
      readAllRequests().then((a) => everybody.set(a.requests)).catch(() => {});
    }
  };
  effect(() => {
    requestsChanged();
    // Reading writes signals, which an effect must not do while it runs.
    if (admin()) queueMicrotask(readAll);
  });
  const again = () => {
    void readRequests();
    readAll();
  };
  const list = computed(() => (admin() ? everybody() : undefined) ?? requests()?.requests ?? []);
  const trouble = () => troubles(requests()?.state ?? "");
  return (
    <Panel gap={22}>
      {admin() ? <Connection done={again} /> : null}
      {trouble() ? <Notice id="requests-trouble" tone="poor" text={trouble()} /> : null}
      {list().length
        ? (
          <View testID="wishes">
            <Each of={list()} key={(w) => w.id}>
              {(wish) => <Line wish={wish()} admin={admin()} done={again} />}
            </Each>
          </View>
        )
        : requests()?.state === "ready"
        ? (
          <Notice
            id="no-requests"
            text={mayRequest()
              ? t(
                "No requests yet. Press Request on a title that is not in your library, such as on a person's page or in a collection.",
              )
              : t("This account cannot request titles.")}
          />
        )
        : null}
      {!admin() && requests()?.state === "not_connected"
        ? <Notice id="requests-off" text={t("HeyArr is not connected.")} />
        : null}
    </Panel>
  );
}

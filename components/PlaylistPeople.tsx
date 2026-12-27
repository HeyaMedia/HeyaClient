// Who has a playlist, and what they may do. Its owner adds and removes people;
// everybody else sees who takes part.
import { computed, effect, signal, Text, untracked, View } from "nsh";
import { capitals, t } from "../i18n";
import { describe } from "../api/client";
import { live } from "../api/live";
import {
  findPeople,
  playlistPeople,
  type PlaylistPerson,
  removePerson,
  setPerson,
} from "../api/playlistPeople";
import type { Playlist } from "../api/playlists";
import { Choices, Field, Notice } from "../pages/admin/parts";
import { ink, rounding, row, type } from "../theme";
import { Button, Circle } from "./Controls";
import { Modal } from "./Modal";

const quiet = () => 0;

export function PlaylistPeople(p: { list: Playlist; close: () => void }) {
  const list = untracked(() => p.list);
  const state = live(() => playlistPeople(list.id), quiet, () => "playlist-people:" + list.id);
  const words = signal("");
  const found = signal<{ id: string; name: string }[] | undefined>(undefined);
  const busy = signal(false);
  const problem = signal("");
  const known = computed(() => !!state.data());
  const mine = computed(() => !!state.data()?.mine);
  const people = computed((): PlaylistPerson[] => state.data()?.people ?? []);
  const others = computed(() =>
    (found() ?? []).filter((one) => !people().some((now) => now.id === one.id))
  );
  // Without words the server names whom it can.
  effect(() => {
    if (!mine()) return;
    const q = words().trim();
    let active = true;
    const timer = setTimeout(() => {
      findPeople(list.id, q).then(
        (all) => active && found.set(all),
        (e) => active && problem.set(describe(e)),
      );
    }, q ? 250 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  });
  const act = async (run: () => Promise<unknown>) => {
    if (untracked(busy)) return;
    busy.set(true);
    problem.set("");
    try {
      await run();
    } catch (e) {
      problem.set(describe(e));
    } finally {
      await state.refresh();
      busy.set(false);
    }
  };
  const line = [row, {
    gap: 10,
    flexWrap: "wrap",
    alignContent: "center",
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: 14,
    ...rounding.button,
    borderWidth: 1,
    borderColor: ink.rule,
  }] as const;
  return (
    <Modal
      label={t("People")}
      title={list.name}
      eyebrow={capitals(t("People"))}
      closeId="people-close"
      close={p.close}
      width={600}
    >
      <View style={{ padding: 20, gap: 18 }}>
        <Text style={type.body}>
          {mine()
            ? t(
              "Everybody here has this playlist among their own. Each person hears only songs from libraries that they can open.",
            )
            : t("Everybody here has this playlist.")}
        </Text>
        {problem() ? <Notice id="people-problem" tone="poor" text={problem()} /> : null}
        {known()
          ? (
            <View style={{ gap: 8 }}>
              <View testID="people-owner" style={line}>
                <Text style={[type.label, { flex: 1 }]}>{state.data()!.owner.name}</Text>
                <Text style={type.meta}>{t("Made it")}</Text>
              </View>
              <Each of={people()} key={(one) => one.id}>
                {(one) => (
                  <View testID={"person-" + one().id} style={line}>
                    <Text style={[type.label, { flex: 1, minWidth: 120 }]}>{one().name}</Text>
                    {mine()
                      ? (
                        <View style={[row, { gap: 6 }]}>
                          <Choices
                            id={"person-may-" + one().id}
                            name={t("What {name} may do", { name: one().name })}
                            items={[
                              { id: "listen", label: t("Listen") },
                              { id: "change", label: t("Listen and change") },
                            ]}
                            value={one().may_change ? "change" : "listen"}
                            choose={(id) =>
                              void act(() =>
                                setPerson(list.id, untracked(one).id, id === "change")
                              )}
                          />
                          <Circle
                            size={15}
                            id={"person-remove-" + one().id}
                            icon="close"
                            label={t("Remove {name}", { name: one().name })}
                            disabled={busy()}
                            press={() => void act(() => removePerson(list.id, untracked(one).id))}
                          />
                        </View>
                      )
                      : (
                        <Text style={type.meta}>
                          {one().may_change ? t("Listens and changes") : t("Listens")}
                        </Text>
                      )}
                  </View>
                )}
              </Each>
            </View>
          )
          : (
            <Text style={type.meta}>
              {state.error() ? describe(state.error()) : t("Loading…")}
            </Text>
          )}
        {mine()
          ? (
            <View style={{ gap: 8 }}>
              <Field
                id="people-find"
                label={t("Add someone")}
                value={words()}
                change={(value) => words.set(value)}
                placeholder={t("Name")}
              />
              <Each of={others()} key={(one) => one.id}>
                {(one) => (
                  <View testID={"found-" + one().id} style={line}>
                    <Text style={[type.label, { flex: 1 }]}>{one().name}</Text>
                    <Button
                      small
                      id={"person-add-" + one().id}
                      label={t("Add")}
                      about={one().name}
                      disabled={busy()}
                      press={() => void act(() => setPerson(list.id, untracked(one).id, true))}
                    />
                  </View>
                )}
              </Each>
              {found() && !others().length
                ? (
                  <Text style={type.meta}>
                    {words().trim()
                      ? t("Nobody with this name can be added.")
                      : t("There is nobody to add.")}
                  </Text>
                )
                : null}
            </View>
          )
          : null}
      </View>
    </Modal>
  );
}

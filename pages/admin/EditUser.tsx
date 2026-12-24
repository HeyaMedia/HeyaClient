// Edit one account: the libraries it opens, its role and its sign-in. One Save
// sends every change together.
import { computed, signal, Text, untracked, View } from "nsh";
import * as admin from "../../api/admin";
import type { AdminLibrary } from "../../api/admin";
import { describe } from "../../api/client";
import { type Kind, kinds, type User } from "../../api/types";
import { Button, Tap } from "../../components/Controls";
import { Icon, KindIcon } from "../../components/Icon";
import { Modal, modalScope } from "../../components/Modal";
import { ink, radius, row, tint, tintWash, type } from "../../theme";
import { count, named, plural } from "./format";
import { kindIcons } from "./LibraryCards";
import { Choices, confirmation, Notice, Switch } from "./parts";

type Changes = Parameters<typeof admin.changeUser>[1];

/** "All libraries", "9 of 15 libraries" or "No libraries". */
export function accessText(user: User, total: number) {
  if (user.all_libraries) return "All libraries";
  const n = user.library_ids.length;
  return n ? count(n) + " of " + plural(total, "library", "libraries") : "No libraries";
}

/** Why the role and the sign-in of this account have to stay. */
export function lockedText(user: User, users: User[], self: boolean) {
  if (user.admin && user.enabled && users.filter((u) => u.admin && u.enabled).length === 1) {
    return "This is the only administrator. Make another account an administrator first.";
  }
  return self
    ? "This app is signed in with this account. Another administrator can change it."
    : "";
}

function LibraryChip(p: { library: AdminLibrary; on: boolean; change: () => void }) {
  const scope = modalScope();
  const kind = () => p.library.kind;
  return (
    <Tap
      id={"grant-" + p.library.id}
      label={p.library.name}
      selected={p.on}
      press={() => {
        scope.changed();
        p.change();
      }}
      style={[row, {
        gap: 7,
        minHeight: 40,
        paddingHorizontal: 12,
        maxWidth: "100%",
        borderRadius: radius.button,
        borderWidth: 1,
        borderColor: p.on ? tint(kind()) : ink.rule,
        backgroundColor: p.on ? tintWash(kind()) : ink.raised,
      }]}
    >
      <Icon name={p.on ? "check" : "plus"} size={14} color={p.on ? tint(kind()) : ink.muted} />
      <Text
        style={[type.label, { numberOfLines: 1, color: p.on ? ink.text : ink.secondary }]}
      >
        {p.library.name}
      </Text>
    </Tap>
  );
}

export function EditUser(p: {
  user: User;
  users: User[];
  libraries: AdminLibrary[];
  self: boolean;
  close: () => void;
  done: (text: string) => void;
  resetPassword: () => void;
  remove: () => void;
}) {
  const user = p.user;
  const tab = signal("access");
  const all = signal(user.all_libraries);
  const chosen = signal<string[]>(user.library_ids);
  const administrator = signal(user.admin);
  const enabled = signal(user.enabled);
  const busy = signal(false);
  const error = signal("");
  const confirm = confirmation();
  const locked = computed(() => lockedText(user, p.users, p.self));
  const groups = computed(() =>
    kinds.map((kind) => ({ kind, libraries: p.libraries.filter((l) => l.kind === kind) }))
      .filter((g) => g.libraries.length)
  );
  const access = computed<Changes>(() => {
    if (all()) return user.all_libraries ? {} : { all_libraries: true };
    const same = chosen().length === user.library_ids.length &&
      chosen().every((id) => user.library_ids.includes(id));
    return same && !user.all_libraries ? {} : { library_ids: chosen() };
  });
  const changes = computed<Changes>(() => ({
    ...access(),
    ...(administrator() === user.admin ? {} : { admin: administrator() }),
    ...(enabled() === user.enabled ? {} : { enabled: enabled() }),
  }));
  const dirty = computed(() => Object.keys(changes()).length > 0);

  async function send() {
    busy.set(true);
    error.set("");
    try {
      await admin.changeUser(user.id, untracked(changes));
      p.done("Saved the account of " + user.username + ".");
      p.close();
    } catch (e) {
      error.set(describe(e));
    } finally {
      busy.set(false);
    }
  }
  function save() {
    if (untracked(busy) || !untracked(dirty)) return;
    const next = untracked(changes);
    if (next.admin === undefined && next.enabled !== false) return void send();
    const parts = [
      next.admin === undefined
        ? ""
        : next.admin
        ? "Give " + user.username + " full control of this server?"
        : "Take the administrator role from " + user.username + "?",
      next.enabled === false ? user.username + " can no longer sign in." : "",
      "The account signs out on every device.",
    ];
    confirm.ask({
      title: "Save these changes?",
      text: parts.filter(Boolean).join(" "),
      action: "Save changes",
      run: send,
    });
  }

  const pick = (kind: Kind) => {
    const ids = p.libraries.filter((l) => l.kind === kind).map((l) => l.id);
    chosen.update((now) =>
      ids.every((id) => now.includes(id))
        ? now.filter((id) => !ids.includes(id))
        : [...new Set([...now, ...ids])]
    );
  };

  return (
    <Modal
      form
      label={"Edit " + user.username}
      title={user.username}
      closeId="close-user"
      close={p.close}
      width={600}
      actions={
        <Button
          small
          primary
          id="user-save"
          label={busy() ? "Saving…" : "Save"}
          disabled={busy() || !dirty()}
          press={save}
        />
      }
    >
      <View style={{ gap: 14 }}>
        <Choices
          id="user-tab"
          items={[{ id: "access", label: "Access" }, { id: "account", label: "Account" }]}
          value={tab()}
          choose={(id) => tab.set(id)}
        />
        {tab() === "access"
          ? (
            <View style={{ gap: 14 }}>
              <Switch
                id="grant-all"
                name="All libraries, also new ones"
                description="Libraries you add later open for this account by themselves."
                on={all()}
                change={(on) => all.set(on)}
              />
              {!all() && !p.libraries.length
                ? <Text style={type.body}>The server has no libraries yet.</Text>
                : null}
              <Each of={all() ? [] : groups()} key={(g) => g.kind}>
                {(g) => (
                  <View style={{ gap: 8 }}>
                    <View style={[row, { gap: 9 }]}>
                      <KindIcon name={kindIcons[g().kind]} tint={g().kind} size={26} />
                      <Text style={[type.label, { flex: 1 }]}>{named(g().kind)}</Text>
                      {g().libraries.length > 1
                        ? (
                          <Button
                            small
                            quiet
                            id={"grant-kind-" + g().kind}
                            label={g().libraries.every((l) => chosen().includes(l.id))
                              ? "None"
                              : "All"}
                            press={() => pick(g().kind)}
                          />
                        )
                        : null}
                    </View>
                    <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
                      <Each of={g().libraries} key={(l) => l.id}>
                        {(l) => (
                          <LibraryChip
                            library={l()}
                            on={chosen().includes(l().id)}
                            change={() =>
                              chosen.update((now) =>
                                now.includes(l().id)
                                  ? now.filter((id) => id !== l().id)
                                  : [...now, l().id]
                              )}
                          />
                        )}
                      </Each>
                    </View>
                  </View>
                )}
              </Each>
              {user.admin
                ? (
                  <Text style={type.meta}>
                    Administrators also need a library here to browse and play it.
                  </Text>
                )
                : null}
            </View>
          )
          : (
            <View style={{ gap: 12 }}>
              <Switch
                id="user-admin"
                name="Administrator"
                description="Can change libraries, accounts and every server setting."
                on={administrator()}
                disabled={!!locked()}
                change={(on) => administrator.set(on)}
              />
              <Switch
                id="user-enabled"
                name="Can sign in"
                description="Off ends every session of this account. Its progress and lists stay."
                on={enabled()}
                disabled={!!locked()}
                change={(on) => enabled.set(on)}
              />
              {locked() ? <Notice id="user-locked" tone="quiet" text={locked()} /> : null}
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Button
                  small
                  id="user-password"
                  label="Reset password…"
                  press={p.resetPassword}
                />
                {locked() ? null : (
                  <Button
                    small
                    quiet
                    id="user-delete"
                    label="Delete account…"
                    press={p.remove}
                  />
                )}
              </View>
            </View>
          )}
        {error() ? <Notice id="user-error" tone="poor" text={error()} /> : null}
      </View>
      {confirm.view()}
    </Modal>
  );
}

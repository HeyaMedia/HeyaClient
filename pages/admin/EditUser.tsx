// Edit one account: the libraries it opens, its role and its sign-in. One Save
// sends every change together.
import type { OutsideLimits } from "../../api/outside";
import { musicBitrates, pictureLimits } from "../../preferences";
import { bitrate } from "../../library";
import { computed, Scroll, signal, Text, untracked, View } from "nsh";
import { listed, plural, sentences, t, tx } from "../../i18n";
import * as admin from "../../api/admin";
import type { AdminLibrary } from "../../api/admin";
import { describe } from "../../api/client";
import { type Kind, kinds, type User } from "../../api/types";
import { Button, Tap } from "../../components/Controls";
import { Icon, KindIcon } from "../../components/Icon";
import { Modal, modalScope } from "../../components/Modal";
import { ink, rounding, row, tint, tintWash, type } from "../../theme";
import { count, named } from "./format";
import { kindIcons } from "./LibraryCards";
import { Choices, confirmation, Notice, Switch } from "./parts";

type Changes = Parameters<typeof admin.changeUser>[1];

/** "All libraries", "9 of 15 libraries" or "No libraries". */
export function accessText(user: User, total: number) {
  const n = user.library_ids.length;
  const libraries = user.all_libraries
    ? t("All libraries")
    : n
    ? plural(total, "{value} of {n} library", "{value} of {n} libraries", { value: count(n) })
    : t("No libraries");
  const age = ageOf(user).max_age;
  return age == null ? libraries : t("{libraries}, up to age {age}", { libraries, age });
}

/** The age limit of an account. A server from before age limits sends none. */
const ageOf = (user: User): User["age"] => user.age ?? {};

const asServer = {
  max_streams: null,
  max_video_height: null,
  max_video_kbps: null,
  max_music_kbps: null,
} as Required<OutsideLimits>;
const outsideNames = Object.keys(asServer) as (keyof OutsideLimits)[];
/** The own limits of an account outside the home. A server before 0.1.14 has none. */
const outsideOf = (user: User) => user.outside as OutsideLimits | undefined;

/** Why the role and the sign-in of this account have to stay. */
function lockedText(user: User, users: User[], self: boolean) {
  if (user.admin && user.enabled && users.filter((u) => u.admin && u.enabled).length === 1) {
    return t("This is the only administrator. Make another account an administrator first.");
  }
  return self
    ? t("This app is signed in with this account. Another administrator can change it.")
    : "";
}

export const unlimited = {
  max_video_height: null,
  max_video_kbps: null,
  max_music_kbps: null,
  max_streams: null,
  may_convert_video: true,
};
/** What a new account may do besides playing. */
export const usualRights = {
  may_download: true,
  may_edit_metadata: false,
  may_see_activity: false,
  may_translate: true,
  may_fetch_subtitles: true,
  may_share_playing: true,
  may_use_ai: false,
  may_use_mcp: true,
  may_request: false,
};
type Limits = User["streaming"];
const limitNames = Object.keys(unlimited) as (keyof typeof unlimited)[];
const same = (a: Limits, b: Limits) =>
  limitNames.every((key) => (a[key] ?? unlimited[key]) === (b[key] ?? unlimited[key]));
export const mbps = (kbps: number) => bitrate(kbps * 1000);

/** "No limits", or the limits in short, such as "1080p, 8 Mbit/s, 2 streams". */
export function limitsText(limits: Limits) {
  return listed(
    limits.max_video_height ? limits.max_video_height + "p" : "",
    limits.max_video_kbps ? mbps(limits.max_video_kbps) : "",
    limits.max_music_kbps
      ? t("music {maxMusicKbps}", { maxMusicKbps: mbps(limits.max_music_kbps) })
      : "",
    limits.max_streams ? plural(limits.max_streams, "{n} stream", "{n} streams") : "",
    limits.may_convert_video === false ? t("no conversion") : "",
  ) || t("No limits");
}

/** One limit: none, a usual value, or the unusual one that is set already. */
/** A limit outside the home: what the server says, none, or a value of the account. */
function OwnLimit(p: {
  id: string;
  label: string;
  none: string;
  values: number[];
  value: number | null | undefined;
  say: (value: number) => string;
  change: (value: number | null) => void;
}) {
  const values = () => p.value && !p.values.includes(p.value) ? [...p.values, p.value] : p.values;
  return (
    <Choices
      id={p.id}
      label={p.label}
      items={[
        { id: "server", label: t("As the server") },
        { id: "0", label: p.none },
        ...values().map((n) => ({ id: String(n), label: p.say(n) })),
      ]}
      value={p.value == null ? "server" : String(p.value)}
      choose={(id) => p.change(id === "server" ? null : Number(id))}
    />
  );
}

export function Limit(p: {
  id: string;
  label: string;
  none: string;
  values: number[];
  value: number | null | undefined;
  say: (value: number) => string;
  change: (value: number | null) => void;
}) {
  const values = () =>
    p.value && !p.values.includes(p.value)
      ? [...p.values, p.value].sort((a, b) => p.values[0] < p.values[1] ? a - b : b - a)
      : p.values;
  return (
    <Choices
      id={p.id}
      label={p.label}
      items={[
        { id: "0", label: p.none },
        ...values().map((n) => ({ id: String(n), label: p.say(n) })),
      ]}
      value={String(p.value ?? 0)}
      choose={(id) => p.change(Number(id) || null)}
    />
  );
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
        ...rounding.button,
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
  rename: () => void;
  remove: () => void;
}) {
  const user = p.user;
  const tab = signal("access");
  const all = signal(user.all_libraries);
  const chosen = signal<string[]>(user.library_ids);
  const administrator = signal(user.admin);
  const enabled = signal(user.enabled);
  const limits = signal<Limits>(user.streaming);
  const outsideBefore = outsideOf(user);
  const outside = signal({ ...asServer, ...outsideBefore });
  const sameOutside = () =>
    outsideNames.every((key) => outside()[key] === (outsideBefore?.[key] ?? null));
  const rights = signal(user.permissions);
  const before = ageOf(user);
  const age = signal(before);
  const limited = computed(() => age().max_age != null);
  const sameAge = () =>
    (age().max_age ?? null) === (before.max_age ?? null) &&
    (!limited() || !!age().show_unrated === !!before.show_unrated);
  // An editor would see titles that the limit hides.
  // A new limit also ends sharing on the server. It can come back once the limit is saved.
  const limiting = computed(() => limited() && !sameAge());
  const allowed = computed(() => ({
    ...rights(),
    ...(limited() ? { may_edit_metadata: false } : {}),
    ...(limiting() ? { may_share_playing: false } : {}),
  }));
  const right = (part: Partial<typeof usualRights>) =>
    rights.update((now) => ({ ...now, ...part }));
  const endTwoStep = () =>
    confirm.ask({
      title: t("Turn off two-step sign-in"),
      text: t(
        "{username} can then sign in with the password alone. Do this when they lost their phone, and ask them to set it up again.",
        { username: user.username },
      ),
      action: t("Turn off"),
      run: async () => {
        await admin.endTwoStep(user.id);
        p.done(t("Two-step sign-in is off for {username}.", { username: user.username }));
        p.close();
      },
    });
  const sameRights = () =>
    (Object.keys(usualRights) as (keyof typeof usualRights)[])
      .every((key) => allowed()[key] === user.permissions[key]);
  const limit = (part: Partial<Limits>) => limits.update((now) => ({ ...now, ...part }));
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
    const unchanged = chosen().length === user.library_ids.length &&
      chosen().every((id) => user.library_ids.includes(id));
    return unchanged && !user.all_libraries ? {} : { library_ids: chosen() };
  });
  // An administrator has no limits, so the role lifts them.
  const lifts = computed(() =>
    administrator() &&
    (!same(user.streaming, unlimited) || outsideNames.some((key) => outsideBefore?.[key] != null) ||
      !user.permissions.may_download || before.max_age != null)
  );
  const changes = computed<Changes>(() => ({
    ...access(),
    ...(administrator() || same(limits(), user.streaming) ? {} : { streaming: limits() }),
    ...(administrator() || sameOutside() ? {} : { outside: outside() }),
    ...(administrator() || sameRights() ? {} : { permissions: allowed() }),
    ...(administrator() || sameAge() ? {} : { age: age() }),
    ...(lifts() ? { clears_limits: true } : {}),
    ...(administrator() === user.admin ? {} : { admin: administrator() }),
    ...(enabled() === user.enabled ? {} : { enabled: enabled() }),
  }));
  const dirty = computed(() => Object.keys(changes()).length > 0);

  async function send() {
    busy.set(true);
    error.set("");
    try {
      await admin.changeUser(user.id, untracked(changes));
      p.done(t("Saved the account of {username}.", { username: user.username }));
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
      next.admin === undefined ? "" : next.admin
        ? sentences(
          t("Give {username} full control of this server?", { username: user.username }),
          untracked(lifts) ? t("Its limits end.") : "",
        )
        : t("Take the administrator role from {username}?", { username: user.username }),
      next.enabled === false
        ? t("{username} can no longer sign in.", { username: user.username })
        : "",
      t("The account signs out on every device."),
    ];
    confirm.ask({
      title: t("Save these changes?"),
      text: sentences(...parts),
      action: t("Save changes"),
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
      tall
      label={t("Edit {username}", { username: user.username })}
      title={user.username}
      closeId="close-user"
      close={p.close}
      width={600}
      actions={
        <Button
          small
          primary
          id="user-save"
          label={busy() ? t("Saving…") : t("Save")}
          disabled={busy() || !dirty()}
          press={save}
        />
      }
    >
      <Scroll testID="user-scroll" style={{ flex: 1 }} contentStyle={{ gap: 14, padding: 20 }}>
        <Choices
          id="user-tab"
          items={[
            { id: "access", label: t("Access") },
            {
              id: "streaming",
              label: tx("playback from the server, with its limits", "Streaming"),
            },
            ...(outsideBefore ? [{ id: "outside", label: t("From outside") }] : []),
            { id: "account", label: t("Account") },
          ]}
          value={tab()}
          choose={(id) => tab.set(id)}
        />
        {tab() === "access"
          ? (
            <View style={{ gap: 14 }}>
              <Switch
                id="grant-all"
                name={t("All libraries, also new ones")}
                description={t("Libraries you add later open for this account by themselves.")}
                on={all()}
                change={(on) => all.set(on)}
              />
              {!all() && !p.libraries.length
                ? <Text style={type.body}>{t("The server has no libraries yet.")}</Text>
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
                              ? t("None")
                              : t("All")}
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
              {administrator() ? null : (
                <View style={{ gap: 12 }}>
                  <Limit
                    id="limit-age"
                    label={t("Age limit for movies and shows")}
                    none={t("No limit")}
                    values={[7, 10, 13, 16, 18]}
                    value={age().max_age}
                    say={(n) => t("Up to {value}", { value: n })}
                    change={(max_age) => age.update((now) => ({ ...now, max_age }))}
                  />
                  {limited()
                    ? (
                      <Switch
                        id="age-unrated"
                        name={t("Also show titles without a rating")}
                        description={t(
                          "Keep this off for a child. A title without a rating can hold anything.",
                        )}
                        on={!!age().show_unrated}
                        change={(show_unrated) => age.update((now) => ({ ...now, show_unrated }))}
                      />
                    )
                    : null}
                  {limited()
                    ? (
                      <Text style={type.meta}>
                        {t(
                          "Music, books and podcasts have no age rating, so the limit does not cover them. Leave out their libraries if they do not fit.",
                        )}
                      </Text>
                    )
                    : null}
                </View>
              )}
              {user.admin
                ? (
                  <Text style={type.meta}>
                    {t("Administrators also need a library here to browse and play it.")}
                  </Text>
                )
                : null}
            </View>
          )
          : tab() === "streaming"
          ? administrator()
            ? (
              <Text style={type.body}>
                {t("An administrator has no streaming limits. Limits are for other accounts.")}
              </Text>
            )
            : (
              <View style={{ gap: 16 }}>
                <Limit
                  id="limit-height"
                  label={t("Best video picture")}
                  none={t("Original")}
                  values={[2160, ...pictureLimits]}
                  value={limits().max_video_height}
                  say={(n) => n === 2160 ? "4K" : n + "p"}
                  change={(max_video_height) => limit({ max_video_height })}
                />
                <Limit
                  id="limit-video"
                  label={t("Most data for video")}
                  none={t("No limit")}
                  values={[20000, 8000, 4000, 2000]}
                  value={limits().max_video_kbps}
                  say={mbps}
                  change={(max_video_kbps) => limit({ max_video_kbps })}
                />
                <Limit
                  id="limit-music"
                  label={t("Best music quality")}
                  none={t("Original")}
                  values={musicBitrates}
                  value={limits().max_music_kbps}
                  say={mbps}
                  change={(max_music_kbps) => limit({ max_music_kbps })}
                />
                <Limit
                  id="limit-streams"
                  label={t("Devices that play at once")}
                  none={t("No limit")}
                  values={[1, 2, 3, 5]}
                  value={limits().max_streams}
                  say={count}
                  change={(max_streams) => limit({ max_streams })}
                />
                <Switch
                  id="limit-convert"
                  name={t("May convert video")}
                  description={t(
                    "Off: only video that the device plays as it is. This spares the server's processor.",
                  )}
                  on={limits().may_convert_video ?? true}
                  change={(may_convert_video) => limit({ may_convert_video })}
                />
                <Text style={type.meta}>
                  {t(
                    "A stricter limit ends what this account plays now. It can start again within the new limit.",
                  )}
                </Text>
              </View>
            )
          : tab() === "outside"
          ? administrator()
            ? (
              <Text style={type.body}>
                {t("An administrator has no streaming limits. Limits are for other accounts.")}
              </Text>
            )
            : (
              <View testID="account-outside" style={{ gap: 16 }}>
                <Text style={type.meta}>
                  {t(
                    "“As the server” uses what is set under Network, From outside. The limits under Streaming count there too.",
                  )}
                </Text>
                <OwnLimit
                  id="account-outside-height"
                  label={t("Best video picture")}
                  none={t("Original")}
                  values={[2160, ...pictureLimits]}
                  value={outside().max_video_height}
                  say={(n) => n === 2160 ? "4K" : n + "p"}
                  change={(max_video_height) =>
                    outside.update((now) => ({ ...now, max_video_height }))}
                />
                <OwnLimit
                  id="account-outside-video"
                  label={t("Most data for video")}
                  none={t("No limit")}
                  values={[20000, 8000, 4000, 2000]}
                  value={outside().max_video_kbps}
                  say={mbps}
                  change={(max_video_kbps) => outside.update((now) => ({ ...now, max_video_kbps }))}
                />
                <OwnLimit
                  id="account-outside-music"
                  label={t("Best music quality")}
                  none={t("Original")}
                  values={musicBitrates}
                  value={outside().max_music_kbps}
                  say={mbps}
                  change={(max_music_kbps) => outside.update((now) => ({ ...now, max_music_kbps }))}
                />
                <OwnLimit
                  id="account-outside-streams"
                  label={t("Devices that play at once")}
                  none={t("No limit")}
                  values={[1, 2, 3, 5]}
                  value={outside().max_streams}
                  say={count}
                  change={(max_streams) => outside.update((now) => ({ ...now, max_streams }))}
                />
              </View>
            )
          : (
            <View style={{ gap: 12 }}>
              <Switch
                id="user-admin"
                name={t("Administrator")}
                description={t("Can change libraries, accounts and every server setting.")}
                on={administrator()}
                disabled={!!locked()}
                change={(on) => administrator.set(on)}
              />
              <Switch
                id="user-enabled"
                name={t("Can sign in")}
                description={t(
                  "Off signs this account out on every device. Its progress and lists stay.",
                )}
                on={enabled()}
                disabled={!!locked()}
                change={(on) => enabled.set(on)}
              />
              {locked() ? <Notice id="user-locked" tone="quiet" text={locked()} /> : null}
              {administrator() ? null : (
                <View style={{ gap: 12 }}>
                  <Switch
                    id="right-download"
                    name={t("May keep media on its devices")}
                    description={t("Off: the account plays from the server only.")}
                    on={rights().may_download}
                    change={(may_download) => right({ may_download })}
                  />
                  <Switch
                    id="right-edit"
                    name={t("May correct titles")}
                    description={limited()
                      ? t("Not with an age limit, because an editor sees every title.")
                      : t("Can change names and pictures in its libraries.")}
                    on={allowed().may_edit_metadata}
                    disabled={limited()}
                    change={(may_edit_metadata) => right({ may_edit_metadata })}
                  />
                  <Switch
                    id="right-activity"
                    name={t("May see what others play")}
                    description={t(
                      "Can see activity on the server and find titles that nobody has started.",
                    )}
                    on={rights().may_see_activity}
                    change={(may_see_activity) => right({ may_see_activity })}
                  />
                  <Switch
                    id="right-translate"
                    name={t("May have lyrics translated")}
                    description={t("Uses the translation services that you set up under Metadata.")}
                    on={rights().may_translate}
                    change={(may_translate) => right({ may_translate })}
                  />
                  <Switch
                    id="right-subtitles"
                    name={t("May download subtitles")}
                    description={t(
                      "Uses the OpenSubtitles account that you set up under Metadata.",
                    )}
                    on={rights().may_fetch_subtitles}
                    change={(may_fetch_subtitles) => right({ may_fetch_subtitles })}
                  />
                  <Switch
                    id="right-share"
                    name={t("May show others what it plays")}
                    description={limiting()
                      ? t("Off with a new age limit. Save first, then you can turn it on.")
                      : t("Can share the current title outside this server, as in Discord.")}
                    on={allowed().may_share_playing}
                    disabled={limiting()}
                    change={(may_share_playing) => right({ may_share_playing })}
                  />
                  {/* An older server does not know this right, and would refuse it. */}
                  {rights().may_use_ai === undefined ? null : (
                    <Switch
                      id="right-ai"
                      name={t("May use AI")}
                      description={t(
                        "Each answer costs money, up to the limit that you set under AI.",
                      )}
                      on={rights().may_use_ai}
                      change={(may_use_ai) => right({ may_use_ai })}
                    />
                  )}
                  {rights().may_request === undefined ? null : (
                    <Switch
                      id="right-request"
                      name={t("May request titles")}
                      description={t(
                        "Can ask for movies, series and albums that are not in the library, once HeyArr is connected.",
                      )}
                      on={rights().may_request!}
                      change={(may_request) => right({ may_request })}
                    />
                  )}
                  {rights().may_use_mcp === undefined ? null : (
                    <Switch
                      id="right-mcp"
                      name={t("May connect AI apps")}
                      description={t(
                        "Apps such as Claude Code can then use Heya as this account, once you allow them in Settings, AI.",
                      )}
                      on={rights().may_use_mcp}
                      change={(may_use_mcp) => right({ may_use_mcp })}
                    />
                  )}
                </View>
              )}
              <View style={[row, { gap: 10, flexWrap: "wrap" }]}>
                <Button
                  small
                  id="user-password"
                  label={t("Reset password…")}
                  press={p.resetPassword}
                />
                <Button
                  small
                  id="user-rename"
                  label={t("Change username…")}
                  press={p.rename}
                />
                {user.two_step && !p.self
                  ? (
                    <Button
                      small
                      id="user-two-step"
                      label={t("Turn off two-step sign-in…")}
                      press={endTwoStep}
                    />
                  )
                  : null}
                {locked() ? null : (
                  <Button
                    small
                    quiet
                    id="user-delete"
                    label={t("Delete account…")}
                    press={p.remove}
                  />
                )}
              </View>
            </View>
          )}
        {error() ? <Notice id="user-error" tone="poor" text={error()} /> : null}
      </Scroll>
      {confirm.view()}
    </Modal>
  );
}

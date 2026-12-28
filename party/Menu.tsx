// The one button for playing together and elsewhere, and its menu: with whom, and where.
import {
  computed,
  effect,
  platform,
  Scroll,
  type ScrollRef,
  signal,
  Text,
  untracked,
  View,
  type ViewRef,
  type ViewStyle,
  windowSize,
} from "nsh";
import { Input, Popover } from "nsh/base";
import { plural, t, tx } from "../i18n";
import { canLook } from "../api/nearby";
import { otherPlayers } from "../api/players";
import { ArtView, Button, Circle, iconTip, Tap } from "../components/Controls";
import { onEscape } from "../components/Escape";
import { Icon } from "../components/Icon";
import { PanelHead, panelSurface } from "../components/Panel";
import { copyText } from "../components/Toast";
import { time } from "../library";
import { castShown, DeviceList } from "../player/Remote";
import { focusTarget } from "../shell/focus";
import {
  center,
  curve,
  eases,
  fieldText,
  ink,
  popupGlass,
  radius,
  ring,
  rounding,
  row,
  sunken,
  type,
  width,
} from "../theme";
import { act, Avatar, Faces, Head, personColor, Write } from "./parts";
import { stepAside } from "./Player";
import {
  actionText,
  dropMessage,
  endRoom,
  filmChat,
  hasParties,
  inParty,
  type Invitation,
  invitations,
  lockText,
  manages,
  type Member,
  memberNote,
  memberOf,
  messages,
  partySource,
  type Person,
  present,
  reactionPictures,
  room,
  type RoomMessage,
  roomPlace,
  spoils,
  takeRoom,
  you,
} from "./state";

const source = () => untracked(partySource)!;
const here = () => untracked(room)!;

/** An invitation, with one press to join. */
function Invited(p: { to: Invitation }) {
  const busy = signal(false);
  const answer = async (joins: boolean) => {
    busy.set(true);
    if (joins) {
      const next = await act(() => source().join(p.to.room_id), t("Could not join the party."));
      if (next) takeRoom(next);
    } else {
      const done = await act(
        () => source().decline(p.to.room_id).then(() => true),
        t("Could not decline the invitation."),
      );
      if (done) invitations.update((all) => all.filter((i) => i.room_id !== p.to.room_id));
    }
    busy.set(false);
  };
  const there = () => p.to.people.length;
  return (
    <View
      testID={"party-invitation-" + p.to.room_id}
      style={{ gap: 10, padding: 12, ...rounding.button, backgroundColor: ink.selected }}
    >
      <View style={[row, { gap: 12 }]}>
        <Faces people={p.to.people} />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={[type.label, { numberOfLines: 1 }]}>{p.to.name}</Text>
          <Text style={[type.meta, { fontSize: 12, color: ink.secondary, numberOfLines: 1 }]}>
            {p.to.by
              ? plural(
                there(),
                "{name} invited you  ·  {n} there",
                "{name} invited you  ·  {n} there",
                { name: p.to.by.name },
              )
              : plural(there(), "You are invited  ·  {n} there", "You are invited  ·  {n} there")}
          </Text>
        </View>
      </View>
      <View style={[row, { gap: 8 }]}>
        <Button
          small
          primary
          id="party-join"
          label={t("Join")}
          about={p.to.name}
          disabled={busy()}
          press={() => void answer(true)}
        />
        <Button
          small
          quiet
          id="party-decline"
          label={t("Not now")}
          about={p.to.name}
          disabled={busy()}
          press={() => void answer(false)}
        />
      </View>
    </View>
  );
}

/** Joins with a link that somebody sent. */
function ByLink() {
  const text = signal("");
  const busy = signal(false);
  const ready = computed(() => !!text().trim() && !busy());
  const join = async () => {
    const link = untracked(text);
    if (!link.trim() || untracked(busy)) return;
    busy.set(true);
    const next = await act(() => source().joinLink(link), t("Could not join."));
    busy.set(false);
    if (next) takeRoom(next);
  };
  return (
    <View
      style={[row, {
        gap: 4,
        minHeight: 44,
        paddingLeft: 14,
        paddingRight: 4,
        borderRadius: radius.round,
        borderWidth: 1,
        borderColor: ink.rule,
        backgroundColor: ink.ghost,
        ...sunken(),
      }]}
    >
      <Input
        testID="party-link-field"
        accessibilityLabel={t("Link to a party")}
        placeholder={t("Paste a link to join")}
        value={text()}
        onChange={(e) => text.set(e.value.slice(0, 500))}
        onSubmit={() => void join()}
        style={{
          flex: 1,
          height: 38,
          fontSize: fieldText(14),
          color: ink.text,
          caretColor: ink.accent,
          placeholderColor: ink.muted,
        }}
      />
      {ready()
        ? <Button small quiet id="party-link-join" label={t("Join")} press={() => void join()} />
        : null}
    </View>
  );
}

function Start() {
  const busy = signal(false);
  const asked = computed(() => invitations().length > 0);
  const start = async () => {
    busy.set(true);
    const next = await act(() => source().start(), t("Could not start a party."));
    if (next) takeRoom(next);
    busy.set(false);
  };
  return (
    <View style={{ paddingHorizontal: 18, paddingVertical: 16, gap: 14 }}>
      <Each of={invitations()} key={(to) => to.room_id}>{(to) => <Invited to={to()} />}</Each>
      {asked() ? null : (
        <Text style={type.body}>
          {t(
            "Listen and watch in time with friends. Everyone can play, pause and choose what comes next.",
          )}
        </Text>
      )}
      <View style={{ flexDirection: "row" }}>
        <Button
          small
          primary={!asked()}
          id="party-start"
          icon="users"
          label={asked() ? t("Start your own") : t("Start a party")}
          disabled={busy()}
          press={() => void start()}
        />
      </View>
      <ByLink />
    </View>
  );
}

/** Somebody in the party. A press only leads somewhere for the one who runs it. */
function Face(p: { who: Member; chosen: boolean; press?: () => void }) {
  const id = () => "party-member-" + p.who.id;
  const label = () => (p.who.you ? t("You") : p.who.name) + ", " + memberNote(p.who);
  const look = (): ViewStyle => ({
    alignItems: "center",
    gap: 5,
    width: 66,
    paddingVertical: 6,
    ...rounding.button,
    backgroundColor: p.chosen ? ink.selected : ink.clear,
  });
  const inside = () => (
    <>
      <View style={{ opacity: p.who.state === "here" ? 1 : 0.5 }}>
        <Avatar who={p.who} you={p.who.you} size={38} />
      </View>
      <Text style={[type.meta, { fontSize: 12, color: ink.text, numberOfLines: 1 }]}>
        {p.who.you ? t("You") : p.who.name}
      </Text>
      <Text style={[type.meta, { fontSize: 11, numberOfLines: 1 }]}>{memberNote(p.who)}</Text>
    </>
  );
  const pressable = computed(() => !!p.press);
  return (
    <View>
      {pressable()
        ? (
          <Tap
            id={id()}
            label={label()}
            selected={p.chosen}
            press={() => p.press?.()}
            style={look()}
          >
            {inside()}
          </Tap>
        )
        : (
          <View testID={id()} accessible accessibilityLabel={label()} style={look()}>
            {inside()}
          </View>
        )}
    </View>
  );
}

/** Whom one can still ask, and the link. */
function Invite(p: { close: () => void }) {
  const people = signal<Person[] | undefined>();
  const problem = signal("");
  const asked = signal<readonly string[]>([]);
  const load = () => {
    problem.set("");
    source().people(here().id).then(
      people.set,
      () => problem.set(t("Could not load the people on this server.")),
    );
  };
  load();
  const ask = async (who: Person) => {
    asked.update((all) => [...all, who.id]);
    const next = await act(
      () => source().invite(here().id, [who.id]),
      t("Could not invite {name}.", { name: who.name }),
    );
    if (next) takeRoom(next);
    else asked.update((all) => all.filter((id) => id !== who.id));
  };
  const copy = async () => {
    const link = await act(() => source().link(here().id), t("Could not make a link."));
    if (!link) return;
    await copyText(
      link,
      t("Link copied. It works for people with an account on this server."),
      t("Could not copy the link."),
    );
  };
  return (
    <View testID="party-invite-list" style={{ gap: 8 }}>
      <View style={[row, { justifyContent: "space-between" }]}>
        <Head text={t("Invite")} />
        <Circle id="party-invite-close" icon="close" size={15} label={t("Close")} press={p.close} />
      </View>
      {problem()
        ? (
          <View style={{ gap: 8, alignItems: "flex-start" }}>
            <Text style={type.body}>{problem()}</Text>
            <Button small id="party-people-retry" label={t("Try again")} press={load} />
          </View>
        )
        : !people()
        ? <Text style={type.meta}>{t("Loading…")}</Text>
        : people()!.length === 0
        ? <Text style={type.meta}>{t("Everybody with an account here is invited already.")}</Text>
        : (
          <Scroll style={{ maxHeight: 190 }}>
            <Each of={people()!} key={(who) => who.id}>
              {(who) => (
                <View style={[row, { gap: 10, minHeight: 46 }]}>
                  <Avatar who={who()} size={28} />
                  <Text style={[type.label, { flex: 1, numberOfLines: 1 }]}>{who().name}</Text>
                  <Button
                    small
                    id={"party-ask-" + who().id}
                    label={asked().includes(who().id) ? t("Invited") : t("Invite")}
                    about={who().name}
                    disabled={asked().includes(who().id)}
                    press={() => void ask(who())}
                  />
                </View>
              )}
            </Each>
          </Scroll>
        )}
      <View style={{ flexDirection: "row" }}>
        <Button
          small
          quiet
          id="party-link"
          label={t("Copy a new link")}
          press={() => void copy()}
        />
      </View>
    </View>
  );
}

/** What plays for everyone. Anybody may stop it and let it go on. */
function Now() {
  const state = () => room()!.state;
  const locked = computed(() => lockText(state()));
  const tick = signal(source().now());
  effect(() => {
    if (!state().playing) return;
    const timer = setInterval(() => tick.set(source().now()), 1000);
    return () => clearInterval(timer);
  });
  const place = () => {
    tick();
    return roomPlace(state(), source().now());
  };
  const length = () => state().item?.duration_ms ?? 0;
  const busy = signal(false);
  const toggle = async () => {
    const old = here();
    busy.set(true);
    const next = await act(
      () => (old.state.playing ? source().pause(old) : source().play(old)),
      old.state.playing ? t("Could not pause.") : t("Could not play."),
    );
    if (next) takeRoom(next);
    busy.set(false);
  };
  return (
    <View
      testID="party-now"
      style={[row, {
        gap: 12,
        padding: 10,
        ...rounding.button,
        backgroundColor: ink.ghost,
      }]}
    >
      <View style={{ width: 44, height: 44 }}>
        <ArtView src={state().item?.art} radius={6} fallbackIcon="play" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[type.label, { numberOfLines: 1 }]}>
          {state().item?.title ??
            (state().locked === "unavailable"
              ? t("A title that is not available now")
              : t("Something your account cannot play"))}
        </Text>
        <Text style={[type.meta, { fontSize: 12, numberOfLines: locked() ? 3 : 1 }]}>
          {locked() ||
            [
              state().item?.about,
              state().playing ? t("Playing for everyone") : t("Paused for everyone"),
            ]
              .filter(Boolean).join("  ·  ")}
        </Text>
        {length()
          ? (
            <View style={[row, { gap: 8, marginTop: 2 }]}>
              <View style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: ink.track }}>
                <View
                  style={{
                    height: 3,
                    borderRadius: 2,
                    width: `${Math.min(100, 100 * place() / length())}%`,
                    backgroundColor: ink.accent,
                  }}
                />
              </View>
              <Text style={type.time}>{time(Math.max(0, length() - place()) / 1000)}</Text>
            </View>
          )
          : null}
      </View>
      <Circle
        id="party-toggle"
        icon={state().playing ? "pause" : "play"}
        size={18}
        label={state().playing ? t("Pause for everyone") : t("Play for everyone")}
        disabled={busy()}
        press={() => void toggle()}
      />
    </View>
  );
}

/** One line of the chat. What lies ahead in the film stays closed until pressed. */
function ChatLine(p: { line: RoomMessage; place?: () => number }) {
  const opened = signal(false);
  const who = computed(() => memberOf(p.line.account_id));
  const hidden = computed(() =>
    !opened() && !who()?.you && !!p.place &&
    spoils(p.line, room()?.state.entry ?? null, p.place())
  );
  const mine = () => !!who()?.you || manages();
  const remove = async () => {
    const gone = await act(
      () => source().unsay(here().id, p.line.id).then(() => true),
      t("Could not delete the message."),
    );
    if (gone) dropMessage(p.line.id);
  };
  if (p.line.kind === "action") {
    return (
      <Text style={[type.meta, { fontSize: 12, textAlign: "center", paddingVertical: 2 }]}>
        {actionText(p.line)}
      </Text>
    );
  }
  return (
    <View style={{ flexDirection: "row", gap: 9 }}>
      <Avatar
        who={who() ?? { id: p.line.account_id, name: "?", image_url: null }}
        you={!!who()?.you}
        size={24}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={[type.meta, {
            fontSize: 12,
            color: who()?.you ? ink.accent : personColor(p.line.account_id),
          }]}
        >
          {who()?.you ? t("You") : who()?.name ?? t("Someone who left")}
        </Text>
        {hidden()
          ? (
            <Tap
              id={"party-ahead-" + p.line.id}
              label={t("Show a message from further ahead")}
              press={() => opened.set(true)}
              style={{ paddingVertical: 3, ...rounding.button }}
            >
              <Text style={[type.meta, { fontSize: 13 }]}>
                {t("From further ahead. Press to show.")}
              </Text>
            </Tap>
          )
          : (
            <Text
              style={[type.body, {
                fontSize: 14,
                lineHeight: 19,
                color: ink.text,
                userSelect: "text",
              }]}
            >
              {p.line.kind === "reaction"
                ? reactionPictures[p.line.text as keyof typeof reactionPictures] ?? ""
                : p.line.text}
            </Text>
          )}
      </View>
      {mine() && p.line.kind === "text"
        ? (
          <Tap
            id={"party-unsay-" + p.line.id}
            label={t("Delete the message")}
            press={() => void remove()}
            tip
            style={[center, { width: 28, height: 28, borderRadius: radius.round, opacity: 0.55 }]}
          >
            <Icon name="close" size={11} color={ink.secondary} />
          </Tap>
        )
        : null}
    </View>
  );
}

/** For somebody who paused or closed the film for themselves. */
function Apart() {
  const busy = signal(false);
  return (
    <View
      testID="party-apart"
      style={[row, {
        gap: 10,
        paddingLeft: 12,
        paddingRight: 6,
        minHeight: 50,
        ...rounding.button,
        backgroundColor: ink.selected,
      }]}
    >
      <Text style={[type.label, { flex: 1 }]}>{t("The party goes on without you")}</Text>
      <Button
        small
        id="party-back"
        label={t("Go back")}
        disabled={busy()}
        press={() => {
          busy.set(true);
          void stepAside(false).finally(() => busy.set(false));
        }}
      />
    </View>
  );
}

function Waiting() {
  const names = computed(() =>
    (room()?.state.waiting?.for ?? []).map((id) => {
      const who = memberOf(id);
      return who?.you ? t("you") : who?.name;
    }).filter(Boolean)
  );
  const goOn = async () => {
    const next = await act(() => source().goOn(here()), t("Could not go on."));
    if (next) takeRoom(next);
  };
  return (
    <View
      testID="party-waiting"
      accessibilityLiveRegion="polite"
      style={[row, {
        gap: 10,
        paddingLeft: 12,
        paddingRight: 6,
        minHeight: 50,
        ...rounding.button,
        backgroundColor: ink.selected,
      }]}
    >
      <Text style={[type.label, { flex: 1 }]}>
        {t("Waiting for {names}", { names: names().join(" " + t("and") + " ") || t("somebody") })}
      </Text>
      <Button
        small
        id="party-go-on"
        label={tx("go on with the party", "Continue")}
        press={() => void goOn()}
      />
    </View>
  );
}

function Together(p: { place?: () => number }) {
  const part = signal<"invite" | "leave" | undefined>();
  const chosen = signal<string | undefined>();
  const picked = computed(() => {
    const id = chosen();
    return id && !memberOf(id)?.you ? memberOf(id) : undefined;
  });
  const apart = computed(() => you()?.state === "apart");
  const waits = computed(() => !!room()?.state.waiting);
  const plays = computed(() => !!room()?.state.entry);
  const removable = computed(() => manages() && !!picked());
  const lines = computed(() =>
    messages().filter((line) => line.kind !== "action" || !!actionText(line))
  );
  // The newest message stays in sight while the reader is at the end.
  let chat: ScrollRef | undefined;
  let atEnd = true;
  const toEnd = () =>
    setTimeout(() => {
      if (atEnd) chat?.scrollTo({ y: 1e6, animated: false });
    }, 30);
  effect(() => {
    lines();
    toEnd();
  });
  const leave = async (all: boolean) => {
    const id = here().id;
    const done = await act(
      () => (all ? source().end(id) : source().leave(id)).then(() => true),
      all ? t("Could not end the party.") : t("Could not leave the party."),
    );
    if (done) endRoom(id);
  };
  const remove = async () => {
    const who = untracked(picked)!;
    const next = await act(
      () => source().remove(here().id, who.id),
      t("Could not remove {name}.", { name: who.name }),
    );
    if (next) takeRoom(next);
    chosen.set(undefined);
  };
  return (
    <View>
      <PanelHead
        title={room()?.name ?? ""}
        line={tx("people who watch or listen together", "Party")}
      >
        <Button
          small
          quiet
          id="party-invite"
          icon="plus"
          label={t("Invite")}
          selected={part() === "invite"}
          press={() => part.update((v) => (v === "invite" ? undefined : "invite"))}
        />
        <Button
          small
          quiet
          id="party-leave"
          label={t("Leave")}
          selected={part() === "leave"}
          press={() => {
            // Whoever runs it chooses for the others too.
            if (untracked(manages) && untracked(present).length > 1) {
              part.update((v) => (v === "leave" ? undefined : "leave"));
            } else void leave(false);
          }}
        />
      </PanelHead>
      <View style={{ paddingHorizontal: 18, paddingVertical: 16, gap: 14 }}>
        {part() === "leave"
          ? (
            <View testID="party-leaving" style={[row, { gap: 8 }]}>
              <Button
                small
                id="party-leave-alone"
                label={t("Leave")}
                press={() => void leave(false)}
              />
              <Button
                small
                id="party-end"
                label={t("End for everyone")}
                press={() => void leave(true)}
              />
            </View>
          )
          : null}
        {part() === "invite" ? <Invite close={() => part.set(undefined)} /> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -6 }}>
          <Each of={room()?.members ?? []} key={(who) => who.id}>
            {(who) => (
              <Face
                who={who()}
                chosen={removable() && chosen() === who().id}
                press={manages() && !who().you
                  ? () => chosen.update((id) => (id === who().id ? undefined : who().id))
                  : undefined}
              />
            )}
          </Each>
        </View>
        {removable()
          ? (
            <View style={{ flexDirection: "row" }}>
              <Button
                small
                id="party-remove"
                label={t("Remove {name} from the party", { name: picked()?.name ?? "" })}
                press={() => void remove()}
              />
            </View>
          )
          : null}
        {apart() ? <Apart /> : null}
        {waits() ? <Waiting /> : null}
        {plays() ? <Now /> : null}
      </View>
      <View style={{ paddingHorizontal: 18, paddingBottom: 16, gap: 10 }}>
        <View style={[row, { justifyContent: "space-between" }]}>
          <Head text={t("Chat")} />
          {p.place
            ? (
              <Tap
                id="party-over-film"
                label={t("Messages over the picture")}
                selected={filmChat()}
                press={() => filmChat.update((v) => !v)}
                style={[row, {
                  gap: 6,
                  minHeight: 28,
                  paddingHorizontal: 6,
                  borderRadius: 8,
                  borderCurve: curve(),
                }]}
              >
                <Text style={[type.meta, { fontSize: 12 }]}>{t("Over the picture")}</Text>
                <Icon
                  name={filmChat() ? "check" : "hide"}
                  size={13}
                  color={filmChat() ? ink.accent : ink.muted}
                />
              </Tap>
            )
            : null}
        </View>
        <Scroll
          testID="party-chat"
          accessibilityLiveRegion="polite"
          ref={(node) => {
            chat = node;
            toEnd();
          }}
          onScroll={(e) => {
            atEnd = e.offset.y + e.size.height >= e.contentSize.height - 40;
          }}
          style={{ maxHeight: Math.max(110, Math.min(230, windowSize().height - 560)) }}
          contentStyle={{ gap: 9 }}
        >
          <Each of={lines()} key={(line) => String(line.id)}>
            {(line) => <ChatLine line={line()} place={p.place} />}
          </Each>
          {lines().length === 0 ? <Text style={type.meta}>{t("Nothing said yet.")}</Text> : null}
        </Scroll>
        <Write id="party-write" place={p.place} />
      </View>
    </View>
  );
}

function Panel(p: { close: () => void; place?: () => number }) {
  onEscape(p.close);
  // Handing music to another device is for one person's own queue.
  const elsewhere = computed(() =>
    (!inParty() && (canLook() || otherPlayers().length > 0)) || !!castShown()
  );
  return (
    <Scroll testID="party-menu" style={{ maxHeight: windowSize().height - 90 }}>
      {inParty() ? <Together place={p.place} /> : (
        <>
          {hasParties()
            ? (
              <>
                <PanelHead title={tx("people who watch or listen together", "Party")} />
                <Start />
              </>
            )
            : null}
        </>
      )}
      {elsewhere()
        ? (
          <View style={{ borderTopWidth: 1, borderColor: ink.rule }}>
            <DeviceList close={p.close} film={!!p.place} />
          </View>
        )
        : null}
    </Scroll>
  );
}

/** The button in the top bar, and in the film's controls with `place`. */
export function PartyButton(p: { place?: () => number; opened?: (open: boolean) => void }) {
  // Without parties, a film can still go to a television. Music has its own button for that.
  const shown = computed(() =>
    hasParties() || !!castShown() ||
    (!!p.place && (canLook() || otherPlayers().some((player) => player.video)))
  );
  return <>{shown() ? <Trigger place={p.place} opened={p.opened} /> : null}</>;
}
function Trigger(p: { place?: () => number; opened?: (open: boolean) => void }) {
  const open = signal(false);
  const set = (next: boolean) => {
    open.set(next);
    p.opened?.(next);
  };
  const count = computed(() => present().length);
  const asked = computed(() => !inParty() && invitations().length > 0);
  const label = () =>
    [
      t("Party and devices"),
      inParty() ? plural(count(), "{n} person", "{n} people") : "",
      asked() ? t("you are invited") : "",
      castShown()?.label ?? "",
    ].filter(Boolean).join(", ");
  const tip = iconTip(
    () => (castShown()
      ? castShown()!.label
      : inParty()
      ? tx("people who watch or listen together", "Party")
      : asked()
      ? t("You are invited")
      : tx("people who watch or listen together", "Party")),
  );
  const target = focusTarget();
  let trigger: ViewRef | undefined;
  const film = !!p.place;
  return (
    <Popover
      testID={film ? "film-party" : "party"}
      ref={(node) => {
        trigger = node;
        target.ref(node);
      }}
      accessibilityLabel={label()}
      tooltip={open() ? undefined : tip.tooltip()}
      onFocusIn={() => {
        target.onFocus();
        tip.focus();
      }}
      onFocusOut={() => {
        target.onBlur();
        tip.blur();
      }}
      focusVisibleStyle={ring()}
      hoverStyle={{ backgroundColor: ink.hover }}
      style={[eases(), { flexShrink: 0, borderRadius: radius.round }]}
      open={open()}
      onOpenChange={(event) => set(event.open)}
      placement={film ? "top" : "bottom"}
      align="end"
      offset={8}
      margin={12}
      popupMacos={popupGlass()}
      popupStyle={panelSurface(384)}
      trigger={
        <View
          testID={film ? "film-party-button" : "party-button"}
          style={[row, center, {
            minWidth: 44,
            height: 44,
            gap: 7,
            paddingHorizontal: inParty() || castShown() ? 12 : 0,
            borderRadius: radius.round,
            backgroundColor: open() || inParty() || castShown() ? ink.selected : ink.clear,
          }]}
        >
          <Icon
            name="cast"
            size={21}
            color={open() || inParty() || castShown() ? ink.accent : ink.text}
          />
          {castShown()
            ? (
              <Text
                testID="cast-name"
                style={[type.label, {
                  color: ink.accent,
                  numberOfLines: 1,
                  maxWidth: width() > 1100 ? 160 : 84,
                }]}
              >
                {castShown()!.name}
              </Text>
            )
            : null}
          {inParty()
            ? <Text style={[type.label, { color: ink.accent }]}>{String(count())}</Text>
            : null}
          {asked()
            ? (
              <View
                testID="party-dot"
                style={{
                  position: "absolute",
                  right: 7,
                  top: 7,
                  width: 9,
                  height: 9,
                  borderRadius: 5,
                  backgroundColor: ink.accent,
                }}
              />
            )
            : null}
        </View>
      }
    >
      <Panel
        place={p.place}
        close={() => {
          set(false);
          // A phone has no key to go back to the button with.
          if (platform.os !== "ios" && platform.os !== "android") trigger?.focus();
        }}
      />
    </Popover>
  );
}

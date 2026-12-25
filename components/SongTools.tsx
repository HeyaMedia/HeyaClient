// What one does with a song or a playlist, on any page: love it, rate it, put it into a
// playlist, and name or order a playlist.
import { signal, untracked, View } from "nsh";
import type { Playable } from "../library";
import { isLoved, react, reactions, trackId } from "../store";
import { playlistNameProblem, songPlaylists } from "../api/playlists";
import type { EditFailure } from "../api/edits";
import { center, ink, radius, row } from "../theme";
import { Button, Circle, Tap } from "./Controls";
import { Modal } from "./Modal";
import { MenuButton } from "./Menu";
import { Icon } from "./Icon";
import { addSongs, love, NameField } from "./Cards";
import { fixtures } from "../api/client";

export function Love(p: { item: Playable; id?: string; narrow?: boolean }) {
  const on = () => isLoved(trackId(p.item));
  return (
    <Tap
      id={p.id ?? "love"}
      label={on()
        ? p.id ? "Remove " + p.item.title + " from loved songs" : "Remove from loved songs"
        : "Love " + (p.id ? p.item.title : "this song")}
      selected={on()}
      press={() => love(p.item)}
      tip
      style={[center, {
        width: p.narrow ? 28 : 44,
        height: p.narrow ? 36 : 44,
        borderRadius: radius.round,
        backgroundColor: on() && !p.narrow ? ink.selected : ink.clear,
      }]}
    >
      <Icon
        name={on() ? "heartFilled" : "heart"}
        size={p.narrow ? 14 : 18}
        color={on() ? ink.accent : p.narrow ? ink.muted : ink.secondary}
      />
    </Tap>
  );
}

export function Reaction(p: { id: string; value: 1 | -1 }) {
  const on = () => reactions()[p.id] === p.value;
  return (
    <Circle
      id={p.value > 0 ? "thumb-up" : "thumb-down"}
      label={p.value > 0 ? "More like this" : "Less like this"}
      icon={p.value > 0 ? "thumbUp" : "thumbDown"}
      size={17}
      selected={on()}
      color={on() ? ink.accent : ink.secondary}
      press={() => react(p.id, p.value)}
    />
  );
}

export const playlistChoices = (ids: string[]) => [
  ...songPlaylists().map((list) => ({
    id: list.id,
    label: list.name,
    checked: ids.every((id) => list.tracks.includes(id)),
  })),
  { id: "new", label: "New playlist", icon: "plus" as const, divided: true },
];

// Adds songs to a playlist, or to a new one.
export function AddToPlaylist(p: { ids: string[] }) {
  return (
    <MenuButton
      accessibilityLabel="Add to playlist"
      testID="add-to-playlist"
      items={playlistChoices(p.ids)}
      several
      boxStyle={{ borderRadius: radius.round }}
      onSelect={(e) => void addSongs(e.id === "new" ? undefined : e.id, p.ids)}
      style={[center, { width: 40, height: 40, borderRadius: radius.round }]}
    >
      <Icon name="plus" size={18} color={ink.secondary} />
    </MenuButton>
  );
}

/** Asks for a playlist's name: a new one, or a rename. A server's refusal,
 * such as a taken name, shows in the dialog, which stays open. */
export function PlaylistName(p: {
  title: string;
  action: string;
  initial: string;
  /** The playlist being renamed. */
  except?: string;
  close: () => void;
  /** Resolves to null, or to why the name was refused. */
  save: (name: string) => Promise<EditFailure | null>;
}) {
  const name = signal(p.initial);
  const checked = signal(false);
  const refused = signal("");
  const busy = signal(false);
  const problem = () => playlistNameProblem(name(), p.except);
  // An unconfirmed save is sent again unchanged while the name stays the same.
  let unsure: { name: string; again: () => Promise<EditFailure | null> } | undefined;
  const submit = async () => {
    checked.set(true);
    if (untracked(busy) || untracked(problem)) return;
    busy.set(true);
    const typed = untracked(name);
    const failed = unsure?.name === typed ? await unsure.again() : await p.save(typed);
    busy.set(false);
    unsure = failed?.again ? { name: typed, again: failed.again } : undefined;
    if (failed) refused.set(failed.text);
    else p.close();
  };
  return (
    <Modal
      form
      label={p.title}
      title={p.title}
      eyebrow="Playlist"
      closeId="close-playlist-name"
      close={p.close}
      width={460}
    >
      <View style={{ gap: 14 }}>
        <NameField
          id="playlist-name"
          label="Name"
          value={name}
          change={(v) => {
            name.set(v);
            refused.set("");
          }}
          error={() => refused() || (checked() || name().trim() ? problem() : "")}
          hint={fixtures()
            ? "Up to 120 characters."
            : "Leave it empty for the next New playlist number."}
          placeholder="New playlist"
          errorId="playlist-name-error"
          submit={() => void submit()}
        />
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="playlist-name-save"
            primary
            label={p.action}
            disabled={busy()}
            press={() => void submit()}
          />
        </View>
      </View>
    </Modal>
  );
}

/** Where a dragged song lands: a line above or below the row under the pointer. */
export function DropLine(p: { below: boolean }) {
  return (
    <View
      style={[
        {
          position: "absolute",
          left: 8,
          right: 8,
          height: 2,
          borderRadius: 1,
          backgroundColor: ink.accent,
          pointerEvents: "none",
        },
        p.below ? { bottom: 0 } : { top: 0 },
      ]}
    />
  );
}

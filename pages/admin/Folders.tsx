// Chooses a folder of the server, or of an SMB share, instead of typing it.
import { Scroll, signal, Text, untracked, View } from "nsh";
import { capitals, later, plural, said, t } from "../../i18n";
import * as admin from "../../api/admin";
import { describe, failure } from "../../api/client";
import { Button, Tap } from "../../components/Controls";
import { Icon } from "../../components/Icon";
import { Modal } from "../../components/Modal";
import { ink, rounding, row, type } from "../../theme";
import { Notice } from "./parts";

export type FolderPlace = { path?: string; share?: string };

const problems: Record<string, string> = {
  folder_denied: later("The server may not read this folder."),
  folder_not_found: later("This folder does not exist."),
  root_not_allowed: later("This folder is outside the server's approved folders."),
  folder_timeout: later("The folder did not answer in time. Its disk may be asleep."),
  busy: later("The server is still waiting for other folders. Try again soon."),
  smb_unreachable: later("Heya could not reach the SMB server."),
  smb_denied: later("The SMB server refused access."),
  smb_not_found: later("The SMB server could not find the folder."),
};
const starts: Record<string, string> = {
  home: later("Home folder"),
  filesystem: later("Whole disk"),
  volume: later("Volume", "a disk or a share"),
  library: later("Holds a library"),
  allowed: later("Approved folder"),
};

export function FolderBrowser(p: {
  /** The ID of an SMB path, to browse its server. Without it, the folders of the Heya server. */
  connection?: string;
  start: FolderPlace;
  close: () => void;
  choose: (place: FolderPlace) => void;
}) {
  const connection = untracked(() => p.connection);
  const place = signal<FolderPlace>(untracked(() => p.start));
  const listing = signal<admin.FolderListing | null>(null);
  const busy = signal(true);
  const error = signal("");
  let turn = 0;
  async function open(to: FolderPlace, first = false) {
    const mine = ++turn;
    busy.set(true);
    error.set("");
    try {
      const found = await admin.folders({ ...to, connection });
      if (mine !== turn) return;
      place.set({ path: found.path ?? undefined, share: found.share ?? undefined });
      listing.set(found);
    } catch (e) {
      if (mine !== turn) return;
      // A typed folder may be wrong, so begin at the starting points.
      if (first && (to.path || to.share)) return void open({});
      error.set(said(problems[failure(e).code]) ?? describe(e));
    } finally {
      if (mine === turn) busy.set(false);
    }
  }
  void open(place(), true);

  const atStart = () => connection ? !place().share : !place().path;
  const up = () => {
    const now = untracked(listing);
    const parent = now?.parent;
    if (connection) {
      void open(parent == null ? {} : { share: untracked(place).share, path: parent || undefined });
    } else void open(parent == null ? {} : { path: parent });
  };
  const enter = (folder: admin.FolderListing["folders"][number]) =>
    void open(
      connection
        ? untracked(atStart)
          ? { share: folder.name }
          : { share: untracked(place).share, path: folder.path }
        : { path: folder.path },
    );
  const title = () =>
    connection
      ? place().share ? place().share + (place().path ? "/" + place().path : "") : t("Shares")
      : place().path ?? t("This server");
  return (
    <Modal
      tall
      label={t("Choose a folder")}
      eyebrow={capitals(t("Choose a folder"))}
      title={title()}
      closeId="close-folders"
      close={p.close}
      width={560}
    >
      <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: 12, gap: 2 }}>
        {error() ? <Notice id="folders-error" tone="poor" text={error()} /> : null}
        {!atStart()
          ? (
            <FolderRow
              id="folder-up"
              icon="left"
              name={t("Up one level")}
              press={up}
            />
          )
          : null}
        <Each of={listing()?.folders ?? []} key={(f) => f.path + "/" + f.name}>
          {(f, i) => (
            <FolderRow
              id={"folder-" + i()}
              icon="folder"
              name={f().name}
              note={f().readable === false ? t("No access") : f().source
                ? said(starts[f().source!]) +
                  (f().source === "filesystem" ? "" : "  ·  " + f().path)
                : undefined}
              disabled={f().readable === false}
              press={() => enter(untracked(f))}
            />
          )}
        </Each>
        {busy() && !listing()
          ? <Text style={[type.meta, { padding: 12 }]}>{t("Reading the folders…")}</Text>
          : listing() && !listing()!.folders.length
          ? <Text style={[type.meta, { padding: 12 }]}>{t("No folders in here.")}</Text>
          : null}
        {listing()?.truncated
          ? (
            <Text style={[type.meta, { padding: 12 }]}>
              {plural(
                listing()!.folders.length,
                "Only the first {n} folders are listed. Type the path to use another.",
                "Only the first {n} folders are listed. Type the path to use another.",
              )}
            </Text>
          )
          : null}
      </Scroll>
      <View
        style={[row, {
          gap: 10,
          padding: 16,
          justifyContent: "flex-end",
          borderTopWidth: 1,
          borderColor: ink.rule,
        }]}
      >
        <Button quiet id="folders-cancel" label={t("Cancel")} press={p.close} />
        <Button
          primary
          id="folders-use"
          label={t("Use this folder")}
          disabled={atStart() || busy() || !!error()}
          press={() => p.choose(untracked(place))}
        />
      </View>
    </Modal>
  );
}

function FolderRow(p: {
  id: string;
  icon: "left" | "folder";
  name: string;
  note?: string;
  disabled?: boolean;
  press: () => void;
}) {
  return (
    <Tap
      id={p.id}
      label={p.note ? p.name + ". " + p.note : p.name}
      disabled={p.disabled}
      press={p.press}
      hover={{ backgroundColor: ink.raised }}
      style={[row, {
        gap: 12,
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 6,
        ...rounding.button,
        opacity: p.disabled ? 0.5 : 1,
      }]}
    >
      <Icon name={p.icon} size={17} color={ink.muted} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={[type.body, { color: ink.text, numberOfLines: 1 }]}>{p.name}</Text>
        {p.note
          ? <Text style={[type.meta, { fontSize: 12, numberOfLines: 1 }]}>{p.note}</Text>
          : null}
      </View>
    </Tap>
  );
}

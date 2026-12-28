// Sharing a title: a link to its page at heya.media. The page is made from the record there, so it
// says nothing about this server or about who shared it.
import { untracked } from "nsh";
import { Submenu } from "nsh/base";
import { loadShareLink, shareLink } from "../api/share";
import { t, tx } from "../i18n";
import { Action } from "./Cards";
import { type MenuChoice, MenuRow } from "./Menu";
import { copyText, notify } from "./Toast";

const title = () => tx("give a song to somebody", "Share");
const refused = () => t("Can't share this song: not enough information");

export async function copyShareLink(id: string) {
  const url = await loadShareLink(id);
  if (url) {
    await copyText(url, tx("a link", "Copied"), t("The clipboard refused the link."));
  } else notify(url === null ? refused() : t("The link could not be read."), { tone: "poor" });
}

/**
 * The entry in the menu of a title, once the server has answered. A song without a page says why,
 * anything else (`quiet`) has no entry then.
 */
export function ShareActions(p: { id: string; quiet?: boolean }) {
  // Only an open menu draws its rows, so this asks once for a menu and not for each song.
  void loadShareLink(untracked(() => p.id));
  return (
    <>
      {shareLink(p.id) === undefined
        ? null
        : shareLink(p.id) === null
        ? p.quiet ? null : <MenuRow id="action-share" icon="share" label={refused()} disabled />
        : (
          <Submenu
            trigger={<MenuRow id="action-share" icon="share" label={title()} items={[]} />}
          >
            <Action icon="link" label={t("Copy link")} run={() => void copyShareLink(p.id)} />
          </Submenu>
        )}
    </>
  );
}

/** The same entry for a menu made of a list. */
export function shareChoices(id: string): MenuChoice[] {
  const link = shareLink(id);
  if (link === undefined) return [];
  return [
    link === null
      ? { id: "share", label: refused(), disabled: true }
      : { id: "share", label: title(), items: [{ id: "share-link", label: t("Copy link") }] },
  ];
}

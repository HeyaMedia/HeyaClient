// Sharing a title: a link to its page at heya.media. The page is made from the record there, so it
// says nothing about this server or about who shared it.
import { untracked } from "nsh";
import { Submenu } from "nsh/base";
import { loadShareLinks, type Shared, shareLinks } from "../api/share";
import { t, tx } from "../i18n";
import { type MenuChoice, MenuRow } from "./Menu";
import { copyText } from "./Toast";

const title = () => tx("give a song to somebody", "Share");
const refused = () => t("Can't share this song: not enough information");

const names: Record<string, () => string> = {
  track: () => t("Copy link to song"),
  album: () => t("Copy link to album"),
  artist: () => t("Copy link to artist"),
  movie: () => t("Copy link to movie"),
  series: () => t("Copy link to series"),
  season: () => t("Copy link to season"),
  episode: () => t("Copy link to episode"),
};

const copy = (link?: Shared) =>
  link?.url
    ? copyText(link.url, tx("a link", "Copied"), t("The clipboard refused the link."))
    : undefined;

/** A line for each thing that the title belongs to, with its name. */
const lines = (links: Shared[]): MenuChoice[] =>
  links.map((link, at) => ({
    id: "share-" + at,
    label: names[link.kind]?.() ?? t("Copy link"),
    note: link.url ? link.title : t("not enough information"),
    disabled: !link.url,
  }));

/**
 * The entry in the menu of a title, once the server has answered. A song without a page says why,
 * anything else (`quiet`) has no entry then. A title that stands alone is copied at once.
 */
export function ShareActions(p: { id: string; quiet?: boolean }) {
  // Only an open menu draws its rows, so this asks once for a menu and not for each song.
  void loadShareLinks(untracked(() => p.id));
  const links = () => shareLinks(p.id) ?? [];
  return (
    <>
      {!links().length
        ? null
        : !links().some((link) => link.url)
        ? p.quiet ? null : <MenuRow id="action-share" icon="share" label={refused()} disabled />
        : links().length === 1
        ? (
          <MenuRow
            id="action-share"
            icon="share"
            label={title()}
            run={() => void copy(links()[0])}
          />
        )
        : (
          <Submenu
            trigger={<MenuRow id="action-share" icon="share" label={title()} items={[]} />}
          >
            <Each of={lines(links())} key={(line) => line.id}>
              {(line, at) => (
                <MenuRow
                  {...line()}
                  icon="link"
                  run={() => void copy(links()[at()])}
                />
              )}
            </Each>
          </Submenu>
        )}
    </>
  );
}

/** The same entry for a menu made of a list. `share` hears the chosen row. */
export function shareChoices(id: string): MenuChoice[] {
  const links = shareLinks(id);
  if (!links?.length) return [];
  return [
    links.some((link) => link.url)
      ? { id: "share", label: title(), items: lines(links) }
      : { id: "share", label: refused(), disabled: true },
  ];
}
export const share = (id: string, choice: string) =>
  void copy(shareLinks(id)?.[Number(choice.slice("share-".length))]);

// The frame of the podcast pages: the sidebar, and adding a podcast.
import { type JSX, signal, untracked, View } from "nsh";
import { audiobooks, podcasts } from "../../api/catalog";
import { fixtures } from "../../api/client";
import { podcastCategories } from "../../api/directory";
import { newCount } from "../../api/newEpisodes";
import {
  addShow,
  podcastBrowse,
  serverShows,
  showModel,
  subscribedShows,
} from "../../api/podcasts";
import { addressProblem, listenProblem } from "../../api/radio";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { Sidebar, type SideGroup } from "../../components/Sidebar";
import { notify } from "../../components/Toast";
import { type Art } from "../../model";
import { current, openLibrary, openSection, openTitle, subscriptions } from "../../store";
import { compact, row } from "../../theme";
import { Field, Notice } from "../admin/parts";
import { unplayed } from "./play";

export const categoryArea = "category:";

/** The server's Podcasts tab: its pages, the followed shows, and the categories. */
function serverGroups(): SideGroup[] {
  return [
    { links: [{ name: "Overview", icon: "home" }] },
    {
      heading: "My podcasts",
      icon: "podcast",
      page: true,
      links: subscribedShows().map((p) => ({
        name: p.title,
        id: "side-" + p.id,
        cover: p.cover || undefined,
        note: p.publisher,
      })),
    },
    {
      links: [
        { name: "New episodes", icon: "calendar", count: newCount() ?? podcastBrowse()?.unplayed },
        { name: "In progress", icon: "restart", count: podcastBrowse()?.in_progress },
        { name: "Discover", icon: "globe" },
      ],
    },
    {
      heading: "Categories",
      links: podcastCategories.map((c) => ({ name: c.label, key: categoryArea + c.id })),
    },
  ];
}

function groups(audiobookCount?: number): SideGroup[] {
  if (!fixtures()) {
    return [{
      links: [
        { name: "Overview", icon: "home" },
        { name: "Audiobooks", icon: "headphones", count: audiobookCount },
      ],
    }];
  }
  const mine = podcasts().filter((p) => subscriptions().includes(p.id));
  const shows = podcasts().length > 0;
  return [
    {
      links: [
        { name: "Overview", icon: "home" },
        ...(shows ? [{ name: "Shows", icon: "podcast" as const, count: podcasts().length }] : []),
        { name: "Audiobooks", icon: "headphones", count: audiobooks().length },
      ],
    },
    ...(shows
      ? [
        {
          heading: "Subscriptions",
          links: mine.map((p) => {
            const left = unplayed(p).length;
            return {
              name: p.title,
              id: "side-" + p.id,
              cover: p.cover,
              note: left ? left + " unplayed" : "Up to date",
            };
          }),
        },
      ]
      : []),
  ];
}

/** The Add podcast dialog is open. */
const adding = signal(false);

/**
 * The Podcasts tab: its sidebar around shows, audiobooks, and their pages.
 * A server keeps audiobooks under Books and its own podcasts here.
 */
export function ListenFrame(
  p: {
    active: string;
    art?: Art;
    children: JSX.Element;
    audiobookCount?: number;
    libraryId?: string;
  },
) {
  if (!untracked(fixtures) && untracked(current).tab === "Podcasts") {
    return (
      <Sidebar
        tab="Podcasts"
        active={p.active}
        art={p.art}
        groups={serverGroups()}
        onSelect={(name, id) => {
          // The narrow layout's filter bar names the show without its link ID.
          const show = serverShows().find((s) => (id ? "side-" + s.id === id : s.title === name));
          if (show) openTitle(show);
          else openSection("Podcasts", name === "Overview" ? "" : name);
        }}
      >
        {p.children}
        {adding() ? <AddPodcast close={() => adding.set(false)} /> : null}
      </Sidebar>
    );
  }
  return (
    <Sidebar
      tab={fixtures() ? "Podcasts" : "Books"}
      active={p.active}
      art={p.art}
      groups={groups(p.audiobookCount)}
      onSelect={(name) => {
        if (!fixtures()) {
          return name === "Audiobooks"
            ? openLibrary({ group: "audiobooks", library_id: p.libraryId })
            : openSection("Books", p.libraryId ? "dashboard:" + p.libraryId : "");
        }
        const show = podcasts().find((s) => s.title === name);
        if (show) openTitle(show);
        else openSection("Podcasts", name === "Overview" ? "" : name);
      }}
    >
      {p.children}
    </Sidebar>
  );
}

/** Sends a feed address (POST /v1/podcasts). The server reads the feed before it adds the show. */
function AddPodcast(p: { close: () => void }) {
  const url = signal("");
  const busy = signal(false);
  const error = signal("");
  const checked = signal(false);
  async function save() {
    if (untracked(busy)) return;
    checked.set(true);
    if (addressProblem(untracked(url))) return;
    busy.set(true);
    error.set("");
    try {
      const show = await addShow(untracked(url).trim());
      p.close();
      notify("Added " + show.title + ".", {
        tone: "good",
        action: { label: "Open", run: () => openTitle(showModel(show)) },
      });
    } catch (e) {
      error.set(listenProblem(e));
    } finally {
      busy.set(false);
    }
  }
  return (
    <Modal
      form
      label="Add podcast"
      title="Add podcast"
      eyebrow="Podcast feed"
      closeId="close-add-podcast"
      close={p.close}
      width={560}
    >
      <View style={{ gap: 14 }}>
        <Field
          id="podcast-feed"
          label="Feed address"
          value={url()}
          change={(v) => url.set(v)}
          placeholder="https://"
          autoComplete="url"
          error={checked() ? addressProblem(url()) : ""}
          hint="The show's public RSS or Atom feed. The server reads it before it adds the show."
          submit={() => void save()}
        />
        {error() ? <Notice id="add-podcast-error" tone="poor" text={error()} /> : null}
        <View style={[row, { gap: 10, justifyContent: "flex-end" }]}>
          <Button quiet label="Cancel" press={p.close} />
          <Button
            id="add-podcast-save"
            primary
            icon="plus"
            label={busy() ? "Reading the feed…" : "Add podcast"}
            disabled={busy()}
            press={() => void save()}
          />
        </View>
      </View>
    </Modal>
  );
}

export const addPodcast = () => (
  <Button
    id="add-podcast"
    primary
    small={compact()}
    icon="plus"
    label="Add podcast"
    press={() => adding.set(true)}
  />
);

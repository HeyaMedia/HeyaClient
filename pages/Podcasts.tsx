import { type Podcast } from "../model";
import { ServerPodcasts } from "./podcasts/Server";
import { ServerShowPage } from "./podcasts/Show";

export function Podcasts() {
  return <ServerPodcasts />;
}

// A show ----------------------------------------------------------------------

export function PodcastPage(p: { podcast: Podcast }) {
  return <ServerShowPage podcast={p.podcast} />;
}

// A server's podcasts ------------------------------------------------------------

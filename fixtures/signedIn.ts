import { open as launch } from "nsh/test";
import { browseNetwork, type Catalog } from "./browse";
import { signedInStorage } from "./server";

/** A server with one movie, and what the account has chosen there. */
export const oneMovie = (preferences: Record<string, unknown> = {}): Catalog => ({
  libraries: [{ id: "l", name: "Films", kind: "movies", roots: 1 }],
  items: [{ id: "m1", kind: "movie", library_id: "l", title: "Harbor Lights", year: 2024 }],
  profile: { preferences },
} as unknown as Catalog);

type All = NonNullable<Parameters<typeof launch>[1]>;
type Options = Omit<All, "network"> & { network?: Extract<All["network"], object> };

/** Opens the app as somebody who is signed in to a small server, for tests that need no real library. */
export function openSignedIn(
  file: string,
  { network, storage, ...options }: Options = {},
  catalog = oneMovie(),
) {
  return launch(file, {
    ...options,
    storage: { ...signedInStorage, ...storage },
    network: { ...browseNetwork(catalog), ...network },
  });
}

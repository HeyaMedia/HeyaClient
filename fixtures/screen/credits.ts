import type { Credit } from "../../model";

// Person IDs follow the name so a hand-written credit and a catalogue
// credit for the same person open the same person page.
export const personId = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const cast = (...names: string[]): Credit[] =>
  names.map((name) => ({ person: personId(name), name }));
export const directors = (...names: string[]): Credit[] =>
  names.map((name) => ({ person: personId(name), name, job: "Director" }));

import type { Art, Audiobook } from "../../model.ts";

import timeMachine from "./covers/the-time-machine.svg";
import alice from "./covers/alice-in-wonderland.svg";
import sherlock from "./covers/adventures-of-sherlock-holmes.svg";
import callOfTheWild from "./covers/the-call-of-the-wild.svg";

// Records in the shape of the LibriVox audiobook API
// (`/api/feed/audiobooks?extended=1&format=json`): numbers arrive as
// strings and `playtime` is in seconds. The fixtures leave the media URLs
// empty, so nothing streams from them.
interface LibrivoxReader {
  reader_id: string;
  display_name: string;
}
interface LibrivoxSection {
  id: string;
  section_number: string;
  title: string;
  listen_url: string;
  language: string;
  playtime: string;
  readers: LibrivoxReader[];
}
export interface LibrivoxBook {
  id: string;
  title: string;
  description: string;
  url_text_source: string;
  language: string;
  copyright_year: string;
  num_sections: string;
  totaltime: string;
  totaltimesecs: number;
  authors: { id: string; first_name: string; last_name: string; dob: string; dod: string }[];
  sections: LibrivoxSection[];
  genres: { id: string; name: string }[];
}

const volunteers: LibrivoxReader[] = [{ reader_id: "0", display_name: "LibriVox volunteers" }];
function sections(prefix: string, titles: string[], playtimes: number[]): LibrivoxSection[] {
  return titles.map((title, i) => ({
    id: prefix + "-" + (i + 1),
    section_number: String(i + 1),
    title,
    listen_url: "",
    language: "English",
    playtime: String(playtimes[i]),
    readers: volunteers,
  }));
}
function book(
  record: Omit<LibrivoxBook, "num_sections" | "totaltime" | "totaltimesecs" | "sections">,
  titles: string[],
  playtimes: number[],
): LibrivoxBook {
  const total = playtimes.reduce((a, b) => a + b, 0);
  const pad = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return {
    ...record,
    num_sections: String(titles.length),
    totaltime: pad(total / 3600) + ":" + pad((total / 60) % 60) + ":" + pad(total % 60),
    totaltimesecs: total,
    sections: sections(record.id, titles, playtimes),
  };
}

export const librivox: LibrivoxBook[] = [
  book(
    {
      id: "the-time-machine",
      title: "The Time Machine",
      description:
        "A Victorian inventor tells his dinner guests about a journey to the year 802,701. He found two peoples there: the gentle Eloi above ground and the Morlocks in the dark below.",
      url_text_source: "https://www.gutenberg.org/ebooks/35",
      language: "English",
      copyright_year: "1895",
      authors: [{ id: "wells", first_name: "H. G.", last_name: "Wells", dob: "1866", dod: "1946" }],
      genres: [{ id: "sf", name: "Science Fiction" }],
    },
    [...Array.from({ length: 12 }, (_, i) => "Chapter " + (i + 1)), "Epilogue"],
    [902, 1124, 1336, 1460, 1987, 1210, 1544, 1196, 1318, 902, 1388, 612, 364],
  ),
  book(
    {
      id: "alice-in-wonderland",
      title: "Alice's Adventures in Wonderland",
      description:
        "Alice follows a White Rabbit down a hole and lands in a country where size, sense, and the rules of croquet change without warning.",
      url_text_source: "https://www.gutenberg.org/ebooks/11",
      language: "English",
      copyright_year: "1865",
      authors: [{
        id: "carroll",
        first_name: "Lewis",
        last_name: "Carroll",
        dob: "1832",
        dod: "1898",
      }],
      genres: [
        { id: "children", name: "Children's Fiction" },
        { id: "fantasy", name: "Fantasy" },
      ],
    },
    [
      "Down the Rabbit-Hole",
      "The Pool of Tears",
      "A Caucus-Race and a Long Tale",
      "The Rabbit Sends in a Little Bill",
      "Advice from a Caterpillar",
      "Pig and Pepper",
      "A Mad Tea-Party",
      "The Queen's Croquet-Ground",
      "The Mock Turtle's Story",
      "The Lobster Quadrille",
      "Who Stole the Tarts?",
      "Alice's Evidence",
    ],
    [742, 698, 641, 905, 812, 934, 876, 903, 862, 742, 618, 731],
  ),
  book(
    {
      id: "adventures-of-sherlock-holmes",
      title: "The Adventures of Sherlock Holmes",
      description:
        "Twelve cases narrated by Dr. Watson, from a royal scandal in Bohemia to a governess's strange job offer at the Copper Beeches.",
      url_text_source: "https://www.gutenberg.org/ebooks/1661",
      language: "English",
      copyright_year: "1892",
      authors: [{
        id: "doyle",
        first_name: "Arthur Conan",
        last_name: "Doyle",
        dob: "1859",
        dod: "1930",
      }],
      genres: [{ id: "detective", name: "Detective Fiction" }],
    },
    [
      "A Scandal in Bohemia",
      "The Red-Headed League",
      "A Case of Identity",
      "The Boscombe Valley Mystery",
      "The Five Orange Pips",
      "The Man with the Twisted Lip",
      "The Adventure of the Blue Carbuncle",
      "The Adventure of the Speckled Band",
      "The Adventure of the Engineer's Thumb",
      "The Adventure of the Noble Bachelor",
      "The Adventure of the Beryl Coronet",
      "The Adventure of the Copper Beeches",
    ],
    [3052, 3194, 2287, 3341, 2496, 3112, 2694, 3398, 2802, 2756, 3175, 3410],
  ),
  book(
    {
      id: "the-call-of-the-wild",
      title: "The Call of the Wild",
      description:
        "Buck, a large dog from a California ranch, is stolen and sold as a sled dog in the Klondike. He learns the law of the trail and then hears a wilder call.",
      url_text_source: "https://www.gutenberg.org/ebooks/215",
      language: "English",
      copyright_year: "1903",
      authors: [{
        id: "london",
        first_name: "Jack",
        last_name: "London",
        dob: "1876",
        dod: "1916",
      }],
      genres: [{ id: "adventure", name: "Action & Adventure Fiction" }],
    },
    [
      "Into the Primitive",
      "The Law of Club and Fang",
      "The Dominant Primordial Beast",
      "Who Has Won to Mastership",
      "The Toil of Trace and Trail",
      "For the Love of a Man",
      "The Sounding of the Call",
    ],
    [1838, 1402, 2214, 1690, 2536, 2108, 3044],
  ),
];

const covers: Record<string, Art> = {
  "the-time-machine": timeMachine,
  "alice-in-wonderland": alice,
  "adventures-of-sherlock-holmes": sherlock,
  "the-call-of-the-wild": callOfTheWild,
};

/** Maps a LibriVox record to the client's model. */
export function fromLibrivox(record: LibrivoxBook, cover?: Art): Audiobook {
  const id = "audiobook-" + record.id;
  const readers = [
    ...new Set(record.sections.flatMap((s) => s.readers.map((r) => r.display_name))),
  ];
  return {
    id,
    title: record.title,
    author: record.authors.map((a) => a.first_name + " " + a.last_name).join(", "),
    reader: readers.join(", "),
    year: Number(record.copyright_year) || undefined,
    language: record.language,
    genres: record.genres.map((g) => g.name),
    summary: record.description,
    cover,
    source: record.url_text_source || undefined,
    chapters: record.sections.map((s) => ({
      id: id + "/" + s.section_number.padStart(2, "0"),
      number: Number(s.section_number),
      title: s.title,
      seconds: Number(s.playtime),
      reader: s.readers[0]?.display_name,
    })),
  };
}

export const audiobooks: Audiobook[] = librivox.map((r) => fromLibrivox(r, covers[r.id]));

/** Chapters the sample listener finished, and a saved position in seconds. */
export const chaptersFinished = [
  "audiobook-alice-in-wonderland/01",
  "audiobook-alice-in-wonderland/02",
];
export const chaptersListened: Record<string, number> = { "audiobook-alice-in-wonderland/03": 254 };

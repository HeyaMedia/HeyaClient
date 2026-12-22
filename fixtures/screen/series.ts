import { cast } from "./credits";
import type { Episode, Season, Series } from "../../model";

function season(titleId: string, number: number, episodes: Omit<Episode, "id">[]): Season {
  const id = `${titleId}-s${number}`;
  return {
    id,
    number,
    episodes: episodes.map((episode) => ({ ...episode, id: `${id}-e${episode.number}` })),
  };
}

export const series: Series[] = [
  {
    id: "breaking-bad",
    kind: "tv",
    title: "Breaking Bad",
    year: 2008,
    genres: ["Crime", "Drama", "Thriller"],
    rating: "TV-MA",
    summary:
      "A chemistry teacher facing a cancer diagnosis teams up with a former student to earn money for his family.",
    cast: cast("Bryan Cranston", "Aaron Paul", "Anna Gunn", "Dean Norris"),
    seasons: [
      season("breaking-bad", 1, [
        {
          number: 1,
          title: "Pilot",
          minutes: 58,
          summary: "A diagnosis prompts Walt to find an unlikely business partner.",
        },
        {
          number: 2,
          title: "Cat's in the Bag...",
          minutes: 48,
          summary: "Walt and Jesse face the aftermath of their first deal.",
        },
        {
          number: 3,
          title: "...And the Bag's in the River",
          minutes: 48,
          summary: "An increasingly suspicious Skyler asks Walt to explain his behavior.",
        },
      ]),
      season("breaking-bad", 2, [
        {
          number: 1,
          title: "Seven Thirty-Seven",
          minutes: 47,
          summary: "Walt calculates how much his family needs while Jesse grows afraid of Tuco.",
        },
        {
          number: 2,
          title: "Grilled",
          minutes: 48,
          summary:
            "Tuco takes Walt and Jesse to a remote house, and Hank follows a lead on their disappearance.",
        },
        {
          number: 3,
          title: "Bit by a Dead Bee",
          minutes: 47,
          summary: "Walt and Jesse scramble to explain where they have been.",
        },
      ]),
    ],
  },
  {
    id: "stranger-things",
    kind: "tv",
    title: "Stranger Things",
    year: 2016,
    genres: ["Science Fiction", "Mystery", "Horror"],
    rating: "TV-14",
    summary:
      "A boy vanishes from a small Indiana town. His friends find a girl who may know what happened to him.",
    cast: cast("Millie Bobby Brown", "Finn Wolfhard", "Winona Ryder", "David Harbour"),
    seasons: [
      season("stranger-things", 1, [
        {
          number: 1,
          title: "Chapter One: The Vanishing of Will Byers",
          minutes: 49,
          summary: "Will's friends search for him and encounter a stranger in the woods.",
        },
        {
          number: 2,
          title: "Chapter Two: The Weirdo on Maple Street",
          minutes: 56,
          summary: "Mike hides Eleven in his basement while Joyce tries to reach Will.",
        },
        {
          number: 3,
          title: "Chapter Three: Holly, Jolly",
          minutes: 52,
          summary: "Joyce uses Christmas lights to communicate with someone she believes is Will.",
        },
      ]),
    ],
  },
  {
    id: "game-of-thrones",
    kind: "tv",
    title: "Game of Thrones",
    year: 2011,
    genres: ["Fantasy", "Drama", "Adventure"],
    rating: "TV-MA",
    summary:
      "Noble families contest the Iron Throne while the Night's Watch faces a danger beyond the northern border.",
    cast: cast("Emilia Clarke", "Peter Dinklage", "Kit Harington", "Lena Headey"),
    seasons: [
      season("game-of-thrones", 1, [
        {
          number: 1,
          title: "Winter Is Coming",
          minutes: 62,
          summary: "The king visits Winterfell with a request for Ned Stark.",
        },
        {
          number: 2,
          title: "The Kingsroad",
          minutes: 56,
          summary: "The Stark household splits as Ned travels south and Jon sets out for the Wall.",
        },
        {
          number: 3,
          title: "Lord Snow",
          minutes: 58,
          summary:
            "Ned attends his first council meeting in King's Landing and Jon trains with the Night's Watch.",
        },
      ]),
    ],
  },
  {
    id: "jujutsu-kaisen",
    kind: "anime",
    title: "Jujutsu Kaisen",
    year: 2020,
    genres: ["Action", "Supernatural", "Fantasy"],
    rating: "TV-MA",
    summary:
      "High school athlete Yuji Itadori swallows a cursed relic and enters a school for sorcerers who fight dangerous spirits.",
    cast: cast("Junya Enoki", "Yuma Uchida", "Asami Seto", "Yuichi Nakamura"),
    seasons: [
      season("jujutsu-kaisen", 1, [
        {
          number: 1,
          title: "Ryomen Sukuna",
          minutes: 24,
          summary: "Yuji's occult club unwittingly unseals a relic inside the school.",
        },
        {
          number: 2,
          title: "For Myself",
          minutes: 24,
          summary: "Gojo explains Yuji's sentence and gives him a choice about his future.",
        },
        {
          number: 3,
          title: "Girl of Steel",
          minutes: 24,
          summary: "Yuji and Megumi meet Nobara before their first assignment together.",
        },
      ]),
      season("jujutsu-kaisen", 2, [
        {
          number: 1,
          title: "Hidden Inventory",
          minutes: 24,
          summary: "Years earlier, Gojo and Geto receive an assignment to protect Riko Amanai.",
        },
        {
          number: 2,
          title: "Hidden Inventory 2",
          minutes: 24,
          summary: "A bounty forces Gojo and Geto to stay alert while they accompany Riko.",
        },
        {
          number: 3,
          title: "Hidden Inventory 3",
          minutes: 24,
          summary: "The group returns from Okinawa, where an attacker is waiting for them.",
        },
      ]),
    ],
  },
  {
    id: "frieren",
    kind: "anime",
    title: "Frieren: Beyond Journey's End",
    year: 2023,
    genres: ["Fantasy", "Adventure", "Drama"],
    rating: "TV-14",
    summary:
      "An elf mage retraces her old party's journey decades after their victory and learns what the trip meant to her shorter-lived companions.",
    cast: cast("Atsumi Tanezaki", "Kana Ichinose", "Chiaki Kobayashi", "Nobuhiko Okamoto"),
    seasons: [
      season("frieren", 1, [
        {
          number: 1,
          title: "The Journey's End",
          minutes: 25,
          summary:
            "Frieren reunites with her former companions fifty years after they return from their adventure.",
        },
        {
          number: 2,
          title: "It Didn't Have to Be Magic...",
          minutes: 24,
          summary: "Frieren accepts Fern as her apprentice and visits a beach at dawn.",
        },
        {
          number: 3,
          title: "Killing Magic",
          minutes: 24,
          summary:
            "Frieren and Fern visit a village where a demon the old party sealed is about to awaken.",
        },
      ]),
    ],
  },
  {
    id: "attack-on-titan",
    kind: "anime",
    title: "Attack on Titan",
    year: 2013,
    genres: ["Action", "Fantasy", "Drama"],
    rating: "TV-MA",
    summary:
      "After giants breach the walls of his hometown, Eren joins the military alongside his friends Mikasa and Armin.",
    cast: cast("Yuki Kaji", "Yui Ishikawa", "Marina Inoue", "Hiroshi Kamiya"),
    seasons: [
      season("attack-on-titan", 1, [
        {
          number: 1,
          title: "To You, in 2000 Years: The Fall of Shiganshina, Part 1",
          minutes: 24,
          summary: "Eren dreams of life outside the walls when a towering Titan appears.",
        },
        {
          number: 2,
          title: "That Day: The Fall of Shiganshina, Part 2",
          minutes: 24,
          summary: "The survivors flee Shiganshina and face shortages behind the next wall.",
        },
        {
          number: 3,
          title: "A Dim Light Amid Despair: Humanity's Comeback, Part 1",
          minutes: 24,
          summary: "The recruits start basic training and Eren struggles with his equipment.",
        },
      ]),
    ],
  },
];

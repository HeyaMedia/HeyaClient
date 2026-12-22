import type { Podcast } from "../../model.ts";

import faultLineFieldnotes from "./covers/fault-line-fieldnotes.svg";
import roomToneAtlas from "./covers/room-tone-atlas.svg";
import workingDraft from "./covers/the-working-draft.svg";
import smallHoursObservatory from "./covers/small-hours-observatory.svg";
import tableForOneMore from "./covers/table-for-one-more.svg";
import quietCircuit from "./covers/the-quiet-circuit.svg";

// Episodes run oldest first. `aired` is the publication date; chapter
// starts are seconds from the start of the episode.
export const podcasts: Podcast[] = [
  {
    id: "podcast-fault-line-fieldnotes",
    kind: "podcast",
    title: "Fault Line Fieldnotes",
    publisher: "Stone & Silt Audio",
    genres: ["Science", "Earth"],
    summary:
      "Geologist Anik Moss reads a landscape from roadside cuts, quarry walls, and stones you can turn over in your hand.",
    cover: faultLineFieldnotes,
    language: "English",
    schedule: "Every other Tuesday",
    episodes: [
      {
        id: "fault-line-fieldnotes-1",
        number: 1,
        title: "The River Above Us",
        minutes: 32,
        aired: "2026-10-06",
        summary:
          "An abandoned rail cut holds the rounded stones of a river that once ran higher than the town roofs.",
        notes:
          "Anik walks the old rail cut north of town with a hand lens and a tape measure. The rounded cobbles in the wall are river stones, stacked by water that ran forty meters above today's roofs.\n\nMentioned: the 1911 survey map, the county gravel records, and a very patient dog called Pebble.",
        chapters: [
          { title: "Cold open at the cut", start: 0 },
          { title: "Why round stones matter", start: 420 },
          { title: "Reading the bedding", start: 1080 },
          { title: "Where the river went", start: 1560 },
        ],
      },
      {
        id: "fault-line-fieldnotes-2",
        number: 2,
        title: "A Beach of Broken Mountains",
        minutes: 38,
        aired: "2026-10-20",
        summary: "Anik follows three grains of sand back to the rocks that shed them.",
        notes:
          "Three grains of sand from one beach: a pink feldspar, a black hornblende, and a glassy quartz. Each one points to a different mountain, and one of those mountains no longer exists.",
        chapters: [
          { title: "A handful of sand", start: 0 },
          { title: "The pink grain", start: 540 },
          { title: "The black grain", start: 1140 },
          { title: "The mountain that wore away", start: 1680 },
        ],
      },
      {
        id: "fault-line-fieldnotes-3",
        number: 3,
        title: "When Clay Remembers",
        minutes: 27,
        aired: "2026-11-03",
        summary:
          "At a drained reservoir, a layer of clay preserves the imprint of a vanished lake bed.",
        notes:
          "During the autumn drawdown, a reservoir floor shows thin bands of clay. Each pair of bands is one year of an older lake. Anik counts them with a hydrologist and a kitchen knife.",
      },
      {
        id: "fault-line-fieldnotes-4",
        number: 4,
        title: "The Quarry Wall in Winter",
        minutes: 35,
        aired: "2026-12-01",
        summary: "Frost splits open a quarry face and shows a fault that the summer hid.",
        notes:
          "Ice wedges the cracks wider every night. In December, a hairline in the quarry wall opens into a clear fault plane with scratches that show which way the rocks moved.",
        chapters: [
          { title: "Frost at work", start: 0 },
          { title: "Finding the fault", start: 600 },
          { title: "Which way it moved", start: 1320 },
        ],
      },
    ],
  },
  {
    id: "podcast-room-tone-atlas",
    kind: "podcast",
    title: "Room Tone Atlas",
    publisher: "Threshold Audio",
    genres: ["Design", "Sound"],
    summary:
      "Field recordings and conversations about how the rooms we build shape the sounds we hear.",
    cover: roomToneAtlas,
    language: "English",
    schedule: "Monthly",
    episodes: [
      {
        id: "room-tone-atlas-1",
        number: 1,
        title: "The Empty Municipal Pool",
        minutes: 24,
        aired: "2026-09-14",
        summary:
          "A caretaker and an acoustician trade stories across a tiled pool during its winter drain.",
        notes:
          "Recorded in one take across the deep end. The reverb tail of a dropped key lasts almost four seconds.",
      },
      {
        id: "room-tone-atlas-2",
        number: 2,
        title: "A Library That Creaks",
        minutes: 31,
        aired: "2026-10-12",
        summary:
          "The staff of a hillside library identify each shelf by the sound the floor makes beneath it.",
        notes:
          "The library is on a slope, so the floor joists are different lengths. The staff can tell the poetry shelves from the atlases with their eyes closed.",
        chapters: [
          { title: "The front desk board", start: 0 },
          { title: "Poetry and periodicals", start: 610 },
          { title: "The basement stair", start: 1290 },
        ],
      },
      {
        id: "room-tone-atlas-3",
        number: 3,
        title: "Night Ferry Engine Room",
        minutes: 28,
        aired: "2026-11-16",
        summary: "An engineer explains how the crew hears trouble before the gauges show it.",
        notes:
          "A late crossing with the engine crew. Listen for the change in pitch at 14:20, when the ferry turns into the wind.",
      },
    ],
  },
  {
    id: "podcast-working-draft",
    kind: "podcast",
    title: "The Working Draft",
    publisher: "Folio Workshop",
    genres: ["Writing", "Arts"],
    summary:
      "Writers bring an early page and the finished version. Editor Priya Voss reads them side by side and asks what changed.",
    cover: workingDraft,
    language: "English",
    schedule: "Weekly",
    episodes: [
      {
        id: "working-draft-1",
        number: 1,
        title: "Who Gets the Last Line?",
        minutes: 42,
        aired: "2026-11-02",
        summary:
          "A playwright reads three endings for the same kitchen scene and explains who lost a line in rehearsal.",
        notes:
          "Three endings, one kitchen, two actors who both wanted the last word. Priya reads the draft that won.",
      },
      {
        id: "working-draft-2",
        number: 2,
        title: "A Map on the Back of a Receipt",
        minutes: 35,
        aired: "2026-11-09",
        summary:
          "A novelist rebuilds a walk across town after a copy editor notices the river is on the wrong side.",
        notes:
          "The copy editor's note was one line long. Fixing it moved a bridge, a bakery, and the second half of chapter nine.",
      },
      {
        id: "working-draft-3",
        number: 3,
        title: "The Cut Paragraph",
        minutes: 29,
        aired: "2026-11-16",
        summary:
          "Two essayists trade paragraphs they loved and discuss the space each cut left behind.",
        notes:
          "Each guest reads the paragraph they cut and the sentence that replaced it. Then they swap and edit each other.",
        chapters: [
          { title: "Introductions", start: 0 },
          { title: "The first paragraph", start: 300 },
          { title: "The second paragraph", start: 900 },
          { title: "Trading edits", start: 1380 },
        ],
      },
      {
        id: "working-draft-4",
        number: 4,
        title: "Writing the Weather",
        minutes: 33,
        aired: "2026-11-23",
        summary: "A poet and a meteorologist compare their drafts of the same storm.",
        notes:
          "Both guests wrote about the October storm. One draft has a pressure chart; the other has a broken umbrella. Priya asks which one is more exact.",
      },
      {
        id: "working-draft-5",
        number: 5,
        title: "Notes in the Margin",
        minutes: 38,
        aired: "2026-12-14",
        summary:
          "An editor shows the margin notes she kept and the ones she erased before sending.",
        notes:
          "A pencil draft with every margin note intact. Some were questions, some were jokes, and one changed the title of the book.",
        chapters: [
          { title: "The pencil draft", start: 0 },
          { title: "Questions", start: 480 },
          { title: "The erased notes", start: 1200 },
          { title: "The new title", start: 1860 },
        ],
      },
    ],
  },
  {
    id: "podcast-small-hours-observatory",
    kind: "podcast",
    title: "Small Hours Observatory",
    publisher: "Meridian Porch",
    genres: ["Astronomy", "Science"],
    summary: "Night-sky stories and observing notes from a backyard telescope at the edge of town.",
    cover: smallHoursObservatory,
    language: "English",
    schedule: "At each new moon",
    episodes: [
      {
        id: "small-hours-observatory-1",
        number: 1,
        title: "The Moon's Crooked Shadow",
        minutes: 26,
        aired: "2026-10-21",
        summary:
          "Host Sol Aster traces the line between day and night on the Moon and picks out three craters in the low light.",
        notes:
          "Bring binoculars. Sol describes where to look on the terminator three days after the first quarter.",
      },
      {
        id: "small-hours-observatory-2",
        number: 2,
        title: "One Cloudy Night",
        minutes: 33,
        aired: "2026-11-20",
        summary:
          "Sol listens to the neighborhood while waiting for a gap in the clouds and revisits a failed meteor count.",
        notes:
          "No stars tonight. Instead: owls, a late bus, and the story of a meteor count that totaled one.",
      },
      {
        id: "small-hours-observatory-3",
        number: 3,
        title: "Geminids from the Garage Roof",
        minutes: 30,
        aired: "2026-12-15",
        summary:
          "A clear night at last. Sol counts the Geminid shower with two neighbors and a thermos.",
        notes:
          "The peak count was 41 meteors in one hour. Sol explains why the Geminids come from an asteroid and not a comet.",
        chapters: [
          { title: "Setting up", start: 0 },
          { title: "The first hour", start: 420 },
          { title: "An asteroid's trail", start: 1140 },
        ],
      },
    ],
  },
  {
    id: "podcast-table-for-one-more",
    kind: "podcast",
    title: "Table for One More",
    publisher: "Open Table Audio",
    genres: ["Food", "Culture"],
    summary:
      "Cooks invite host Amara Reed into their kitchens to make the meal they serve when an extra guest arrives.",
    cover: tableForOneMore,
    language: "English",
    schedule: "Weekly",
    episodes: [
      {
        id: "table-for-one-more-1",
        number: 1,
        title: "Stock for a Rainy Evening",
        minutes: 44,
        aired: "2026-11-05",
        summary:
          "Jo makes a soup for late arrivals using the ends of three meals and the greens left in the crisper.",
        notes: "Jo's rule: one onion, one bay leaf, and whatever the week left behind.",
      },
      {
        id: "table-for-one-more-2",
        number: 2,
        title: "The Pan That Went Next Door",
        minutes: 36,
        aired: "2026-11-12",
        summary:
          "Three neighbors make the same rice dish in one traveling skillet and explain where their recipes diverged.",
        notes:
          "One skillet, three kitchens, three versions of the same rice. Amara follows the pan down the hall.",
      },
      {
        id: "table-for-one-more-3",
        number: 3,
        title: "Breakfast at Closing Time",
        minutes: 39,
        aired: "2026-11-19",
        summary:
          "A bakery crew makes breakfast from the unsold loaves after the evening shutters come down.",
        notes: "French toast for eleven from four day-old loaves. The crew argues about nutmeg.",
      },
    ],
  },
  {
    id: "podcast-quiet-circuit",
    kind: "podcast",
    title: "The Quiet Circuit",
    publisher: "Relay House",
    genres: ["Technology", "Design"],
    summary:
      "Repairers explain the hidden mechanisms in the switches, clocks, and small machines people use every day.",
    cover: quietCircuit,
    language: "English",
    schedule: "Monthly",
    episodes: [
      {
        id: "quiet-circuit-1",
        number: 1,
        title: "What the Ticket Machine Heard",
        minutes: 34,
        aired: "2026-10-08",
        summary:
          "A transit technician opens a worn ticket validator to explain which jobs it can still do by ear.",
        notes: "The validator has a microphone nobody uses and a relay everybody can hear.",
      },
      {
        id: "quiet-circuit-2",
        number: 2,
        title: "Three Clocks in One Kitchen",
        minutes: 25,
        aired: "2026-11-11",
        summary:
          "An appliance repairer compares the different ways three unplugged kitchen clocks recover the time.",
        notes:
          "The oven guesses, the radio listens to a time signal, and the microwave waits for someone to press Clock.",
      },
    ],
  },
];

/** Shows the sample listener follows. */
export const subscribed = [
  "podcast-fault-line-fieldnotes",
  "podcast-working-draft",
  "podcast-small-hours-observatory",
  "podcast-room-tone-atlas",
];
/** Episodes the sample listener finished. */
export const finished = [
  "fault-line-fieldnotes-1",
  "working-draft-1",
  "working-draft-2",
  "room-tone-atlas-1",
];
/** Saved positions in seconds, by episode ID. */
export const listened: Record<string, number> = {
  "fault-line-fieldnotes-2": 912,
  "working-draft-3": 1104,
  "small-hours-observatory-2": 380,
};

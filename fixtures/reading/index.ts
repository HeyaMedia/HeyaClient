import type { Book } from "../../model.ts";

import weatherArchive from "./covers/the-weather-archive.svg";
import houseForTheTide from "./covers/a-house-for-the-tide.svg";
import lastOrchardOnMars from "./covers/the-last-orchard-on-mars.svg";
import cartographersSleep from "./covers/the-cartographers-sleep.svg";
import paperBirdsAtDawn from "./covers/paper-birds-at-dawn.svg";
import museumOfLostThings from "./covers/night-shift-at-the-museum-of-lost-things.svg";
import smallFire from "./covers/instructions-for-a-small-fire.svg";
import borrowedGarden from "./covers/the-borrowed-garden.svg";
import aliceCover from "./covers/alice-in-wonderland.jpg";
import magiCover from "./covers/gift-of-the-magi.jpg";
import nemoCover from "./covers/little-nemo-1905.jpg";
// Public-domain sample files for the readers. SOURCES.md records where each comes from.
import aliceFile from "./files/alice-in-wonderland.epub?url";
import magiFile from "./files/gift-of-the-magi.pdf?url";
import nemoFile from "./files/little-nemo-1905.cbz?url";

export const books: Book[] = [
  {
    id: "book-weather-archive",
    kind: "book",
    title: "The Weather Archive",
    author: "Iona Vale",
    year: 2024,
    genres: ["Speculative Fiction", "Mystery"],
    summary:
      "A clerk who catalogues storms finds a jar of rain dated the day her brother disappeared. Tomorrow's date is printed on the other side.",
    cover: weatherArchive,
    pages: 272,
    excerpt:
      `The jar for Tuesday was warm. That was the first thing Ada wrote down, in the plainest hand she could manage. At the Weather Archive, an observation written in haste could spend fifty years being mistaken for a fact.

She took it to the lamp. The rain inside fell sideways, tracing the glass in long silver threads. Every few seconds it gathered in one corner and fell again. Her brother had loved that kind of rain. He used to open the kitchen window just wide enough to catch it in a spoon.

Ada turned the jar over. The label carried the date he went missing. Across the back, in pencil, someone had written tomorrow's date and a time: 6:13. She knew the writer by the way the three dipped below the line. It was hers.

She made a second entry in the ledger. Jar will be collected before opening. Then she went upstairs to look for a spoon.`,
  },
  {
    id: "book-house-for-the-tide",
    kind: "book",
    title: "A House for the Tide",
    author: "Mara Venn",
    year: 2021,
    genres: ["Literary Fiction", "Family Drama"],
    summary:
      "Two sisters return to their childhood home on a tidal island to decide what to carry away before the sea claims the ground floor.",
    cover: houseForTheTide,
    pages: 224,
    excerpt:
      `At low tide, the house had a front path. Nell could see the bricks beneath the bladderwrack, still laid in the pattern their mother called a herringbone. There had once been a line of shells along the edge. The sea had been thorough about the shells.

Her sister waded ahead carrying a toolbox. The key was in it, along with a flathead screwdriver and the yellow cups they used to take out on the boat. Nell had packed three empty bags. She wished she had brought something from home to put inside one of them.

In the kitchen, a chair had floated across the room and settled against the back door. They moved it together. The legs made four clean marks through the silt.

“We could take the table apart,” her sister said.

Nell pressed her palm to the worn edge. The table was where they had sat waiting for each other to come home. “Let's eat at it first,” she said. They still had an hour.`,
  },
  {
    id: "book-last-orchard-on-mars",
    kind: "book",
    title: "The Last Orchard on Mars",
    author: "Nico Arlen",
    year: 2025,
    genres: ["Science Fiction", "Adventure"],
    summary:
      "A maintenance gardener finds living roots beneath a Mars colony marked for relocation. Her only witness is a rover programmed to count fruit.",
    cover: lastOrchardOnMars,
    pages: 304,
    excerpt:
      `On the morning the orchard was scheduled to die, the counting rover reported one pear. It had made the same report every day for eleven weeks. Leena usually cleared the alert before breakfast. Today the icon was the only green thing left on the console.

She found the machine at the far end of the greenhouse. Its wheels had dug little trenches around a dead tree. When she knelt to lift it, the rover rolled back and flashed its lamp twice. A hairline crack in the floor had opened enough to admit a finger.

Leena found a maintenance bar and lifted a tile. Under it, in the crawlspace where the water lines ran, a branch had grown sideways. A green pear, small as a knuckle, hung above a sump filled with red dust.

She called the relocation office. A voice asked how many people still needed seats. Leena looked down at the little machine and said, “We're going to need a cargo flight.”`,
  },
  {
    id: "book-cartographers-sleep",
    kind: "book",
    title: "The Cartographer's Sleep",
    author: "Tessa Kade",
    year: 2023,
    genres: ["Fantasy", "Mystery"],
    summary:
      "Every road Ren draws in her sleep appears by morning. An apprentice follows the newest one to a village missing from every other map.",
    cover: cartographersSleep,
    pages: 288,
    excerpt:
      `Ren woke with ink in the seam of her left hand. On the sheet beside the bed, a road ran north from the mill and ended at a little circle. She had drawn seven houses around it and then crossed one out.

Her apprentice set a bowl of porridge on the windowsill. “I got as far as the bridge,” he said. “Did you mean to leave it crooked?”

Ren opened the shutters. Beyond the mill, where there had been six acres of wet meadow last night, cart tracks curved into a stand of silver birches. Someone had hung washing between the first two trees. A red stocking lifted and fell in the breeze.

She put on her boots and wrapped the unfinished map around a stick. At the bridge, the boards tilted toward the water exactly as drawn. She stepped across. On the other side, a woman wearing one red stocking took hold of her wrist. “My shed is gone,” she said. “Draw it back before the hens notice.”`,
  },
  {
    id: "book-paper-birds-at-dawn",
    kind: "book",
    title: "Paper Birds at Dawn",
    author: "Emi Sato",
    year: 2026,
    genres: ["Magical Realism", "Literary Fiction"],
    summary:
      "A station cleaner in a mountain town folds mislaid letters into birds. Then one comes back with an answer tucked under its wing.",
    cover: paperBirdsAtDawn,
    pages: 192,
    excerpt:
      `Nao found the first letter under the timetable, folded around a dry plum pit. The envelope had a name but no address. She carried it to the lost property room and set it among the umbrellas, thinking the owner might come back when the rain started.

By winter the paper had gone soft along the edges. On a night when the valley train was canceled, Nao folded the envelope into a swallow. She stood beside the last carriage and let it go. It skimmed the empty track so low that she heard a wing nick a stone.

The swallow came back on a Thursday. It perched on the handle of her mop bucket and unfolded just enough to show a narrow strip of blue paper. Nao recognized the ruled lines from her old school notebooks.

I live here now, the strip said. There was a drawing below, in careful blue ink, of the station exactly as it had looked before she was born.`,
  },
  {
    id: "book-night-shift-museum",
    kind: "book",
    title: "Night Shift at the Museum of Lost Things",
    author: "Lena Moro",
    year: 2022,
    genres: ["Cozy Mystery", "Fantasy"],
    summary:
      "A museum guard catalogs misplaced objects. When a visitor drops off a key that opens every employee locker, she has until morning to find the one door it belongs to.",
    cover: museumOfLostThings,
    pages: 320,
    excerpt:
      `The first visitor of Alma's night shift let herself in through the locked staff entrance. She was wearing slippers and carrying a brass key on a long white thread.

“I keep finding it,” she said. “I left it on a bus yesterday and it was in my cereal this morning.”

Alma took the key, threaded a receipt onto the string, and put it in the tray for objects with owners. While she wrote down the visitor's name, she heard the lock on the stationery cupboard click. Then the till opened. At the end of the hall, thirty-four locker doors swung out in order, left to right. Ron's birthday cake slid onto the floor.

The visitor put on her glasses. “It hasn't done that before.”

Alma fetched the dustpan. With her back to the desk, she heard one more click, low to the ground. She turned. The floorboards under the visitor's slippers had opened a finger's width. From below came the smell of candle wax and the sound of someone hanging up a coat.`,
  },
  {
    id: "book-instructions-small-fire",
    kind: "book",
    title: "Instructions for a Small Fire",
    author: "Ruth Calder",
    year: 2020,
    genres: ["Historical Fiction", "Coming of Age"],
    summary:
      "In the winter of 1962, a young apprentice at an isolated railway stop helps stranded passengers turn a platform shelter into a place to spend the night.",
    cover: smallFire,
    pages: 208,
    excerpt:
      `The snow came up to the iron lip of the platform by six. June checked the clock against her watch because there was nobody left to tell her the clock had stopped. The watch was slow, too. She left both alone.

In the shelter, the man in the good shoes had sat on his suitcase to keep his feet clear of the floor. A woman had put her two children on the bench and was kneeling between them, drying their socks against the lining of her coat.

June brought in the coal scuttle. It held a lump about the size of an orange and enough dust to blacken her thumb. She had spent three weeks bringing tea to the stationmaster and never once watched how he lit the stove.

The man in the good shoes opened his suitcase. It was full of folded newspapers. “Start with yesterday,” he said, offering her the top one. June tore the paper into strips, careful to leave the crossword whole.`,
  },
  {
    id: "book-borrowed-garden",
    kind: "book",
    title: "The Borrowed Garden",
    author: "Samira Bell",
    year: 2025,
    genres: ["Fantasy", "Family Drama"],
    summary:
      "A florist inherits a garden that belongs to a different person each season. The summer caretaker has left a gate open to a winter that hasn't happened yet.",
    cover: borrowedGarden,
    pages: 248,
    excerpt:
      `The garden came with a single instruction: leave the pruning shears on the hook when you go. Dima had inherited furniture before, and once an old dog. At least the dog had known when it was being handed over.

On the first day of autumn, she found fresh peas in a bowl on the potting bench. The summer caretaker had left half a sandwich beside them. A bite was missing. The crust had already gone hard.

She went looking for the caretaker along the hedge and found a little blue gate between two posts. It stood open onto bare branches and a white path. Snow had caught on the latch. From somewhere past the first turn, a child called her by the name her mother used when they were alone.

Dima reached for the latch and saw the pruning shears on the hook beside it. One handle was still warm. She shut the gate, went back for her coat, and took the bowl of peas with her.`,
  },
  {
    id: "book-alice-in-wonderland",
    kind: "book",
    title: "Alice's Adventures in Wonderland",
    author: "Lewis Carroll",
    year: 1865,
    genres: ["Fantasy", "Children's Fiction"],
    summary:
      "Alice follows a White Rabbit down a rabbit hole into a world of shrinking potions, a Mad Tea-Party and a Queen who wants everyone's head.",
    cover: aliceCover,
    // The 1865 first edition's length; the EPUB itself has chapters, not pages.
    pages: 192,
    format: "epub",
    file: aliceFile,
    excerpt:
      `Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”

So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.`,
  },
  {
    id: "book-gift-of-the-magi",
    kind: "book",
    title: "The Gift of the Magi",
    author: "O. Henry",
    year: 1905,
    genres: ["Short Story", "Classic"],
    summary:
      "On Christmas Eve, with one dollar and eighty-seven cents, a young wife looks for a present worthy of her husband.",
    cover: magiCover,
    pages: 9,
    format: "pdf",
    file: magiFile,
    excerpt:
      `One dollar and eighty-seven cents. That was all. And sixty cents of it was in pennies. Pennies saved one and two at a time by bulldozing the grocer and the vegetable man and the butcher until one’s cheeks burned with the silent imputation of parsimony that such close dealing implied. Three times Della counted it. One dollar and eighty-seven cents. And the next day would be Christmas.

There was clearly nothing to do but flop down on the shabby little couch and howl. So Della did it.`,
  },
  {
    id: "book-little-nemo-1905",
    kind: "book",
    title: "Little Nemo in Slumberland, 1905",
    author: "Winsor McCay",
    year: 1905,
    genres: ["Comics", "Fantasy"],
    summary:
      "The first eight Sunday pages of Winsor McCay's strip: each night a summons from King Morpheus, and each morning Nemo wakes on the bedroom floor.",
    cover: nemoCover,
    pages: 8,
    format: "cbz",
    file: nemoFile,
    excerpt:
      `Little Nemo had just fallen asleep when an Oomp appeared who said, “You are requested to appear before His Majesty, Morpheus of Slumberland.”

Nemo was surprised as well as delighted to receive the King’s invitation, so he scrambled out of bed and mounted the prancing pony which now appeared.`,
  },
];

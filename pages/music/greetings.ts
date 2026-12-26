// What Music says when it opens. Each visit takes another line.
import { weekday } from "../../i18n/dates";

type Line = readonly [title: string, text: string];
export type Period = "morning" | "afternoon" | "evening" | "night";

const always: Line[] = [
  ["Welcome back", "Your music is where you left it."],
  ["What are we playing?", "An old favorite, a new release, or something made for you."],
  ["Press play", "The rest takes care of itself."],
  ["Turn it up", "The neighbors have good taste too."],
  ["Headphones on", "The world can wait for one album."],
  ["Drop the needle", "Side A is a good place to start."],
  ["Your stage", "You choose the first song."],
  ["One more song", "It is never only one."],
  ["Back for an encore", "The crowd asked for you."],
  ["All ears", "Pick something, and listen closely."],
  ["Hello, listener", "There is music here you have not heard in a while."],
  ["Take it from the top", "Or start in the middle. Nobody checks."],
  ["Now, where were we?", "Go on with a favorite, or try something new."],
  ["Sound check", "One, two. One, two. Sounds good."],
  ["Follow the rhythm", "It knows the way."],
  ["Play it again", "Some songs earn it."],
  ["The band is ready", "They only need a sign from you."],
  ["Mind the volume", "Or do not. We will not tell."],
];
const byPeriod: Record<Period, Line[]> = {
  morning: [
    ["Good morning", "A familiar favorite, a new release, or something made for you."],
    ["Rise and shine", "Start slow, or start loud."],
    ["Coffee first", "Then a good song. Or both at once."],
    ["A fresh start", "The first song sets the tone for the day."],
    ["Up already?", "Then the day can use a soundtrack."],
    ["Morning has broken", "Mend it with music."],
  ],
  afternoon: [
    ["Good afternoon", "A familiar favorite, a new release, or something made for you."],
    ["Halfway there", "A good album carries you through the rest."],
    ["Time for a break", "Three minutes and thirty seconds will do."],
    ["Afternoon delight", "Something bright for the middle of the day."],
    ["Keep it going", "The right song makes an hour short."],
    ["Beat the slump", "Pick something with a pulse."],
  ],
  evening: [
    ["Good evening", "A familiar favorite, a new release, or something made for you."],
    ["Time to unwind", "Lean back, and let an album play to the end."],
    ["The night is young", "Your queue is too."],
    ["Lights down, sound up", "The best seat in the house is yours."],
    ["Dinner music?", "Or the kind you dance to in the kitchen."],
    ["Day is done", "What comes next has a melody."],
  ],
  night: [
    ["Still up?", "So is the music."],
    ["Good night, or not yet", "One quiet album before bed."],
    ["Night owl", "The best songs come out after dark."],
    ["After hours", "Keep it low, or find the headphones."],
    ["Can't sleep?", "Something soft may help. Something loud will not."],
    ["The small hours", "Made for slow songs and long albums."],
  ],
};
/** Sunday first, as `Date.getDay` counts. */
const byDay: Line[][] = [
  [["Slow Sunday", "No hurry. Play the long version."], [
    "Sunday session",
    "A whole album, start to finish.",
  ]],
  [["Monday, again", "It goes faster with a good beat."], [
    "New week, new music",
    "Try something you have not played yet.",
  ]],
  [["Tuesday tunes", "The week has found its rhythm."]],
  [["Midweek mix", "Halfway to the weekend."]],
  [["Throwback Thursday", "Dig out something from way back."]],
  [["It's Friday", "You know what to do."], ["Weekend, almost", "Start the playlist early."]],
  [["Saturday sounds", "All day, and as loud as you like."], [
    "Saturday night fever",
    "The dance floor is wherever you are.",
  ]],
];
const nights = new Set(["Saturday night fever"]);

export function periodOf(now: Date): Period {
  const hour = now.getHours();
  return hour < 5 || hour >= 23
    ? "night"
    : hour < 12
    ? "morning"
    : hour < 18
    ? "afternoon"
    : "evening";
}

/** Every line that fits this moment. */
export function greetings(now: Date): Line[] {
  const late = now.getHours() >= 18;
  return [
    ...always,
    // The hour counts twice, so that the greeting often fits the time of day.
    ...byPeriod[periodOf(now)],
    ...byPeriod[periodOf(now)],
    ...byDay[now.getDay()].filter(([title]) => late || !nights.has(title)),
  ];
}

let last = "";
/** A greeting for now, and never the same twice in a row. */
export function greet(now = new Date(), random = Math.random) {
  const lines = greetings(now).filter(([title]) => title !== last);
  const [title, text] = lines[Math.floor(random() * lines.length)];
  last = title;
  return { title, text, when: weekday(now.getDay()) + " " + periodOf(now) };
}

// What Music says when it opens. Each visit takes another line.
import { t } from "../../i18n";
import { weekday } from "../../i18n/dates";

type Line = readonly [title: string, text: string];
export type Period = "morning" | "afternoon" | "evening" | "night";

const always = (): Line[] => [
  [t("Welcome back"), t("Your music is where you left it.")],
  [t("What are we playing?"), t("An old favorite, a new release, or something made for you.")],
  [t("Press play"), t("The rest takes care of itself.")],
  [t("Turn it up"), t("The neighbors have good taste too.")],
  [t("Headphones on"), t("The world can wait for one album.")],
  [t("Drop the needle"), t("Side A is a good place to start.")],
  [t("Your stage"), t("You choose the first song.")],
  [t("One more song"), t("It is never only one.")],
  [t("Back for an encore"), t("The crowd asked for you.")],
  [t("All ears"), t("Pick something, and listen closely.")],
  [t("Hello, listener"), t("There is music here you have not heard in a while.")],
  [t("Take it from the top"), t("Or start in the middle. Nobody checks.")],
  [t("Now, where were we?"), t("Go on with a favorite, or try something new.")],
  [t("Sound check"), t("One, two. One, two. Sounds good.")],
  [t("Follow the rhythm"), t("It knows the way.")],
  [t("Play it again"), t("Some songs earn it.")],
  [t("The band is ready"), t("They only need a sign from you.")],
  [t("Mind the volume"), t("Or do not. We will not tell.")],
];
const byPeriod = (): Record<Period, Line[]> => ({
  morning: [
    [t("Good morning"), t("A familiar favorite, a new release, or something made for you.")],
    [t("Rise and shine"), t("Start slow, or start loud.")],
    [t("Coffee first"), t("Then a good song. Or both at once.")],
    [t("A fresh start"), t("The first song sets the tone for the day.")],
    [t("Up already?"), t("Then the day can use a soundtrack.")],
    [t("Morning has broken"), t("Mend it with music.")],
  ],
  afternoon: [
    [t("Good afternoon"), t("A familiar favorite, a new release, or something made for you.")],
    [t("Halfway there"), t("A good album carries you through the rest.")],
    [t("Time for a break"), t("Three minutes and thirty seconds will do.")],
    [t("Afternoon delight"), t("Something bright for the middle of the day.")],
    [t("Keep it going"), t("The right song makes an hour short.")],
    [t("Beat the slump"), t("Pick something with a pulse.")],
  ],
  evening: [
    [t("Good evening"), t("A familiar favorite, a new release, or something made for you.")],
    [t("Time to unwind"), t("Lean back, and let an album play to the end.")],
    [t("The night is young"), t("Your queue is too.")],
    [t("Lights down, sound up"), t("The best seat in the house is yours.")],
    [t("Dinner music?"), t("Or the kind you dance to in the kitchen.")],
    [t("Day is done"), t("What comes next has a melody.")],
  ],
  night: [
    [t("Still up?"), t("So is the music.")],
    [t("Good night, or not yet"), t("One quiet album before bed.")],
    [t("Night owl"), t("The best songs come out after dark.")],
    [t("After hours"), t("Keep it low, or find the headphones.")],
    [t("Can't sleep?"), t("Something soft may help. Something loud will not.")],
    [t("The small hours"), t("Made for slow songs and long albums.")],
  ],
});
/** Sunday first, as `Date.getDay` counts. */
const byDay = (): Line[][] => [
  [[t("Slow Sunday"), t("No hurry. Play the long version.")], [
    t("Sunday session"),
    t("A whole album, start to finish."),
  ]],
  [[t("Monday, again"), t("It goes faster with a good beat.")], [
    t("New week, new music"),
    t("Try something you have not played yet."),
  ]],
  [[t("Tuesday tunes"), t("The week has found its rhythm.")]],
  [[t("Midweek mix"), t("Halfway to the weekend.")]],
  [[t("Throwback Thursday"), t("Dig out something from way back.")]],
  [[t("It's Friday"), t("You know what to do.")], [
    t("Weekend, almost"),
    t("Start the playlist early."),
  ]],
  [[t("Saturday sounds"), t("All day, and as loud as you like.")], [
    t("Saturday night fever"),
    t("The dance floor is wherever you are."),
  ]],
];
const nights = () => [t("Saturday night fever")];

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
    ...always(),
    // The hour counts twice, so that the greeting often fits the time of day.
    ...byPeriod()[periodOf(now)],
    ...byPeriod()[periodOf(now)],
    ...byDay()[now.getDay()].filter(([title]) => late || !nights().includes(title)),
  ];
}

let last = "";
const moment = (now: Date) => {
  const day = { weekday: weekday(now.getDay()) };
  const period = periodOf(now);
  if (period === "morning") return t("{weekday} morning", day);
  if (period === "afternoon") return t("{weekday} afternoon", day);
  if (period === "evening") return t("{weekday} evening", day);
  return t("{weekday} night", day);
};

/** A greeting for now, and never the same twice in a row. */
export function greet(now = new Date(), random = Math.random) {
  const lines = greetings(now).filter(([title]) => title !== last);
  const [title, text] = lines[Math.floor(random() * lines.length)];
  last = title;
  return { title, text, when: moment(now) };
}

// Dates and times of day in the chosen language. The desktop runtime knows only some languages, so
// the names and the order of the parts are texts like all others.
import { localeSettings, untracked } from "nsh";
import { later, said, t, tx } from ".";

const months = [
  later("January", "month alone"),
  later("February", "month alone"),
  later("March", "month alone"),
  later("April", "month alone"),
  later("May", "month alone"),
  later("June", "month alone"),
  later("July", "month alone"),
  later("August", "month alone"),
  later("September", "month alone"),
  later("October", "month alone"),
  later("November", "month alone"),
  later("December", "month alone"),
];
// "19 декабря": many languages change the month beside a day.
const dayMonths = [
  later("January", "month beside a day"),
  later("February", "month beside a day"),
  later("March", "month beside a day"),
  later("April", "month beside a day"),
  later("May", "month beside a day"),
  later("June", "month beside a day"),
  later("July", "month beside a day"),
  later("August", "month beside a day"),
  later("September", "month beside a day"),
  later("October", "month beside a day"),
  later("November", "month beside a day"),
  later("December", "month beside a day"),
];
const shortMonths = [
  later("Jan", "short month"),
  later("Feb", "short month"),
  later("Mar", "short month"),
  later("Apr", "short month"),
  later("May", "short month"),
  later("Jun", "short month"),
  later("Jul", "short month"),
  later("Aug", "short month"),
  later("Sep", "short month"),
  later("Oct", "short month"),
  later("Nov", "short month"),
  later("Dec", "short month"),
];
const weekdays = [
  later("Sunday"),
  later("Monday"),
  later("Tuesday"),
  later("Wednesday"),
  later("Thursday"),
  later("Friday"),
  later("Saturday"),
];
const shortWeekdays = [
  later("Sun", "short weekday"),
  later("Mon", "short weekday"),
  later("Tue", "short weekday"),
  later("Wed", "short weekday"),
  later("Thu", "short weekday"),
  later("Fri", "short weekday"),
  later("Sat", "short weekday"),
];

/** "December", from 0 for January. */
export const month = (n: number) => said(months[n]) ?? "";
/** "Dec", from 0 for January. */
export const shortMonth = (n: number) => said(shortMonths[n]) ?? "";
/** "Sunday", from 0 for Sunday. */
export const weekday = (n: number) => said(weekdays[n]) ?? "";
/** "Sun", from 0 for Sunday. */
export const shortWeekday = (n: number) => said(shortWeekdays[n]) ?? "";

/** "December 2026", with the month from 0. */
export const monthYear = (n: number, year: number) =>
  tx("December 2026", "{month} {year}", { month: month(n), year });
/** "December 22", with the month from 0. */
export const monthDay = (n: number, day: number) =>
  tx("December 22", "{month} {day}", { month: said(dayMonths[n]) ?? "", day });
/** "December 22, 2026", with the month from 0. */
export const fullDate = (year: number, n: number, day: number) =>
  tx("December 22, 2026", "{month} {day}, {year}", { month: said(dayMonths[n]) ?? "", day, year });
/** "Dec 22, 2026", with the month from 0. */
export const shortDay = (year: number, n: number, day: number) =>
  tx("Dec 22, 2026", "{month} {day}, {year}", { month: shortMonth(n), day, year });
/** "Dec 22, 21:52". */
export const dayAndTime = (at: Date, time: string) =>
  tx("Dec 22, 21:52", "{month} {day}, {time}", {
    month: shortMonth(at.getMonth()),
    day: at.getDate(),
    time,
  });
const weekdayParts = (at: Date) => ({
  weekday: weekday(at.getDay()),
  month: said(dayMonths[at.getMonth()]) ?? "",
  day: at.getDate(),
});
/** "Tuesday, December 22", and "Tuesday, December 22, 2025" with the year. */
export const weekdayDate = (at: Date, withYear = false) =>
  withYear
    ? tx("Tuesday, December 22, 2026", "{weekday}, {month} {day}, {year}", {
      ...weekdayParts(at),
      year: at.getFullYear(),
    })
    : tx("Tuesday, December 22", "{weekday}, {month} {day}", weekdayParts(at));
/** "Tue, Dec 22". */
export const weekdayShort = (at: Date) =>
  tx("Tue, Dec 22", "{weekday}, {month} {day}", {
    weekday: shortWeekday(at.getDay()),
    month: shortMonth(at.getMonth()),
    day: at.getDate(),
  });
/** "Tuesday 22 December", and "Tuesday 22 December 2025" with the year. */
export const weekdayDay = (at: Date, withYear = false) =>
  withYear
    ? tx("Tuesday 22 December 2026", "{weekday} {day} {month} {year}", {
      ...weekdayParts(at),
      year: at.getFullYear(),
    })
    : tx("Tuesday 22 December", "{weekday} {day} {month}", weekdayParts(at));

const two = (n: number) => String(n).padStart(2, "0");
/** "09:52 PM" or "21:52", as the system counts the hours. With seconds "9:52:04 PM". */
export function clockTime(at: Date, seconds = false) {
  const hour = at.getHours();
  const rest = ":" + two(at.getMinutes()) + (seconds ? ":" + two(at.getSeconds()) : "");
  if (!/^h1/.test(untracked(localeSettings).hourCycle)) return two(hour) + rest;
  const twelve = hour % 12 || 12;
  const time = (seconds ? String(twelve) : two(twelve)) + rest;
  return hour < 12 ? t("{time} AM", { time }) : t("{time} PM", { time });
}

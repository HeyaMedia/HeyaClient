// The usual short name of a country, where the directory gives the official one.

/** Code, the usual name, the directory's official name. */
const official: [string, string, string][] = [
  ["AE", "United Arab Emirates", "United Arab Emirates"],
  ["BN", "Brunei", "Brunei Darussalam"],
  ["BO", "Bolivia", "Plurinational State of Bolivia"],
  ["CC", "Cocos Islands", "Cocos Keeling Islands"],
  ["CD", "DR Congo", "Democratic Republic of The Congo"],
  ["FK", "Falkland Islands", "Falkland Islands Malvinas"],
  ["GB", "United Kingdom", "United Kingdom of Great Britain and Northern Ireland"],
  ["IR", "Iran", "Islamic Republic of Iran"],
  ["KP", "North Korea", "Democratic Peoples Republic of Korea"],
  ["KR", "South Korea", "Republic of Korea"],
  ["LA", "Laos", "Lao Peoples Democratic Republic"],
  ["MD", "Moldova", "Republic of Moldova"],
  ["MK", "North Macedonia", "Republic of North Macedonia"],
  ["PS", "Palestine", "State of Palestine"],
  ["RU", "Russia", "Russian Federation"],
  ["SH", "Saint Helena", "Ascension and Tristan Da Cunha Saint Helena"],
  ["SX", "Sint Maarten", "Dutch Part Sint Maarten"],
  ["SY", "Syria", "Syrian Arab Republic"],
  ["TW", "Taiwan", "Taiwan, Republic of China"],
  ["TZ", "Tanzania", "United Republic of Tanzania"],
  ["US", "United States", "United States of America"],
  ["VE", "Venezuela", "Bolivarian Republic of Venezuela"],
  ["VN", "Vietnam", "Viet Nam"],
];
const byCode = new Map(official.map(([code, usual, long]) => [code, { usual, long }]));
const byName = new Map(official.map(([, usual, long]) => [long, usual]));

/** The name to show, by the country's code, else by the name itself. */
export const usualCountry = (name: string, code?: string | null) =>
  byCode.get(code?.toUpperCase() ?? "")?.usual ?? byName.get(name) ?? name;

/** The official name too, so that a search finds either. */
export const officialCountry = (code: string) => byCode.get(code.toUpperCase())?.long ?? "";

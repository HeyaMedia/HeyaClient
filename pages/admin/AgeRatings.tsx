// Administration › Metadata: the country whose age ratings films and shows carry.
import { Text, View } from "nsh";
import { type } from "../../theme";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { changes } from "./changes";
import { outcome, Part, Pending, Pick } from "./parts";

/** Countries with age ratings of their own at the metadata sources. */
const countries: Record<string, string> = {
  AU: "Australia",
  BR: "Brazil",
  BG: "Bulgaria",
  CA: "Canada",
  DK: "Denmark",
  FI: "Finland",
  FR: "France",
  DE: "Germany",
  GR: "Greece",
  HK: "Hong Kong",
  HU: "Hungary",
  IN: "India",
  ID: "Indonesia",
  IE: "Ireland",
  IT: "Italy",
  JP: "Japan",
  LT: "Lithuania",
  LU: "Luxembourg",
  MY: "Malaysia",
  MX: "Mexico",
  NL: "Netherlands",
  NZ: "New Zealand",
  NO: "Norway",
  PH: "Philippines",
  PT: "Portugal",
  RU: "Russia",
  SG: "Singapore",
  SK: "Slovakia",
  ZA: "South Africa",
  KR: "South Korea",
  ES: "Spain",
  SE: "Sweden",
  TW: "Taiwan",
  TH: "Thailand",
  TR: "Türkiye",
  GB: "United Kingdom",
  US: "United States",
  VN: "Vietnam",
};

export function AgeRatings() {
  const say = outcome();
  const state = live(admin.ageRatings);
  const change = changes(say, () => state.refresh());
  return (
    <Part id="age-ratings" title="Age ratings">
      {say.view("age-ratings-outcome")}
      <Pending live={state} id="age-ratings" what="the age rating country" />
      {state.data()
        ? (
          <View style={{ gap: 10, alignItems: "flex-start" }}>
            <Pick
              id="age-rating-country"
              label="Country"
              value={state.data()!.country}
              items={Object.entries(countries).map(([id, label]) => ({ id, label }))}
              choose={(country) =>
                void change.run("country", async () => {
                  await admin.setAgeRatings(country);
                  return "Titles now show the age ratings of " + countries[country] + ".";
                })}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              A title without a rating from this country shows its US rating.
            </Text>
          </View>
        )
        : null}
    </Part>
  );
}

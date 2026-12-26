// Administration › Metadata: the country whose age ratings films and shows carry.
import { Text, View } from "nsh";
import { later, said, t } from "../../i18n";
import { type } from "../../theme";
import * as admin from "../../api/admin";
import { live } from "../../api/live";
import { changes } from "./changes";
import { outcome, Part, Pending, Pick } from "./parts";

/** Countries with age ratings of their own at the metadata sources. */
const countries: Record<string, string> = {
  AU: later("Australia"),
  BR: later("Brazil"),
  BG: later("Bulgaria"),
  CA: later("Canada"),
  DK: later("Denmark"),
  FI: later("Finland"),
  FR: later("France"),
  DE: later("Germany"),
  GR: later("Greece"),
  HK: later("Hong Kong"),
  HU: later("Hungary"),
  IN: later("India"),
  ID: later("Indonesia"),
  IE: later("Ireland"),
  IT: later("Italy"),
  JP: later("Japan"),
  LT: later("Lithuania"),
  LU: later("Luxembourg"),
  MY: later("Malaysia"),
  MX: later("Mexico"),
  NL: later("Netherlands"),
  NZ: later("New Zealand"),
  NO: later("Norway"),
  PH: later("Philippines"),
  PT: later("Portugal"),
  RU: later("Russia"),
  SG: later("Singapore"),
  SK: later("Slovakia"),
  ZA: later("South Africa"),
  KR: later("South Korea"),
  ES: later("Spain"),
  SE: later("Sweden"),
  TW: later("Taiwan"),
  TH: later("Thailand"),
  TR: "Türkiye",
  GB: later("United Kingdom"),
  US: later("United States"),
  VN: later("Vietnam"),
};

export function AgeRatings() {
  const say = outcome();
  const state = live(admin.ageRatings);
  const change = changes(say, () => state.refresh());
  return (
    <Part id="age-ratings" title={t("Age ratings")}>
      {say.view("age-ratings-outcome")}
      <Pending live={state} id="age-ratings" what={t("the age rating country")} />
      {state.data()
        ? (
          <View style={{ gap: 10, alignItems: "flex-start" }}>
            <Pick
              id="age-rating-country"
              label={t("Country")}
              value={state.data()!.country}
              items={Object.entries(countries).map(([id, label]) => ({ id, label }))}
              choose={(country) =>
                void change.run("country", async () => {
                  await admin.setAgeRatings(country);
                  return t("Titles now show the age ratings of {countries}.", {
                    countries: said(countries[country]),
                  });
                })}
            />
            <Text style={[type.meta, { fontSize: 12, lineHeight: 18 }]}>
              {t("A title without a rating from this country shows its US rating.")}
            </Text>
          </View>
        )
        : null}
    </Part>
  );
}

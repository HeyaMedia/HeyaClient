// The town whose weather the radio host may mention. The server looks for it, so this device tells
// nobody else what was typed. Heya never guesses a place.
import { effect, signal, Text, View } from "nsh";
import { shownLanguage, t } from "../../i18n";
import { failure } from "../../api/client";
import { findPlaces, type Place } from "../../api/radioHost";
import { Button } from "../../components/Controls";
import { LinkChip } from "../../components/Details";
import { row, type } from "../../theme";
import { Field } from "../admin/parts";
import { divided, Label } from "./controls";

const whole = (place: Place) =>
  [...new Set([place.name, place.region, place.country].filter(Boolean))].join(", ");

export function WeatherTown(p: { place: Place | null; choose: (id: string | null) => void }) {
  const words = signal("");
  const found = signal<Place[] | undefined>(undefined);
  const problem = signal("");
  effect(() => {
    const q = words().trim();
    found.set(undefined);
    problem.set("");
    if (q.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(() => {
      findPlaces(q, shownLanguage(), stop.signal).then(
        (all) => !stop.signal.aborted && found.set(all),
        (e) => !stop.signal.aborted && problem.set(failure(e).message),
      );
    }, 350);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  });
  return (
    <View style={[divided, { paddingHorizontal: 18, paddingVertical: 16, gap: 12 }]}>
      <Label
        name={t("Town for the weather")}
        description={t(
          "The host then mentions the weather now and then. What you type here goes to Open-Meteo. The AI provider gets the name of the town and its weather.",
        )}
      />
      {p.place
        ? (
          <View style={[row, { gap: 12, flexWrap: "wrap" }]}>
            <Text testID="weather-town" style={[type.label, { flexShrink: 1 }]}>
              {whole(p.place)}
            </Text>
            <Button
              small
              id="weather-town-remove"
              label={t("Remove")}
              about={p.place.name}
              press={() => {
                words.set("");
                p.choose(null);
              }}
            />
          </View>
        )
        : (
          <View style={{ gap: 8 }}>
            <Field
              id="weather-town-find"
              label={t("Town")}
              value={words()}
              change={(value) => words.set(value)}
              error={problem()}
            />
            <Each of={found() ?? []} key={(one) => one.id}>
              {(one) => (
                <View style={[row, { gap: 12, minHeight: 44 }]}>
                  <Text style={[type.label, { flex: 1 }]}>{whole(one())}</Text>
                  <Button
                    small
                    id={"weather-town-" + one().id}
                    label={t("Choose")}
                    about={whole(one())}
                    press={() => p.choose(one().id)}
                  />
                </View>
              )}
            </Each>
            {found()?.length === 0
              ? <Text style={type.meta}>{t("No town with this name was found.")}</Text>
              : null}
          </View>
        )}
      {/* The terms of the source ask for both. */}
      <View style={[row, { gap: 8, flexWrap: "wrap" }]}>
        <LinkChip name={t("Weather data by Open-Meteo.com")} url="https://open-meteo.com/" />
        <LinkChip name="CC BY 4.0" url="https://creativecommons.org/licenses/by/4.0/" />
      </View>
    </View>
  );
}

// The part of a smart playlist that draws its songs from several sources and
// changes them on chosen days.
import { Text, View } from "nsh";
import { capitals, later, plural, said, t } from "../i18n";
import { shortWeekday, weekday } from "../i18n/dates";
import type { SmartRules } from "../api/smart";
import { center, ink, raised, rounding, row, type } from "../theme";
import { Circle, Tap } from "./Controls";
import { Segments } from "../pages/settings/controls";

export type SongMix = NonNullable<SmartRules["mix"]>;
type Source = keyof SongMix["shares"];

const sources: { id: Source; label: string; text: string }[] = [
  {
    id: "favorites",
    label: later("Favorites"),
    text: later("You love them, gave them a thumbs up or played them five times"),
  },
  {
    id: "not_heard_lately",
    label: later("Not heard for a while"),
    text: later("You played them before, but not in the last 60 days"),
  },
  {
    id: "near_taste",
    label: later("New to you, close to your taste"),
    text: later("Never played, and they sound like what you play"),
  },
  {
    id: "never_played",
    label: later("Never played"),
    text: later("Any song you have not played yet"),
  },
  {
    id: "new_in_library",
    label: later("New in the library"),
    text: later("Added in the last 60 days"),
  },
];
/** What a new one starts with: every Monday, mostly what the listener likes. */
export const freshMix = (): SongMix => ({
  shares: {
    favorites: 40,
    not_heard_lately: 30,
    near_taste: 30,
    never_played: 0,
    new_in_library: 0,
  },
  days: [1],
});
const shareOf = (mix: SongMix, id: Source) => mix.shares[id] ?? 0;
const sum = (mix: SongMix) => sources.reduce((all, { id }) => all + shareOf(mix, id), 0);
/** The server needs a source and a day. */
export const mixReady = (mix: SongMix) => sum(mix) > 0 && mix.days.length > 0;

export function MixRules(p: {
  mix?: SongMix;
  /** How many songs the playlist holds. */
  limit: number;
  change: (mix?: SongMix) => void;
}) {
  const mix = () => p.mix ?? freshMix();
  const names = () => [t("All that match"), t("A mix that changes")];
  const share = (id: Source, by: number) => {
    const now = mix();
    const next = Math.max(0, Math.min(100, shareOf(now, id) + by));
    p.change({ ...now, shares: { ...now.shares, [id]: next } });
  };
  const day = (n: number) => {
    const now = mix();
    const days = now.days.includes(n)
      ? now.days.filter((one) => one !== n)
      : [...now.days, n].sort((a, b) => a - b);
    p.change({ ...now, days });
  };
  return (
    <View style={{ gap: 14 }}>
      <Segments
        id="smart-mix"
        name={t("What it holds")}
        options={names()}
        value={names()[p.mix ? 1 : 0]!}
        choose={(name) => p.change(name === names()[1] ? mix() : undefined)}
      />
      {p.mix
        ? (
          <View
            testID="smart-shares"
            style={{
              gap: 6,
              padding: 16,
              ...rounding.card,
              borderWidth: 1,
              borderColor: ink.rule,
            }}
          >
            <Text style={type.meta}>
              {t(
                "Heya draws the songs from these sources and keeps them until the next day you choose. Rules are optional, and say which songs may take part.",
              )}
            </Text>
            <Each of={sources} key={(source) => source.id}>
              {(source) => {
                const now = () => shareOf(mix(), source().id);
                const songs = () => Math.round(p.limit * now() / (sum(mix()) || 1));
                return (
                  <View style={[row, { gap: 10, minHeight: 50 }]}>
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Text style={[type.label, { color: now() ? ink.text : ink.muted }]}>
                        {said(source().label)}
                      </Text>
                      <Text style={[type.meta, { fontSize: 12 }]}>{said(source().text)}</Text>
                    </View>
                    <Circle
                      size={32}
                      id={"share-less-" + source().id}
                      icon="minus"
                      label={t("Fewer: {source}", { source: said(source().label) })}
                      disabled={!now()}
                      press={() => share(source().id, -10)}
                    />
                    <Text
                      testID={"share-" + source().id}
                      style={[type.meta, { width: 124, textAlign: "center", numberOfLines: 1 }]}
                    >
                      {now() ? plural(songs(), "about {n} song", "about {n} songs") : t("None")}
                    </Text>
                    <Circle
                      size={32}
                      id={"share-more-" + source().id}
                      icon="plus"
                      label={t("More: {source}", { source: said(source().label) })}
                      disabled={now() >= 100}
                      press={() => share(source().id, 10)}
                    />
                  </View>
                );
              }}
            </Each>
            <Text style={[type.mono, { marginTop: 8 }]}>{capitals(t("New songs on"))}</Text>
            <View style={[row, { gap: 6, flexWrap: "wrap" }]}>
              <Each of={[1, 2, 3, 4, 5, 6, 7]}>
                {(n) => {
                  const on = () => mix().days.includes(n());
                  return (
                    <Tap
                      id={"mix-day-" + n()}
                      label={weekday(n() % 7)}
                      selected={on()}
                      press={() => day(n())}
                      style={[center, {
                        minWidth: 46,
                        height: 36,
                        paddingHorizontal: 10,
                        ...rounding.button,
                        backgroundColor: on() ? ink.primary : ink.glass,
                        ...raised(),
                      }]}
                    >
                      <Text style={[type.label, { color: on() ? ink.onPrimary : ink.secondary }]}>
                        {shortWeekday(n() % 7)}
                      </Text>
                    </Tap>
                  );
                }}
              </Each>
            </View>
            {mixReady(mix()) ? null : (
              <Text style={[type.meta, { color: ink.fair }]}>
                {mix().days.length
                  ? t("Choose at least one source.")
                  : t("Choose at least one day.")}
              </Text>
            )}
          </View>
        )
        : null}
    </View>
  );
}

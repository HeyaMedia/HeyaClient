// The tools of a library on a phone: one row. What to show and in which order open as sheets,
// and what is needed less often stands behind the dots.
import { type JSX, signal, Text, View } from "nsh";
import { plural, t } from "../i18n";
import { center, ink, radius, raised, row, type } from "../theme";
import { Circle, Tap } from "./Controls";
import { Icon, type SymbolName } from "./Icon";
import type { MenuChoice } from "./Menu";
import { PhoneChoices } from "./PhoneMenu";

export interface PhoneTool {
  id: string;
  /** What the sheet is called. */
  title: string;
  /** What the button says: the present choice. */
  label: string;
  icon: SymbolName;
  /** Something else than usual is chosen. */
  active?: boolean;
  items: () => MenuChoice[];
  choose: (id: string) => void;
}

export function PhoneLibraryBar(p: {
  tools: PhoneTool[];
  more: MenuChoice[];
  chooseMore: (id: string) => void;
  count?: number;
  play?: () => void;
  shuffle?: () => void;
}): JSX.Element {
  const open = signal<string | null>(null);
  const shown = () => p.tools.find((tool) => tool.id === open());
  // Shuffle stands behind the dots, so that the names of the choices fit at 360 points.
  const more = (): MenuChoice[] => [
    ...(p.shuffle
      ? [{ id: "library-shuffle", label: t("Shuffle library"), icon: "shuffle" as const }]
      : []),
    ...p.more,
  ];
  return (
    <View style={{ gap: 10 }}>
      {p.count === undefined
        ? null
        : (
          <Text testID="library-count" style={[type.mono, { numberOfLines: 1 }]}>
            {plural(p.count, "{n} results", "{n} results")}
          </Text>
        )}
      <View testID="library-query-row" style={[row, { gap: 8 }]}>
        <Each of={p.tools} key={(tool) => tool.id}>
          {(tool) => (
            <Tap
              id={tool().id}
              label={tool().title}
              about={tool().label}
              press={() => open.set(tool().id)}
              style={[row, center, {
                gap: 8,
                height: 44,
                flexShrink: 1,
                minWidth: 44,
                paddingHorizontal: 14,
                borderRadius: radius.round,
                backgroundColor: tool().active ? ink.selected : ink.glass,
                ...raised(),
              }]}
            >
              <Icon
                name={tool().icon}
                size={16}
                color={tool().active ? ink.accent : ink.secondary}
              />
              <Text
                style={[type.label, {
                  fontSize: 14,
                  flexShrink: 1,
                  numberOfLines: 1,
                  color: tool().active ? ink.accent : ink.text,
                }]}
              >
                {tool().label}
              </Text>
            </Tap>
          )}
        </Each>
        <View style={{ flex: 1 }} />
        {p.play
          ? (
            <Circle
              id="library-play"
              label={t("Play library")}
              icon="play"
              size={17}
              filled
              press={p.play}
            />
          )
          : null}
        {more().length
          ? (
            <Circle
              id="library-more"
              label={t("More library actions")}
              icon="more"
              size={18}
              press={() => open.set("more")}
            />
          )
          : null}
        {open() === "more"
          ? (
            <PhoneChoices
              title={t("More library actions")}
              items={more()}
              choose={(id) => id === "library-shuffle" ? p.shuffle?.() : p.chooseMore(id)}
              close={() => open.set(null)}
            />
          )
          : shown()
          ? (
            <PhoneChoices
              title={shown()!.title}
              items={shown()!.items()}
              choose={shown()!.choose}
              close={() => open.set(null)}
            />
          )
          : null}
      </View>
    </View>
  );
}

// The lyrics menu: Romaji and translation, each shown only where a song can have it.
// Both are off until chosen and are kept with the account's settings.
import { locale, View } from "nsh";
import { Icon } from "../../components/Icon";
import { MenuButton, type MenuChoice } from "../../components/Menu";
import { lyricsRomaji, lyricsTranslation } from "../../store";
import { center, ink, radius } from "../../theme";
import type { Sheet } from "./model";

/** The language a translation is asked in: the client's. */
export const listenerLanguage = () => locale().split(/[-_]/)[0].toLowerCase() || "en";

/** Kana marks Japanese apart from Chinese, which gets no Romaji. */
export const hasRomaji = (sheet: Sheet) =>
  sheet.language === "ja" && sheet.lines.some((line) => /[\u3040-\u30ff]/.test(line.text));

export const hasTranslation = (sheet: Sheet) =>
  !!sheet.language && sheet.language !== listenerLanguage() &&
  (sheet.translates || sheet.lines.some((line) => line.translation));

export function Options(p: { sheet: Sheet }) {
  const items = (): MenuChoice[] => [
    ...(hasRomaji(p.sheet) ? [{ id: "romaji", label: "Romaji", checked: lyricsRomaji() }] : []),
    ...(hasTranslation(p.sheet)
      ? [{ id: "translation", label: "Translation", checked: lyricsTranslation() }]
      : []),
  ];
  return (
    <View>
      {items().length
        ? (
          <MenuButton
            testID="lyrics-options"
            accessibilityLabel="Lyrics options"
            items={items()}
            several
            onSelect={(e) => {
              const chosen = e.id === "romaji" ? lyricsRomaji : lyricsTranslation;
              chosen.update((on) => !on);
            }}
            style={[center, { width: 28, height: 28, borderRadius: radius.button }]}
            hoverStyle={{ backgroundColor: ink.hover }}
          >
            <Icon name="more" size={14} color={ink.secondary} />
          </MenuButton>
        )
        : null}
    </View>
  );
}

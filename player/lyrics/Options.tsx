// The lyrics menu: Romaji and translation, each shown only where a song can have it.
// Both are off until chosen and are kept with the account's settings.
import { View } from "nsh";
import { t } from "../../i18n";
import { Icon } from "../../components/Icon";
import { MenuButton, type MenuChoice } from "../../components/Menu";
import { lyricsRomaji, lyricsTranslation } from "../../store";
import { center, eases, ink, rounding } from "../../theme";
import { languageName, listenerLanguage, originalLanguage } from "./language";
import type { Sheet } from "./model";
import type { LocalState } from "./translate";

/** Kana marks Japanese apart from Chinese, which gets no Romaji. */
export const hasRomaji = (sheet: Sheet) =>
  sheet.language === "ja" && sheet.lines.some((line) => /[\u3040-\u30ff]/.test(line.text));

/** A translation comes with the lyrics, or the server or this Mac can make one. */
export const hasTranslation = (sheet: Sheet, local: LocalState = "none") => {
  const language = originalLanguage(sheet);
  return !!language && language !== listenerLanguage() &&
    (local === "installed" || sheet.translates || sheet.lines.some((line) => line.translation));
};

export function Options(p: {
  sheet: Sheet;
  local: LocalState;
  other: () => void;
  wrong: () => void;
  restore: () => void;
  download: () => void;
  opened: () => void;
}) {
  const switches = (): MenuChoice[] => [
    ...(hasRomaji(p.sheet) ? [{ id: "romaji", label: t("Romaji"), checked: lyricsRomaji() }] : []),
    ...(hasTranslation(p.sheet, p.local)
      ? [{ id: "translation", label: t("Translation"), checked: lyricsTranslation() }]
      : []),
    // The system can translate once it has the language; offer to get it.
    ...(p.local === "download" && !hasTranslation(p.sheet)
      ? [{
        id: "translation-download",
        label: t("Download {sheet} for translation…", {
          sheet: languageName(originalLanguage(p.sheet)),
        }),
      }]
      : []),
  ];
  const items = (): MenuChoice[] => [
    ...switches(),
    { id: "other", label: t("Other lyrics…"), divided: switches().length > 0 },
    ...(p.sheet.source ? [{ id: "wrong", label: t("Wrong lyrics") }] : []),
    ...(p.sheet.hidden ? [{ id: "restore", label: t("Show hidden lyrics again") }] : []),
  ];
  return (
    <View>
      <MenuButton
        testID="lyrics-options"
        accessibilityLabel={t("Lyrics options")}
        items={items()}
        several
        opened={p.opened}
        onSelect={(e) => {
          if (e.id === "other") return p.other();
          if (e.id === "wrong") return p.wrong();
          if (e.id === "restore") return p.restore();
          if (e.id === "translation-download") return p.download();
          const chosen = e.id === "romaji" ? lyricsRomaji : lyricsTranslation;
          chosen.update((on) => !on);
        }}
        style={[eases(), center, { width: 28, height: 28, ...rounding.button }]}
        hoverStyle={{ backgroundColor: ink.hover }}
      >
        <Icon name="more" size={14} color={ink.secondary} />
      </MenuButton>
    </View>
  );
}

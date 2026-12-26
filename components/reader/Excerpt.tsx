import { signal, Text, View } from "nsh";
import { capitals, t } from "../../i18n";
import type { Book } from "../../model";
import { curve, gap, ink, row, type } from "../../theme";
import { Button } from "../Controls";
import { Page } from "../Layout";
import { Retry } from "../Retry";

/**
 * A book's excerpt as plain text with a text size: the reader for books
 * without a file, and the fallback where the book's file cannot show.
 */
export function Excerpt(p: { book: Book; notice?: string; retry?: () => void }) {
  const size = signal(20);
  return (
    <Page id="excerpt">
      <View
        style={{ alignSelf: "center", width: "100%", maxWidth: 685, gap: 24, paddingVertical: 20 }}
      >
        <View style={[row, { gap: gap() }]}>
          <Text style={[type.eyebrow, { flex: 1 }]}>
            {p.book.serverFile ? capitals(t("Book")) : capitals(t("Excerpt"))}
          </Text>
          <Button
            label={t("Smaller")}
            small
            disabled={size() <= 16}
            press={() => size.update((n) => n - 2)}
          />
          <Button
            label={t("Larger")}
            small
            disabled={size() >= 32}
            press={() => size.update((n) => n + 2)}
          />
        </View>
        {p.notice
          ? (
            <View
              testID="reader-notice"
              style={[row, {
                gap: 14,
                padding: 14,
                borderRadius: 10,
                borderCurve: curve(),
                backgroundColor: ink.surface,
                flexWrap: "wrap",
              }]}
            >
              <Text style={[type.body, { flex: 1, minWidth: 220, color: ink.text }]}>
                {p.notice}
              </Text>
              {p.retry ? <Retry small label={t("Try again")} press={() => p.retry?.()} /> : null}
            </View>
          )
          : null}
        <Text style={type.page}>{p.book.title}</Text>
        <Text style={type.meta}>{p.book.author}</Text>
        <Text style={{ fontSize: size(), lineHeight: Math.round(size() * 1.66), color: ink.text }}>
          {p.book.excerpt}
        </Text>
      </View>
    </Page>
  );
}

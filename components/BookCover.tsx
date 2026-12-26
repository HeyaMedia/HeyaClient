import { computed, signal, Text, View } from "nsh";
import { ArtView } from "./Controls";
import { Icon } from "./Icon";
import type { Art } from "../model";
import { bookFonts, center, curve, fill, ink, row, type } from "../theme";

// A typographic jacket for books and recordings without a scanned cover.
// Use the same cloth color on a book and its audiobook.
export function BookCover(
  p: { title: string; author: string; cover?: Art; square?: boolean; radius?: number },
) {
  const width = signal(148);
  const cloth = computed(() => {
    let n = 0;
    for (const c of p.title) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    return ink.bookCloth[n % ink.bookCloth.length];
  });
  const titleSize = () =>
    Math.max(10, Math.min(32, width() * (p.square || p.title.length > 20 ? 0.116 : 0.146)));
  const foil = () => Math.max(8, Math.min(13, width() * 0.066));
  return (
    <>
      {p.cover ? <ArtView src={p.cover} radius={p.radius} fallback={p.title} /> : (
        <View
          onLayout={(e) => width.set(e.bounds.size.width)}
          style={[
            fill,
            center,
            {
              overflow: "hidden",
              borderRadius: p.radius ?? 0,
              borderCurve: curve(),
              backgroundImage: cloth(),
              paddingHorizontal: width() * 0.09,
              paddingTop: p.square ? 24 : 0,
              gap: width() * 0.07,
            },
          ]}
        >
          <View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              bottom: 0,
              width: "6%",
              backgroundImage: ink.bookSpine,
            }}
          />
          <View
            style={[
              fill,
              {
                margin: width() * 0.048,
                marginLeft: width() * 0.078,
                borderWidth: 1,
                borderColor: ink.track,
              },
            ]}
          />
          {!p.square && width() > 95
            ? (
              <View style={[row, center, { gap: 8 }]}>
                <View style={{ width: width() * 0.12, height: 1, backgroundColor: ink.bookFoil }} />
                <Icon name="book" size={foil() * 1.5} color={ink.bookFoil} />
                <View style={{ width: width() * 0.12, height: 1, backgroundColor: ink.bookFoil }} />
              </View>
            )
            : null}
          <Text
            style={{
              textAlign: "center",
              fontFamily: bookFonts.serif,
              fontSize: titleSize(),
              fontWeight: "600",
              color: ink.onArt,
              numberOfLines: p.square ? 3 : 5,
            }}
          >
            {p.title}
          </Text>
          {p.author && width() > 95
            ? (
              <Text
                style={[
                  type.eyebrow,
                  {
                    textAlign: "center",
                    fontSize: foil(),
                    letterSpacing: 1,
                    numberOfLines: 2,
                    color: ink.bookFoil,
                  },
                ]}
              >
                {p.author.toUpperCase()}
              </Text>
            )
            : null}
        </View>
      )}
    </>
  );
}

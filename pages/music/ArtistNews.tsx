// What the papers write about an artist: the title, the paper and the day, never the text itself.
import { cleanup, computed, openUrl, signal, Text, untracked, View } from "nsh";
import { request, sessionVersion } from "../../api/client";
import { readPending } from "../../api/pending";
import { Button, Tap } from "../../components/Controls";
import { Section } from "../../components/Details";
import { Icon } from "../../components/Icon";
import { t } from "../../i18n";
import { shortDay } from "../../i18n/dates";
import { ink, rounding, row, type } from "../../theme";

type Story = {
  title: string;
  url: string;
  published_at: string;
  paper: string;
  paper_url?: string | null;
};
// The generated types do not know this route yet.
const ask = request as unknown as (
  method: "GET",
  route: string,
  options: { path: { id: string } },
) => Promise<{ state: string; stories: Story[] }>;

const FEW = 4;
const dayOf = (story: Story) => {
  const at = new Date(story.published_at);
  return isNaN(at.getTime()) ? "" : shortDay(at.getFullYear(), at.getMonth(), at.getDate());
};

export function ArtistNews(p: { id: string }) {
  const stories = signal<Story[]>([]);
  const all = signal(false);
  const version = untracked(sessionVersion);
  // The page is complete without it: a server without the route shows none.
  cleanup(untracked(() =>
    readPending(
      () => ask("GET", "/v1/music/artists/{id}/news", { path: { id: p.id } }),
      (next) => {
        if (version === untracked(sessionVersion)) stories.set(next.stories);
      },
      undefined,
      [2000, 4000, 6000, 10000],
    )
  ));
  const some = computed(() => stories().length > 0);
  const shown = () => all() ? stories() : stories().slice(0, FEW);
  return (
    <>
      {some()
        ? (
          <Section mono title={t("In the news")}>
            <View testID="artist-news" style={{ gap: 4 }}>
              <Each of={shown()} key={(story) => story.url}>
                {(story) => (
                  <Tap
                    id={"story-" + story().url}
                    label={story().title + ", " + story().paper}
                    press={() => void openUrl(story().url)}
                    style={[row, {
                      flex: 1,
                      minWidth: 0,
                      gap: 14,
                      padding: 8,
                      marginLeft: -8,
                      ...rounding.card,
                    }]}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <Text style={[type.title, { numberOfLines: 2 }]}>{story().title}</Text>
                      <Text style={type.meta}>
                        {[story().paper, dayOf(story())].filter(Boolean).join("  ·  ")}
                      </Text>
                    </View>
                    <Icon name="right" size={15} color={ink.muted} />
                  </Tap>
                )}
              </Each>
              {stories().length > FEW
                ? (
                  <View style={{ alignItems: "flex-start" }}>
                    <Button
                      small
                      quiet
                      id="more-news"
                      label={all()
                        ? t("Show fewer")
                        : t("Show all {value}", { value: stories().length })}
                      press={() => all.update((v) => !v)}
                    />
                  </View>
                )
                : null}
            </View>
          </Section>
        )
        : null}
    </>
  );
}

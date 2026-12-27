// The voice of each character of the radio host, for everybody who does not pick one.
import { computed, untracked } from "nsh";
import { shownLanguage, t } from "../../i18n";
import { type AiModels, type AiSettings, setAi } from "../../api/ai";
import { failure } from "../../api/client";
import type { Live } from "../../api/live";
import { Button } from "../../components/Controls";
import { Modal } from "../../components/Modal";
import { Sheet } from "../../components/Sheet";
import { notify } from "../../components/Toast";
import { Group, Row } from "../settings/controls";
import { characterTitle } from "../settings/RadioHostGroup";
import { markedVoice, spokenVoice, VoicePicker } from "../settings/VoicePicker";
import { same } from "./AiModel";

export function HostVoices(
  p: { settings: AiSettings; models: Live<AiModels>; change: (character: string) => void },
) {
  const voices = () => p.models.data()?.voice_list ?? [];
  const speaks = (one: { voice?: string | null; suggested: string }) => one.voice ?? one.suggested;
  return (
    <Group
      title={t("Voices of the radio host")}
      footer={t("Each person can pick another voice in Settings › AI.")}
    >
      <Each of={p.settings.host_voices ?? []} key={(one) => one.character}>
        {(one) => (
          <Row
            id={"ai-voice-" + untracked(one).character}
            name={characterTitle(one().character)}
            description={markedVoice(speaks(one()), voices())}
            spoken={spokenVoice(speaks(one()), voices())}
          >
            <Button
              small
              id={"ai-voice-choose-" + untracked(one).character}
              label={t("Change")}
              about={characterTitle(one().character)}
              press={() => p.change(untracked(one).character)}
            />
          </Row>
        )}
      </Each>
    </Group>
  );
}

/** The dialog for one character. A press on a voice saves it, and the dialog stays open. */
export function ChooseVoice(
  p: {
    settings: AiSettings;
    models: Live<AiModels>;
    character: string;
    close: () => void;
    done: () => void;
  },
) {
  const { character } = p;
  const now = computed(() => p.settings.host_voices?.find((x) => x.character === character));
  async function choose(voice: string | null) {
    try {
      await setAi({ ...same(untracked(() => p.settings)), host_voices: [{ character, voice }] });
    } catch (e) {
      notify(failure(e).message, { tone: "poor" });
    }
    p.done();
  }
  return (
    <Modal
      label={t("Choose a voice")}
      title={characterTitle(character)}
      tall
      width={624}
      closeId="close-ai-voice"
      close={p.close}
    >
      <Sheet actions={<Button id="ai-voice-done" label={t("Done")} press={p.close} />}>
        <VoicePicker
          list={p.models.data()?.voice_list ?? []}
          value={now()?.voice ?? null}
          suggestion={{ label: t("Suggested voice"), voice: now()?.suggested ?? "" }}
          choose={(voice) => void choose(voice)}
          language={shownLanguage()}
          character={character}
        />
      </Sheet>
    </Modal>
  );
}

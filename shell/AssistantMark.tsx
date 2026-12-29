import { AiTone, aiTone } from "../components/ArtTone";
import { Icon } from "../components/Icon";
import { LiquidDisc } from "../player/LiquidButton";

/** The same mint mark in the shell and over a playing video. */
export function AssistantMark(p: { id: string; moves: boolean }) {
  return (
    <>
      <AiTone>
        <LiquidDisc id={p.id} inset={5} size={34} moves={p.moves} />
      </AiTone>
      <Icon name="autopilot" size={18} color={aiTone().onPrimary} />
    </>
  );
}

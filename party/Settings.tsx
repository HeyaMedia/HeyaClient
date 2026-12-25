// Whether others may invite this account, on the Profile page.
import { signal, Text, untracked, View } from "nsh";
import { describe } from "../api/client";
import { live } from "../api/live";
import { notify } from "../components/Toast";
import { Group, SwitchChoice } from "../pages/settings/controls";
import { type } from "../theme";
import { hasParties, partySource } from "./state";

export const PartySettings = () => <>{hasParties() ? <Invitations /> : null}</>;

function Invitations() {
  const source = () => untracked(partySource)!;
  const allowed = live(() => source().mayInvite());
  const saving = signal(false);
  const change = async (on: boolean) => {
    if (untracked(saving)) return;
    const before = untracked(allowed.data);
    saving.set(true);
    allowed.set(on);
    try {
      allowed.set(await source().letInvite(on));
    } catch (e) {
      if (before !== undefined) allowed.set(before);
      notify("Could not save this. " + describe(e), { tone: "poor" });
    } finally {
      saving.set(false);
    }
  };
  return (
    <Group title="Parties">
      {allowed.at()
        ? (
          <SwitchChoice
            id="party-invitations"
            name="Invitations"
            description="People on this server can invite you to listen or watch together. A link to a party works either way."
            checked={!!allowed.data()}
            change={(on) => void change(on)}
          />
        )
        : (
          <View style={{ padding: 18 }}>
            <Text style={type.meta}>
              {allowed.error() ? "Could not read this setting." : "Loading…"}
            </Text>
          </View>
        )}
    </Group>
  );
}

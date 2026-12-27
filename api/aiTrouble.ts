// Why an AI feature gave no answer, by the code of the server.
import { later, said } from "../i18n";

const texts: Record<string, string> = {
  not_allowed: later("The administrator does not allow AI for your account."),
  off_for_account: later("You turned AI off in Settings, AI."),
  off: later("The administrator turned this off."),
  no_key: later(
    "The administrator has to look at the AI settings of this server.",
  ),
  key_refused: later(
    "The administrator has to look at the AI settings of this server.",
  ),
  model_unknown: later(
    "The administrator has to look at the AI settings of this server.",
  ),
  limit_reached: later("This server has used its money for AI this month."),
  no_credit: later(
    "The AI provider wants to be paid first. Tell the administrator.",
  ),
  waiting: later("The AI provider is busy. Try again in a few minutes."),
  unreachable: later("The AI provider does not answer. Try again later."),
  declined: later(
    "The AI provider does not want to paint this. Change your wish or the name.",
  ),
  too_long: later("This conversation is too long. Start a new one."),
  assistant_busy: later(
    "Heya still answers your last question. Try again in a moment.",
  ),
  conversation_gone: later("The server forgot this conversation. Ask again."),
  history_off: later("This needs what you watched. Allow it in Settings, AI."),
  person_not_available: later("This person does not take part any more."),
  host_resting: later(
    "You tried many new voices. Wait an hour, then try more.",
  ),
  offline: later("The server does not answer. Try again."),
};
export const aiTrouble = (code: string | undefined) =>
  said(texts[code ?? ""] ?? later("That did not work. Try again."));

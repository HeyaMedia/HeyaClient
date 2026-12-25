// How an edit of the account's own things ends: done, refused in words, or worth another try.
import { type OpReply, type OwnedSection, ProfileExpired, ProfileUncertain } from "./profile";

/** Why an edit did not apply, in words. `again` can recover an unconfirmed
 * collection creation with the same operation ID. */
export interface EditFailure {
  text: string;
  again?: () => Promise<EditFailure | null>;
}

// One edit, resolved to null once the server applied it, or to its failure.
export async function attempt<S extends OwnedSection>(
  send: () => Promise<OpReply<S>>,
  words: (e: unknown) => string,
  done?: (reply: OpReply<S>) => void,
): Promise<EditFailure | null> {
  try {
    const reply = await send();
    done?.(reply);
    return null;
  } catch (e) {
    const resend = e instanceof ProfileUncertain
      ? (e.again as (() => Promise<OpReply<S>>) | undefined)
      : undefined;
    return { text: words(e), again: resend ? () => attempt(resend, words, done) : undefined };
  }
}

export const unconfirmed = (
  e: unknown,
) => (e instanceof ProfileUncertain || e instanceof ProfileExpired ? e.message : "");

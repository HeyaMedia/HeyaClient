// Some answers are ready only after the server asked elsewhere. Until then their state is "pending".

/** Waits before each new question: short at first, a good half minute in all. */
const waits = [250, 500, 1000, 1000, 2000, 3000, 5000, 8000, 15000];

/** Reads until the server no longer says "pending", or stops trying. `seen` gets each answer,
 * also one that is not complete. Returns how to end it, after which `seen` stays silent. */
export function readPending<T extends { state: string }>(
  read: () => Promise<T>,
  seen: (answer: T, waiting: boolean) => void,
  failed?: () => void,
  pauses: readonly number[] = waits,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  const ask = async (tries: number) => {
    try {
      const answer = await read();
      if (ended) return;
      const again = answer.state === "pending" && tries < pauses.length;
      if (again) {
        const seconds = "retry_after" in answer ? answer.retry_after : undefined;
        const delay = typeof seconds === "number" && seconds > 0 ? seconds * 1000 : pauses[tries];
        timer = setTimeout(() => void ask(tries + 1), delay);
      }
      seen(answer, again);
    } catch {
      if (!ended) failed?.();
    }
  };
  void ask(0);
  return () => {
    ended = true;
    clearTimeout(timer);
  };
}

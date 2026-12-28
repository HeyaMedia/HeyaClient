/** A call into JavaScript may take 2 seconds, also on a slow computer. */
const SLICE_MS = 100;

/**
 * Cuts long work of a test into slices. Await the result in each step: most
 * times it does nothing, and after a slice it ends the call and begins another.
 */
export function breaks(): () => Promise<void> | undefined {
  let from = performance.now();
  return () => {
    if (performance.now() - from < SLICE_MS) return;
    return new Promise((resolve) =>
      setTimeout(() => {
        from = performance.now();
        resolve();
      }, 0)
    );
  };
}

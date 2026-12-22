import { batch, computed, signal } from "nsh";

export function history<T>(initial: T) {
  const entries = [initial];
  const index = signal(0);
  const count = signal(1);
  const first = signal(initial);
  const current = computed(() => (index() === 0 ? first() : entries[index()]));
  function reset(next: T) {
    entries.splice(0, entries.length, next);
    batch(() => {
      first.set(next);
      count.set(1);
      index.set(0);
    });
  }
  const canBack = computed(() => index() > 0);
  const canForward = computed(() => index() + 1 < count());
  function push(entry: T) {
    const next = index() + 1;
    entries.splice(next, entries.length, entry);
    batch(() => {
      count.set(entries.length);
      index.set(next);
    });
  }
  function move(to: number) {
    if (to >= 0 && to < entries.length) index.set(to);
  }
  let traverse: ((delta: number) => void) | undefined;
  function go(to: number) {
    const from = index();
    if (to < 0 || to >= entries.length || to === from) return;
    if (traverse) traverse(to - from);
    else move(to);
  }
  return {
    current,
    index: () => index(),
    useTraversal: (run: (delta: number) => void) => {
      traverse = run;
      return () => {
        if (traverse === run) traverse = undefined;
      };
    },
    push,
    reset,
    canBack,
    canForward,
    back: () => go(index() - 1),
    forward: () => go(index() + 1),
    backTo: (predicate: (entry: T) => boolean) => {
      for (let i = index() - 1; i >= 0; i--) {
        if (!predicate(entries[i])) continue;
        go(i);
        return true;
      }
      return false;
    },
    jump: (predicate: (entry: T) => boolean) => move(entries.findIndex(predicate)),
  };
}

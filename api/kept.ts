/** What the latest few history entries had loaded, so Back shows it again without a request. */
export function keptRuns<T>(limit = 6) {
  let runs = new WeakMap<object, T>();
  const order: object[] = [];
  return {
    get: (place: object) => runs.get(place),
    clear() {
      runs = new WeakMap();
      order.length = 0;
    },
    forget(place: object) {
      runs.delete(place);
      const at = order.indexOf(place);
      if (at >= 0) order.splice(at, 1);
    },
    keep(place: object, run: T) {
      runs.set(place, run);
      const at = order.indexOf(place);
      if (at >= 0) order.splice(at, 1);
      order.push(place);
      if (order.length > limit) runs.delete(order.shift()!);
    },
  };
}

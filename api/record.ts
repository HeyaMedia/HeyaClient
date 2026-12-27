/** An object that is not a list, as an answer of the server or a saved value can be. */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

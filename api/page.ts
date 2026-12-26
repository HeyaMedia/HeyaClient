// The browser page around the web client.
import { platform } from "nsh";

/** The app compiles without lib.dom, so each user names the parts that it needs. */
type PageWindow = {
  document?: { createElement(name: string): unknown };
  location: { origin: string; href: string };
  addEventListener(event: string, heard: () => void, options: object): void;
  removeEventListener(event: string, heard: () => void, options: object): void;
};

/** The window that people see and click. The app's own code runs in a hidden frame of it,
 * and a browser gives sound and media keys to the page. Undefined in the app. */
export function pageWindow<T extends object>(): (PageWindow & Partial<T>) | undefined {
  if (platform.os !== "web") return;
  const own = globalThis as unknown as PageWindow & Partial<T> & {
    parent?: PageWindow & Partial<T>;
  };
  try {
    if (own.parent?.document) return own.parent;
  } catch { /* A page inside another site's page keeps to itself. */ }
  return own.document ? own : undefined;
}

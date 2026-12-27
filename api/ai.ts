// The AI provider that an administrator chose, and what each account allows (/v1/admin/ai,
// /v1/account/ai). AI apps that use Heya themselves: /v1/account/mcp.
import { signal } from "nsh";
import { request, type Schema } from "./client";

export type AiSettings = Schema["AiSettings"];
export type AiTask = Schema["AiTask"];
/** A model that the provider lists, for one feature. */
export type AiListedModel = {
  model: string;
  /** `fits` when Heya knows that it can do this, or `other`. */
  group: string;
  mark?: string | null;
  /** Left out when Heya does not know them. */
  prices?: Schema["AiPrices"] | null;
  test_cents?: number | null;
  ends_on?: string | null;
};
export type AiModels = {
  asked_at: string;
  listed: boolean;
  problem?: string | null;
  tasks: {
    name: string;
    models: AiListedModel[];
    /** The provider does not list the chosen model any more. */
    gone?: boolean;
    /** When the provider ends the chosen model. */
    ends_on?: string | null;
  }[];
};
export type AiTried = { result: string; cents?: number | null };
export type AiChoice = Schema["AiChoice"];

export const aiSettings = () => request("GET", "/v1/admin/ai");
export const setAi = (body: Schema["AiChange"]) => request("PUT", "/v1/admin/ai", { body });
export const setAiKey = (key: string) => request("PUT", "/v1/admin/ai/key", { body: { key } });
export const removeAiKey = () => request("DELETE", "/v1/admin/ai/key");
// The types of this server come with its next version.
const ask = request as unknown as (
  method: string,
  route: string,
  options?: { query?: Record<string, unknown>; body?: unknown; timeout?: number },
) => Promise<unknown>;
/** The models that the provider lists, kept by the server for a day. `again` asks anew. */
export const aiModels = (again = false) =>
  ask("GET", "/v1/admin/ai/models", {
    query: again ? { again } : undefined,
    timeout: 60_000,
  }) as Promise<AiModels>;
/** Asks the provider one short question, or for one feature what that makes. It costs little. */
export const testAi = (of?: { task: string } & Partial<Pick<AiChoice, "model" | "prices">>) =>
  ask("POST", "/v1/admin/ai/test", { body: of, timeout: 60_000 }) as Promise<AiTried>;

export const accountAi = () => request("GET", "/v1/account/ai");
export const setAccountAi = (body: Schema["AccountAiChange"]) =>
  request("PUT", "/v1/account/ai", { body });

/** Whether AI apps can use this account through MCP, and the path of that address. */
export const accountMcp = () => request("GET", "/v1/account/mcp");
export const setAccountMcp = (on: boolean) => request("PUT", "/v1/account/mcp", { body: { on } });

/** What this account can ask an AI for now, such as "recap". Empty while AI is off. */
export const aiTasks = signal<readonly string[]>([]);

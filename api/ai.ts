// The AI provider that an administrator chose, and what each account allows (/v1/admin/ai,
// /v1/account/ai). AI apps that use Heya themselves: /v1/account/mcp.
import { signal } from "nsh";
import { request, type Schema } from "./client";

export type AiSettings = Schema["AiSettings"];
export type AiTask = Schema["AiTask"];
/** A model that the provider lists, for one feature. */
export type AiListedModel = Schema["AiFit"];
export type AiModels = Schema["AiModels"];
export type AiTried = Schema["AiTest"];
export type AiChoice = Schema["AiChoice"];

export const aiSettings = () => request("GET", "/v1/admin/ai");
export const setAi = (body: Schema["AiChange"]) => request("PUT", "/v1/admin/ai", { body });
export const setAiKey = (key: string) => request("PUT", "/v1/admin/ai/key", { body: { key } });
export const removeAiKey = () => request("DELETE", "/v1/admin/ai/key");
/** The models that the provider lists, kept by the server for a day. `again` asks anew. */
export const aiModels = (again = false) =>
  request("GET", "/v1/admin/ai/models", { query: again ? { again } : undefined, timeout: 60_000 });
/** Asks the provider one short question, or for one feature what that makes. It costs little. */
export const testAi = (of?: Schema["AiTry"]) =>
  // The server also takes no body, which its description cannot say.
  request("POST", "/v1/admin/ai/test", { body: of as Schema["AiTry"], timeout: 60_000 });

export const accountAi = () => request("GET", "/v1/account/ai");
export const setAccountAi = (body: Schema["AccountAiChange"]) =>
  request("PUT", "/v1/account/ai", { body });

/** Whether AI apps can use this account through MCP, and the path of that address. */
export const accountMcp = () => request("GET", "/v1/account/mcp");
export const setAccountMcp = (on: boolean) => request("PUT", "/v1/account/mcp", { body: { on } });

/** What this account can ask an AI for now, such as "recap". Empty while AI is off. */
export const aiTasks = signal<readonly string[]>([]);

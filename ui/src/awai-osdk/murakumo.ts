// Browser / host transport boundary for the in-repo OSDK + Murakumo agent-chat client.
// Lives in src/awai-osdk/ alongside engine.ts and host.ts so screen files never perform raw fetch calls.
import {
  DEFAULT_MURAKUMO_MODEL_ID,
  createMurakumoAgentChatClient,
  type MurakumoAgentChatClient,
  type MurakumoClientConfig,
  type MurakumoFetch,
} from "../../../osdk/murakumo.mts";

export { DEFAULT_MURAKUMO_MODEL_ID, createMurakumoAgentChatClient };
export type { MurakumoAgentChatClient, MurakumoClientConfig };

function isMurakumoClient(value: unknown): value is MurakumoAgentChatClient {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { complete?: unknown }).complete === "function" &&
    typeof (value as { configured?: unknown }).configured === "boolean"
  );
}

function boundGlobalFetch(): MurakumoFetch | undefined {
  return typeof globalThis.fetch === "function"
    ? (input, init) => globalThis.fetch(input, init)
    : undefined;
}

export function createBrowserMurakumoClient(env?: {
  readonly endpoint?: string;
  readonly allowOwnedHttps?: string;
  readonly modelId?: string;
}): MurakumoAgentChatClient {
  const injected = (globalThis as { __YORO_MURAKUMO__?: MurakumoAgentChatClient | MurakumoClientConfig }).__YORO_MURAKUMO__;
  if (injected) {
    if (isMurakumoClient(injected)) return injected;
    return createMurakumoAgentChatClient({
      ...injected,
      fetchImpl: injected.fetchImpl ?? boundGlobalFetch(),
    });
  }

  const endpoint = (env?.endpoint ?? import.meta.env?.VITE_YORO_MURAKUMO_ENDPOINT ?? "").trim();
  const allowOwnedHttpsRaw = env?.allowOwnedHttps ?? import.meta.env?.VITE_YORO_MURAKUMO_ALLOW_OWNED_HTTPS;
  const defaultModelId =
    (env?.modelId ?? import.meta.env?.VITE_YORO_MURAKUMO_MODEL ?? "").trim() || DEFAULT_MURAKUMO_MODEL_ID;

  if (!endpoint) {
    return createMurakumoAgentChatClient({
      endpoint: null,
      defaultModelId,
    });
  }

  return createMurakumoAgentChatClient({
    endpoint,
    allowOwnedHttps: allowOwnedHttpsRaw === "true",
    defaultModelId,
    fetchImpl: boundGlobalFetch(),
  });
}

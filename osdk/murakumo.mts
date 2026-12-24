// In-repo OSDK + Murakumo agent-chat interface for network-awai/app-yoro (AWAI-4516 / Bot item 1293).
// Fail-closed under Green-Cross (ADR-2608130100, default egress off) and Credential Cards (ADR-0093).
// Pure TypeScript with zero node:* imports so it runs in both Node and browser/WebView runtimes.
import { RESERVED_YATAVERSE_PORT } from "./constants.mts";
import type { OntologyStore, Row } from "./ontology-runtime.mts";

export const DEFAULT_MURAKUMO_MODEL_ID = "qwen4-35b-a3b" as const;
export const ALLOWED_MURAKUMO_HTTPS_HOSTS = new Set(["api.murakumo.cloud", "murakumo.cloud"]);
export const DEFAULT_MURAKUMO_TIMEOUT_MS = 30_000;
export const MAX_MURAKUMO_HISTORY_MESSAGES = 64;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\blin_api_[A-Za-z0-9_]{16,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |ED25519 |OPENSSH )?PRIVATE KEY-----/,
];

export type MurakumoErrorCode =
  | "MURAKUMO_UNCONFIGURED"
  | "MURAKUMO_EGRESS_DISABLED"
  | "MURAKUMO_ENDPOINT_REJECTED"
  | "MURAKUMO_SECRET_REJECTED"
  | "MURAKUMO_INVALID_REQUEST"
  | "MURAKUMO_UNAVAILABLE"
  | "MURAKUMO_RESPONSE_INVALID";

export type MurakumoRouteKind = "loopback" | "owned-https" | "host-bridge" | "unconfigured" | "rejected";

export interface AgentChatTurn {
  readonly role: "user" | "agent" | "system";
  readonly content: string;
}

export interface MurakumoWireMessage {
  readonly role: "user" | "assistant" | "system";
  readonly content: string;
}

export interface MurakumoChatRequest {
  readonly spaceId: string;
  readonly modelId?: string;
  readonly messages: readonly AgentChatTurn[];
  readonly maxTokens?: number;
  readonly temperature?: number;
}

export type MurakumoChatResult =
  | {
      readonly ok: true;
      readonly content: string;
      readonly modelId: string;
      readonly routeKind: "loopback" | "owned-https" | "host-bridge";
    }
  | {
      readonly ok: false;
      readonly code: MurakumoErrorCode;
      readonly detail: string;
    };

export type MurakumoFetch = (input: string, init: RequestInit) => Promise<Response>;

export interface MurakumoHostBridge {
  readonly routeLabel?: string;
  complete(payload: {
    readonly spaceId: string;
    readonly model: string;
    readonly messages: readonly MurakumoWireMessage[];
    readonly max_tokens: number;
    readonly temperature: number;
  }): Promise<{ readonly content: string; readonly model?: string }>;
}

export interface MurakumoClientConfig {
  readonly endpoint?: string | null;
  readonly allowOwnedHttps?: boolean;
  readonly defaultModelId?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: MurakumoFetch;
  readonly hostBridge?: MurakumoHostBridge;
}

export interface MurakumoAgentChatClient {
  readonly configured: boolean;
  readonly routeKind: MurakumoRouteKind;
  readonly routeLabel: string;
  readonly statusCode: "READY" | MurakumoErrorCode;
  readonly defaultModelId: string;
  complete(request: MurakumoChatRequest): Promise<MurakumoChatResult>;
}

export type MurakumoEndpointValidation =
  | {
      readonly ok: true;
      readonly completionsUrl: string;
      readonly routeKind: "loopback" | "owned-https";
      readonly routeLabel: string;
    }
  | {
      readonly ok: false;
      readonly code: "MURAKUMO_UNCONFIGURED" | "MURAKUMO_EGRESS_DISABLED" | "MURAKUMO_ENDPOINT_REJECTED";
      readonly detail: string;
    };

export function containsSecretText(value: string): boolean {
  return SECRET_PATTERNS.some((pattern) => pattern.test(value));
}

function normalizeCompletionsPath(pathname: string): string | null {
  if (pathname === "" || pathname === "/" || pathname === "/v1" || pathname === "/v1/" || pathname === "/v1/chat/completions") {
    return "/v1/chat/completions";
  }
  if (pathname === "/api/v1" || pathname === "/api/v1/" || pathname === "/api/v1/chat/completions") {
    return "/api/v1/chat/completions";
  }
  return null;
}

export function validateMurakumoEndpoint(input: {
  readonly endpoint?: string | null;
  readonly allowOwnedHttps?: boolean;
}): MurakumoEndpointValidation {
  const trimmed = typeof input.endpoint === "string" ? input.endpoint.trim() : "";
  if (!trimmed) {
    return {
      ok: false,
      code: "MURAKUMO_UNCONFIGURED",
      detail: "Murakumo endpoint is not configured (fail-closed, default egress off).",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      code: "MURAKUMO_ENDPOINT_REJECTED",
      detail: "Murakumo endpoint URL could not be parsed.",
    };
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return {
      ok: false,
      code: "MURAKUMO_ENDPOINT_REJECTED",
      detail: "Murakumo endpoint must not include credentials, query parameters, or fragments.",
    };
  }

  const normalizedPath = normalizeCompletionsPath(parsed.pathname);
  if (!normalizedPath) {
    return {
      ok: false,
      code: "MURAKUMO_ENDPOINT_REJECTED",
      detail: `Unsupported Murakumo endpoint path: ${parsed.pathname}`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(hostname)) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        code: "MURAKUMO_ENDPOINT_REJECTED",
        detail: "Loopback Murakumo endpoint must use http or https.",
      };
    }
    if (parsed.port === String(RESERVED_YATAVERSE_PORT)) {
      return {
        ok: false,
        code: "MURAKUMO_ENDPOINT_REJECTED",
        detail: `Port ${RESERVED_YATAVERSE_PORT} is reserved and rejected fail-closed.`,
      };
    }
    return {
      ok: true,
      completionsUrl: `${parsed.origin}${normalizedPath}`,
      routeKind: "loopback",
      routeLabel: `ローカル Murakumo (${parsed.host})`,
    };
  }

  if (ALLOWED_MURAKUMO_HTTPS_HOSTS.has(hostname)) {
    if (parsed.protocol !== "https:") {
      return {
        ok: false,
        code: "MURAKUMO_ENDPOINT_REJECTED",
        detail: "Owned Murakumo endpoint must use HTTPS.",
      };
    }
    if (input.allowOwnedHttps !== true) {
      return {
        ok: false,
        code: "MURAKUMO_EGRESS_DISABLED",
        detail: "Owned Murakumo HTTPS egress is disabled by default (ADR-2608130100).",
      };
    }
    return {
      ok: true,
      completionsUrl: `${parsed.origin}${normalizedPath}`,
      routeKind: "owned-https",
      routeLabel: `Murakumo (${parsed.host})`,
    };
  }

  return {
    ok: false,
    code: "MURAKUMO_ENDPOINT_REJECTED",
    detail: `Endpoint host is outside the Murakumo allowlist: ${hostname}`,
  };
}

function normalizeAndGuardRequest(
  request: MurakumoChatRequest,
  defaultModelId: string,
):
  | {
      readonly ok: true;
      readonly modelId: string;
      readonly messages: MurakumoWireMessage[];
      readonly maxTokens: number;
      readonly temperature: number;
    }
  | {
      readonly ok: false;
      readonly code: "MURAKUMO_INVALID_REQUEST" | "MURAKUMO_SECRET_REJECTED";
      readonly detail: string;
    } {
  const spaceId = String(request.spaceId ?? "").trim();
  const modelId = String(request.modelId ?? defaultModelId).trim();
  if (!spaceId || !modelId) {
    return {
      ok: false,
      code: "MURAKUMO_INVALID_REQUEST",
      detail: "spaceId and modelId are required for Murakumo agent chat.",
    };
  }
  if (containsSecretText(modelId)) {
    return {
      ok: false,
      code: "MURAKUMO_SECRET_REJECTED",
      detail: "Secret-shaped value rejected in modelId (ADR-0093).",
    };
  }
  if (!Array.isArray(request.messages) || request.messages.length === 0) {
    return {
      ok: false,
      code: "MURAKUMO_INVALID_REQUEST",
      detail: "At least one message is required for Murakumo agent chat.",
    };
  }

  const bounded = request.messages.slice(-MAX_MURAKUMO_HISTORY_MESSAGES);
  const messages: MurakumoWireMessage[] = [];
  for (const turn of bounded) {
    if (turn.role !== "user" && turn.role !== "agent" && turn.role !== "system") {
      return {
        ok: false,
        code: "MURAKUMO_INVALID_REQUEST",
        detail: `Unsupported message role: ${String(turn.role)}`,
      };
    }
    const content = typeof turn.content === "string" ? turn.content.trim() : "";
    if (!content) {
      return {
        ok: false,
        code: "MURAKUMO_INVALID_REQUEST",
        detail: "Message content must be non-empty.",
      };
    }
    if (containsSecretText(content)) {
      return {
        ok: false,
        code: "MURAKUMO_SECRET_REJECTED",
        detail: "Secret-shaped value rejected in prompt history (ADR-0093).",
      };
    }
    messages.push({
      role: turn.role === "agent" ? "assistant" : turn.role,
      content,
    });
  }

  const maxTokens =
    typeof request.maxTokens === "number" && Number.isInteger(request.maxTokens) && request.maxTokens > 0
      ? request.maxTokens
      : 1024;
  const temperature =
    typeof request.temperature === "number" && Number.isFinite(request.temperature) && request.temperature >= 0 && request.temperature <= 2
      ? request.temperature
      : 0;

  return { ok: true, modelId, messages, maxTokens, temperature };
}

function extractCompletionContent(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const message = (choices[0] as { message?: unknown } | undefined)?.message;
  if (!message || typeof message !== "object") return null;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") {
    const trimmed = content.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string") {
        parts.push((part as { text: string }).text);
      }
    }
    const joined = parts.join("").trim();
    return joined.length > 0 ? joined : null;
  }
  return null;
}

function unconfiguredLabel(code: "MURAKUMO_UNCONFIGURED" | "MURAKUMO_EGRESS_DISABLED" | "MURAKUMO_ENDPOINT_REJECTED"): string {
  if (code === "MURAKUMO_EGRESS_DISABLED") return "外部送信オフ（fail-closed）";
  if (code === "MURAKUMO_ENDPOINT_REJECTED") return "許可外経路を拒否（fail-closed）";
  return "未設定（fail-closed・外部送信オフ）";
}

export function createMurakumoAgentChatClient(config: MurakumoClientConfig = {}): MurakumoAgentChatClient {
  const defaultModelId =
    typeof config.defaultModelId === "string" && config.defaultModelId.trim()
      ? config.defaultModelId.trim()
      : DEFAULT_MURAKUMO_MODEL_ID;
  const timeoutMs =
    typeof config.timeoutMs === "number" && Number.isFinite(config.timeoutMs) && config.timeoutMs > 0
      ? config.timeoutMs
      : DEFAULT_MURAKUMO_TIMEOUT_MS;

  if (config.hostBridge) {
    const bridge = config.hostBridge;
    return {
      configured: true,
      routeKind: "host-bridge",
      routeLabel: bridge.routeLabel ?? "ホスト Murakumo ブリッジ",
      statusCode: "READY",
      defaultModelId,
      async complete(request) {
        const prepared = normalizeAndGuardRequest(request, defaultModelId);
        if (!prepared.ok) return prepared;
        try {
          const result = await bridge.complete({
            spaceId: request.spaceId.trim(),
            model: prepared.modelId,
            messages: prepared.messages,
            max_tokens: prepared.maxTokens,
            temperature: prepared.temperature,
          });
          const content = typeof result?.content === "string" ? result.content.trim() : "";
          if (!content) {
            return {
              ok: false,
              code: "MURAKUMO_RESPONSE_INVALID",
              detail: "Murakumo host bridge returned an empty completion.",
            };
          }
          if (containsSecretText(content)) {
            return {
              ok: false,
              code: "MURAKUMO_SECRET_REJECTED",
              detail: "Secret-shaped value rejected in Murakumo response (ADR-0093).",
            };
          }
          const returnedModel = typeof result.model === "string" && result.model.trim() ? result.model.trim() : prepared.modelId;
          return { ok: true, content, modelId: returnedModel, routeKind: "host-bridge" };
        } catch (err) {
          return {
            ok: false,
            code: "MURAKUMO_UNAVAILABLE",
            detail: err instanceof Error ? err.message : "Murakumo host bridge call failed.",
          };
        }
      },
    };
  }

  const validation = validateMurakumoEndpoint({
    endpoint: config.endpoint,
    allowOwnedHttps: config.allowOwnedHttps,
  });

  if (!validation.ok) {
    return {
      configured: false,
      routeKind: validation.code === "MURAKUMO_UNCONFIGURED" ? "unconfigured" : "rejected",
      routeLabel: unconfiguredLabel(validation.code),
      statusCode: validation.code,
      defaultModelId,
      async complete() {
        return { ok: false, code: validation.code, detail: validation.detail };
      },
    };
  }

  if (typeof config.fetchImpl !== "function") {
    return {
      configured: false,
      routeKind: "unconfigured",
      routeLabel: unconfiguredLabel("MURAKUMO_UNCONFIGURED"),
      statusCode: "MURAKUMO_UNCONFIGURED",
      defaultModelId,
      async complete() {
        return {
          ok: false,
          code: "MURAKUMO_UNCONFIGURED",
          detail: "No fetch implementation was provided for Murakumo agent chat (fail-closed).",
        };
      },
    };
  }

  const fetchImpl = config.fetchImpl;
  return {
    configured: true,
    routeKind: validation.routeKind,
    routeLabel: validation.routeLabel,
    statusCode: "READY",
    defaultModelId,
    async complete(request) {
      const prepared = normalizeAndGuardRequest(request, defaultModelId);
      if (!prepared.ok) return prepared;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(validation.completionsUrl, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json",
          },
          credentials: "omit",
          signal: controller.signal,
          body: JSON.stringify({
            model: prepared.modelId,
            messages: prepared.messages,
            max_tokens: prepared.maxTokens,
            temperature: prepared.temperature,
            reasoning_effort: "none",
          }),
        });
        if (!response.ok) {
          return {
            ok: false,
            code: "MURAKUMO_UNAVAILABLE",
            detail: `Murakumo returned HTTP ${response.status}.`,
          };
        }
        let body: unknown;
        try {
          body = await response.json();
        } catch {
          return {
            ok: false,
            code: "MURAKUMO_RESPONSE_INVALID",
            detail: "Murakumo returned invalid JSON.",
          };
        }
        const content = extractCompletionContent(body);
        if (!content) {
          return {
            ok: false,
            code: "MURAKUMO_RESPONSE_INVALID",
            detail: "Murakumo returned no message content.",
          };
        }
        if (containsSecretText(content)) {
          return {
            ok: false,
            code: "MURAKUMO_SECRET_REJECTED",
            detail: "Secret-shaped value rejected in Murakumo response (ADR-0093).",
          };
        }
        const rawModel = (body as { model?: unknown } | null)?.model;
        const returnedModel = typeof rawModel === "string" && rawModel.trim() ? rawModel.trim() : prepared.modelId;
        return { ok: true, content, modelId: returnedModel, routeKind: validation.routeKind };
      } catch (err) {
        return {
          ok: false,
          code: "MURAKUMO_UNAVAILABLE",
          detail: err instanceof Error ? err.message : "Murakumo request failed.",
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function listAgentChatSpaces<T extends { readonly spaceType?: unknown; readonly createdAt?: unknown }>(
  spaces: readonly T[],
): T[] {
  return spaces
    .filter((space) => space.spaceType === "agent-chat")
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

export function listSpaceMessages<
  T extends { readonly spaceId?: unknown; readonly sentAt?: unknown; readonly createdAt?: unknown },
>(messages: readonly T[], spaceId: string): T[] {
  return messages
    .filter((message) => message.spaceId === spaceId)
    .sort((a, b) => {
      const ta = String(a.sentAt ?? a.createdAt ?? "");
      const tb = String(b.sentAt ?? b.createdAt ?? "");
      return ta.localeCompare(tb);
    });
}

export function buildMurakumoHistory(
  messages: ReadonlyArray<{ readonly messageRole?: unknown; readonly bodyText?: unknown }>,
  nextUserPrompt: string,
): AgentChatTurn[] {
  const history: AgentChatTurn[] = [];
  for (const message of messages) {
    if (message.messageRole !== "user" && message.messageRole !== "agent") continue;
    const content = typeof message.bodyText === "string" ? message.bodyText.trim() : "";
    if (!content) continue;
    history.push({ role: message.messageRole, content });
  }
  const prompt = nextUserPrompt.trim();
  if (prompt) history.push({ role: "user", content: prompt });
  return history;
}

export type AgentChatTurnResult =
  | {
      readonly ok: true;
      readonly userMessage: Row;
      readonly agentMessage: Row;
      readonly modelId: string;
      readonly routeKind: "loopback" | "owned-https" | "host-bridge";
    }
  | {
      readonly ok: false;
      readonly code: string;
      readonly detail: string;
      readonly userMessage?: Row;
    };

export async function runAgentChatTurn(opts: {
  readonly store: OntologyStore;
  readonly murakumo: MurakumoAgentChatClient;
  readonly spaceId: string;
  readonly prompt: string;
  readonly createId: (prefix: string) => string;
  readonly now?: () => Date;
  readonly validationDigest?: string;
}): Promise<AgentChatTurnResult> {
  const space = opts.store.view.get("Space", opts.spaceId);
  if (!space) {
    return { ok: false, code: "SPACE_NOT_FOUND", detail: "Agent-chat space does not exist." };
  }
  if (space.spaceType !== "agent-chat") {
    return { ok: false, code: "AGENT_MESSAGE_ONLY_IN_AGENT_CHAT", detail: "Space is not of type agent-chat." };
  }
  if (space.spaceState === "archived" || space.isArchived === true) {
    return { ok: false, code: "SPACE_ARCHIVED", detail: "Cannot post to an archived agent-chat space." };
  }

  const trimmed = opts.prompt.trim();
  if (!trimmed) {
    return { ok: false, code: "MESSAGE_EMPTY", detail: "Prompt must be non-empty." };
  }
  if (containsSecretText(trimmed)) {
    return { ok: false, code: "MURAKUMO_SECRET_REJECTED", detail: "Secret-shaped value rejected in prompt (ADR-0093)." };
  }

  const priorMessages = listSpaceMessages(opts.store.view.list("Message"), opts.spaceId);
  const nowFn = opts.now ?? (() => new Date());
  const validationDigest = opts.validationDigest ?? "governed";
  const userTime = nowFn();
  const userIso = userTime.toISOString();

  const userRes = opts.store.execute(
    "post-message",
    {
      messageId: opts.createId("msg"),
      spaceId: opts.spaceId,
      messageState: "sent",
      messageRole: "user",
      bodyText: trimmed,
      isEdited: false,
      isRevoked: false,
      sentAt: userIso,
      egressPermitted: false,
      executionMode: "VALIDATE_AND_EXECUTE",
      validationDigest,
      governanceStatus: "recorded",
      createdAt: userIso,
    },
    userTime,
  );
  if (!userRes.ok || !userRes.record) {
    return {
      ok: false,
      code: userRes.ok ? "POST_MESSAGE_FAILED" : userRes.code,
      detail: "Failed to persist user message via OSDK post-message.",
    };
  }

  const modelId = String(space.modelId ?? opts.murakumo.defaultModelId);
  const reply = await opts.murakumo.complete({
    spaceId: opts.spaceId,
    modelId,
    messages: buildMurakumoHistory(priorMessages, trimmed),
  });
  if (!reply.ok) {
    return {
      ok: false,
      code: reply.code,
      detail: reply.detail,
      userMessage: userRes.record,
    };
  }

  const candidateTime = nowFn();
  const agentTime = new Date(Math.max(candidateTime.getTime(), userTime.getTime() + 1));
  const agentIso = agentTime.toISOString();
  const agentRes = opts.store.execute(
    "post-message",
    {
      messageId: opts.createId("msg"),
      spaceId: opts.spaceId,
      messageState: "sent",
      messageRole: "agent",
      bodyText: reply.content,
      isEdited: false,
      isRevoked: false,
      sentAt: agentIso,
      egressPermitted: false,
      executionMode: "VALIDATE_AND_EXECUTE",
      validationDigest,
      governanceStatus: "recorded",
      createdAt: agentIso,
    },
    agentTime,
  );
  if (!agentRes.ok || !agentRes.record) {
    return {
      ok: false,
      code: agentRes.ok ? "POST_MESSAGE_FAILED" : agentRes.code,
      detail: "Failed to persist agent message via OSDK post-message.",
      userMessage: userRes.record,
    };
  }

  return {
    ok: true,
    userMessage: userRes.record,
    agentMessage: agentRes.record,
    modelId: reply.modelId,
    routeKind: reply.routeKind,
  };
}

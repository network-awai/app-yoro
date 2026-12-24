import "@osdk/react-components/styles.css";
import "@awai/ui/style.css";
import "../vendor/awai-ui/kotoba-client-consent.css";
import "./awai-osdk/kit.css";
import "./styles/yoro.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { createHost } from "./awai-osdk/host.js";
import { createBrowserMurakumoClient } from "./awai-osdk/murakumo.js";
import { openJournal } from "./awai-osdk/journal.js";
import { createYoroEngine, ME, STORAGE_KEY } from "./runtime.js";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root mount point");
document.documentElement.classList.add("awai-ui");
const mcp = Boolean((globalThis as { __YORO_MCP__?: boolean }).__YORO_MCP__);
const mcpStorage = mcp ? {
  getItem: () => JSON.stringify({ schema: "awai.ontology-journal.v1", entries: [] }),
  setItem: () => {},
} : globalThis.localStorage;
const engine = createYoroEngine(mcp ? { storage: mcpStorage } : await openJournal(STORAGE_KEY, mcpStorage));
if (mcp) {
  type RpcMessage = { jsonrpc?: string; id?: string; method?: string; result?: unknown; error?: { message?: string } };
  const pending = new Map<string, (message: RpcMessage) => void>();
  let nextId = 1;
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const message = event.data as RpcMessage;
    if (message?.jsonrpc === "2.0" && message.id && pending.has(message.id) && !message.method) {
      pending.get(message.id)?.(message);
      pending.delete(message.id);
    }
  });
  const rpc = (method: string, params: Record<string, unknown>) => new Promise<RpcMessage>((resolve) => {
    const id = `view-${nextId++}`;
    pending.set(id, resolve);
    window.parent.postMessage({ jsonrpc: "2.0", id, method, params }, "*");
  });
  const tool = async (name: string, args: Record<string, unknown>) => {
    const response = await rpc("tools/call", { name, arguments: args });
    const result = response.result as { isError?: boolean; structuredContent?: unknown } | undefined;
    if (response.error || !result || result.isError) throw new Error(response.error?.message ?? "mcp-tool-failed");
    return result.structuredContent as { revision: number; data: Record<string, unknown[]> };
  };
  void (async () => {
    await rpc("ui/initialize", { appInfo: { name: "network.awai.yoro", version: "1" }, appCapabilities: {} });
    const first = await tool("yoro_get_state", {});
    const rows = (first.data ?? {}) as Record<string, Array<Record<string, unknown>>>;
    const replay = (action: string, rowsForAction: Array<Record<string, unknown>>, revision: number) => {
      const ordered = [...rowsForAction].sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
      ordered.forEach((row, index) => engine.execute(action, row, new Date(String(row.createdAt ?? Date.now() + index))));
      return revision;
    };
    let revision = 0;
    for (const [objectName, action] of [["Space", "create-space"], ["Message", "post-message"], ["Reaction", "add-reaction"], ["Thread", "start-thread"]] as const) {
      revision = replay(action, rows[objectName] ?? [], revision);
    }
    const save = async () => {
      const data = Object.fromEntries(["Space", "Message", "Reaction", "Thread"].map((objectName) => [objectName, engine.view.list(objectName)]));
      const saved = await tool("yoro_put_state", { expectedRevision: revision, data });
      revision = saved.revision;
    };
    const originalExecute = engine.execute.bind(engine);
    engine.execute = ((action: string, params: Record<string, unknown>, now?: Date) => {
      const result = originalExecute(action, params, now);
      if (result.ok) void save().catch(() => {});
      return result;
    }) as typeof engine.execute;
  })().catch(() => {});
}
createRoot(rootEl).render(
  <StrictMode>
    <App client={engine.createClient()} engine={engine} host={createHost()} murakumo={createBrowserMurakumoClient()} me={ME} />
  </StrictMode>,
);

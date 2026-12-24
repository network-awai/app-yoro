import { render } from "@testing-library/react";
import { createTestHost } from "../../src/awai-osdk/host.js";
import type { MurakumoAgentChatClient } from "../../src/awai-osdk/murakumo.js";
import { App } from "../../src/App.js";
import { createYoroEngine, ME } from "../../src/runtime.js";

export function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m };
}

export function renderYoro(opts: { murakumo?: MurakumoAgentChatClient } = {}) {
  const storage = memoryStorage();
  const engine = createYoroEngine({ storage });
  const host = createTestHost();
  const utils = render(<App client={engine.createClient()} engine={engine} host={host} murakumo={opts.murakumo} me={ME} />);
  return { ...utils, engine, host, storage };
}

import { render } from "@testing-library/react";
import type { JournalStorage } from "../../src/awai-osdk/journal.js";
import { createTestHost } from "../../src/awai-osdk/host.js";
import type { MurakumoAgentChatClient } from "../../src/awai-osdk/murakumo.js";
import { App } from "../../src/App.js";
import { createYoroEngine, ME } from "../../src/runtime.js";

export function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), map: m };
}

export function renderYoro(opts: { journal?: JournalStorage; murakumo?: MurakumoAgentChatClient } = {}) {
  const storage = memoryStorage();
  const engine = createYoroEngine(opts.journal ?? { storage });
  const host = createTestHost();
  const utils = render(<App client={engine.createClient()} engine={engine} host={host} murakumo={opts.murakumo} me={ME} />);
  return { ...utils, engine, host, storage };
}

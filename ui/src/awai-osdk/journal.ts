// Durable journal storage for the Tauri builds (AWAI-4391).
//
// The WebView writes localStorage to disk seconds after setItem, so an app killed right after a save
// lost it. Under Tauri the journal lives in a file written by the native command awai_journal_write,
// which returns only once the file is on disk (src-tauri/awai-journal). Without Tauri (a plain
// browser) localStorage stays the only copy, as before.
//
// Which copy wins at start:
//  - no native file yet: the localStorage journal is taken over; the original stays where it is;
//  - the localStorage journal is the native one plus further entries (an older version of the app ran
//    in between): it is newer and is taken over;
//  - otherwise the native file wins;
//  - a native file that cannot be read stops saving (the unreadable banner). It is not replaced.
// localStorage keeps following the native file, because the package handover and older versions read
// it, but only while it holds nothing that the native file lacks.
import type { EngineConfig } from "./engine.js";

type LocalStorage = Pick<Storage, "getItem" | "setItem">;
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;
export interface JournalStorage {
  storage: NonNullable<EngineConfig["storage"]>;
  saveDurably?: NonNullable<EngineConfig["saveDurably"]>;
}

const nativeInvoke = () => (globalThis as { __TAURI__?: { core?: { invoke?: Invoke } } }).__TAURI__?.core?.invoke;
/** Not a journal: the engine reports it as unreadable and refuses writes. */
const UNREADABLE = "native-journal-unreadable";

/** The entries as text, or null when the text is not a journal. */
function entriesOf(text: string | null): string[] | null {
  try {
    const parsed = JSON.parse(text ?? "") as { schema?: string; entries?: unknown[] };
    return parsed.schema === "awai.ontology-journal.v1" && Array.isArray(parsed.entries) ? parsed.entries.map((e) => JSON.stringify(e)) : null;
  } catch {
    return null;
  }
}
const startsWith = (long: string[], short: string[]) => short.length <= long.length && short.every((e, i) => e === long[i]);

export async function openJournal(storageKey: string, local: LocalStorage, invoke: Invoke | undefined = nativeInvoke()): Promise<JournalStorage> {
  if (!invoke) return { storage: local };
  const saveDurably = async (journal: string) => void (await invoke("awai_journal_write", { journal }));
  let native: string | null;
  try {
    native = ((await invoke("awai_journal_read")) as string | null) ?? null;
  } catch {
    return { storage: { getItem: () => UNREADABLE, setItem: () => undefined }, saveDurably };
  }
  const old = local.getItem(storageKey);
  const oldEntries = entriesOf(old);
  const nativeEntries = entriesOf(native);
  const takeOver = old !== null && (native === null || (oldEntries !== null && nativeEntries !== null && oldEntries.length > nativeEntries.length && startsWith(oldEntries, nativeEntries)));
  let current = takeOver ? old : native;
  // If this write fails, the next save writes the whole journal again and reports its own failure.
  if (takeOver && oldEntries) await saveDurably(old).catch(() => undefined);

  const follow = old === null || (oldEntries !== null && startsWith(entriesOf(current) ?? [], oldEntries));
  const copyToLocal = (value: string) => {
    if (!follow) return;
    try {
      local.setItem(storageKey, value);
    } catch {
      // The native file already holds it.
    }
  };
  if (current !== null && current !== old) copyToLocal(current);
  return {
    storage: {
      getItem: (key) => (key === storageKey ? current : local.getItem(key)),
      setItem: (_key, value) => {
        current = value;
        copyToLocal(value);
      },
    },
    saveDurably,
  };
}

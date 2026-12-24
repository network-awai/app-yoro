// Yoro's on-device ontology runtime: osdk/ (ontology.json, domain rules, Functions) behind the
// generated OSDK client. See src/awai-osdk/engine.ts.
import ir from "../../osdk/ontology.json" with { type: "json" };
import metadata from "../../osdk/ontology-metadata.json" with { type: "json" };
import { createOntologyStore, runQuery } from "../../osdk/ontology-runtime.mts";
import { RULES } from "../../osdk/domain-rules.mts";
import { ONTOLOGY_API_NAME, ONTOLOGY_RID } from "../../osdk/constants.mts";
import { LocalOntologyEngine, type EngineConfig } from "./awai-osdk/engine.ts";
import { describeError } from "./errors.ts";

export const STORAGE_KEY = "network.awai.yoro:ontology-journal";
/** The person using Yoro on this device: an opaque handle and their renrakusaki Person id. */
export const ME = "watashi";

export function createYoroEngine(opts: { storage?: EngineConfig["storage"]; saveDurably?: EngineConfig["saveDurably"]; now?: () => Date } = {}) {
  return new LocalOntologyEngine({
    ontologyRid: ONTOLOGY_RID,
    ontologyApiName: ONTOLOGY_API_NAME,
    displayName: "よろ",
    metadata: metadata as unknown as EngineConfig["metadata"],
    ir: ir as unknown as EngineConfig["ir"],
    createStore: () => createOntologyStore(ir as never, RULES, { upsert: ["archive-space", "edit-message"] }) as unknown as ReturnType<EngineConfig["createStore"]>,
    queries: {},
    runQuery: runQuery as unknown as EngineConfig["runQuery"],
    storageKey: STORAGE_KEY,
    storage: opts.storage,
    saveDurably: opts.saveDurably,
    now: opts.now,
    describeError,
  });
}
export const MY_PERSON_ID = "person-watashi";

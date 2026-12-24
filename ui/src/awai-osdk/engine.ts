// On-device ontology engine for the Awai standard apps (codex:awai-apps-ui-osdk).
//
// The UI talks only to the generated OSDK client (@osdk/client + @osdk/react). This engine is the
// client's transport: it answers the Foundry v2 REST calls the client makes (metadata, loadObjects,
// links, actions/apply, queries/execute) from this repository's own ontology runtime
// (osdk/ontology-runtime.mts + osdk/domain-rules.mts + osdk/functions.mts). Nothing leaves the device:
// the transport never calls the network, and the client's base URL is a placeholder origin.
//
// Storage: every executed action is appended to a journal in app-private storage (a native file under
// Tauri, WebView localStorage in a browser; see journal.ts). On start the journal is replayed through the
// same validation rules, so stored data is always data the ontology accepted. Default egress is off
// (Green-Cross ADR-2608130100): an action that asks for egress is refused, and secret-shaped values
// are refused before they are stored (Credential Cards ADR-0093).
import { createClient, type Client } from "@osdk/client";

export type Row = Record<string, unknown>;
export type Params = Record<string, unknown>;

/** The parts of osdk/ontology-runtime.mts the engine needs (same shape in every Awai app). */
export interface RuntimeStore {
  readonly objects: Readonly<Record<string, { apiName: string; primaryKey: string; properties: Readonly<Record<string, string>> }>>;
  readonly actions: Readonly<Record<string, { apiName: string; kind: "create" | "modify" | "delete"; objectType: string }>>;
  readonly view: { get(objectType: string, pk: string): Row | undefined; list(objectType: string): Row[] };
  apply(apiName: string, params: Params, opts: { mode: "VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE"; now: Date }): RuntimeResult;
  execute(apiName: string, params: Params, now: Date): RuntimeResult;
}
export type RuntimeResult =
  | { ok: true; kind: "create" | "modify" | "delete"; objectType: string; primaryKey: string; record?: Row }
  | { ok: false; code: string };

type QueryDataType =
  | { type: "string" | "integer" | "double" | "boolean" | "timestamp" }
  | { type: "object"; objectType: string }
  | { type: "list"; of: QueryDataType }
  | { type: "struct"; fields: Readonly<Record<string, QueryDataType>> };
export interface RuntimeQuery {
  readonly apiName: string;
  readonly displayName: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, { readonly dataType: QueryDataType; readonly required: boolean }>>;
  readonly output: QueryDataType;
}

/** Foundry OntologyFullMetadata as written by osdk/generate-sdk.mts (osdk/ontology-metadata.json). */
export interface WireMetadata {
  ontology?: { apiName?: string; rid?: string; displayName?: string; description?: string };
  objectTypes: Record<string, { objectType: { apiName: string; primaryKey: string; titleProperty?: string; properties: Record<string, unknown> }; linkTypes: Array<{ apiName: string; objectTypeApiName: string; cardinality: string }> }>;
  actionTypes: Record<string, unknown>;
}
/** The IR link definitions (osdk/ontology.json), used to traverse links between stored objects. */
interface IrLinks {
  ontology: { linkTypes?: Record<string, { linkType: { definition: { type: string; oneToMany?: { objectTypeRidOneSide: string; objectTypeRidManySide: string; oneToManyLinkMetadata: { apiName: string }; manyToOneLinkMetadata: { apiName: string }; oneSidePrimaryKeyToManySidePropertyMapping: Array<{ from: { apiName: string }; to: { apiName: string } }> } } } }> };
}

export interface EngineConfig {
  ontologyRid: string;
  ontologyApiName: string;
  displayName: string;
  metadata: WireMetadata;
  ir: IrLinks;
  createStore: () => RuntimeStore;
  queries: Readonly<Record<string, RuntimeQuery>>;
  runQuery: (q: RuntimeQuery, view: RuntimeStore["view"], params: Params) => unknown;
  /** Storage key of the action journal. Omit `storage` for an in-memory engine (tests). */
  storageKey: string;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** Resolves once the journal is on disk. When given, an action counts as done only after that. */
  saveDurably?: (journal: string) => Promise<void>;
  now?: () => Date;
  /** Japanese text for a rule code (RuleError) shown to the person. */
  describeError?: (code: string) => string;
}

export interface JournalEntry {
  readonly a: string; // action api name
  readonly p: Params; // parameters as validated
  readonly t: string; // ISO time the action ran
}

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{20,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
  /\blin_api_[A-Za-z0-9_]{16,}\b/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN (?:RSA |EC |ED25519 |OPENSSH )?PRIVATE KEY-----/,
];
const FORBIDDEN_KEYS = new Set(["privatekey", "private_key", "passphrase", "secret", "apikey", "api_key", "password", "token", "accesstoken", "access_token", "authorization", "cookie"]);

/** Green-Cross and Credential Cards guards, applied before any rule runs. */
export function guardParams(params: Params): string | null {
  if (params.egressPermitted === true) return "ADR-2608130100:EGRESS_REJECTED";
  for (const [k, v] of Object.entries(params)) {
    if (FORBIDDEN_KEYS.has(k.toLowerCase())) return `ADR-0093:FORBIDDEN_KEY:${k}`;
    if (typeof v === "string" && SECRET_PATTERNS.some((re) => re.test(v))) return `ADR-0093:SECRET_VALUE:${k}`;
  }
  return null;
}

/** Placeholder origin for the OSDK client. The engine's fetch answers it; nothing is sent. */
export const LOCAL_ORIGIN = "https://ontology.awai.invalid";

const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
const notFound = (errorName: string) => json({ errorCode: "NOT_FOUND", errorName, parameters: {} }, 404);

interface WhereNode {
  type: string;
  field?: string;
  propertyIdentifier?: { type: string; apiName?: string };
  value?: unknown;
}
interface ObjectSetNode {
  type: string;
  objectType?: string;
  objectSet?: ObjectSetNode;
  objectSets?: ObjectSetNode[];
  where?: WhereNode;
  link?: string;
  objects?: string[];
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

export class LocalOntologyEngine {
  readonly config: EngineConfig;
  readonly journal: JournalEntry[] = [];
  /** Journal entries the current rules refused on replay; kept in storage, never dropped. */
  readonly refusedOnReplay: Array<JournalEntry & { code: string }> = [];
  /** AWAI-4597 unreadable journal state. Original bytes stay untouched; writes fail closed. */
  readonly journalUnreadable: { code: string } | null;
  private store: RuntimeStore;
  private readonly listeners = new Set<(entry: JournalEntry) => void>();
  private readonly links = new Map<string, { from: string; to: string; fromProp: string; toProp: string }>();

  constructor(config: EngineConfig) {
    this.config = config;
    this.store = config.createStore();
    for (const { linkType } of Object.values(config.ir.ontology.linkTypes ?? {})) {
      const o = linkType.definition.oneToMany;
      if (!o || o.oneSidePrimaryKeyToManySidePropertyMapping.length !== 1) continue;
      const { from, to } = o.oneSidePrimaryKeyToManySidePropertyMapping[0];
      this.links.set(`${o.objectTypeRidOneSide}:${o.oneToManyLinkMetadata.apiName}`, { from: o.objectTypeRidOneSide, to: o.objectTypeRidManySide, fromProp: from.apiName, toProp: to.apiName });
      this.links.set(`${o.objectTypeRidManySide}:${o.manyToOneLinkMetadata.apiName}`, { from: o.objectTypeRidManySide, to: o.objectTypeRidOneSide, fromProp: to.apiName, toProp: from.apiName });
    }
    this.journalUnreadable = this.replay();
  }

  private now(): Date {
    return this.config.now ? this.config.now() : new Date();
  }

  private replay(): { code: string } | null {
    const raw = this.config.storage?.getItem(this.config.storageKey);
    if (!raw) return null;
    let entries: JournalEntry[];
    try {
      const parsed = JSON.parse(raw) as { schema?: string; entries?: JournalEntry[] };
      if (parsed.schema !== "awai.ontology-journal.v1" || !Array.isArray(parsed.entries)) throw new Error("schema");
      entries = parsed.entries;
    } catch {
      return { code: "ONTOLOGY_JOURNAL_UNREADABLE" };
    }
    for (const e of entries) {
      const r = this.store.execute(e.a, e.p, new Date(e.t));
      this.journal.push(e);
      if (!r.ok) this.refusedOnReplay.push({ ...e, code: r.code });
    }
    return null;
  }

  private serialize(entries: readonly JournalEntry[]): string {
    return JSON.stringify({ schema: "awai.ontology-journal.v1", entries });
  }

  private persist(): void {
    this.config.storage?.setItem(this.config.storageKey, this.serialize(this.journal));
  }

  subscribe(listener: (entry: JournalEntry) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get view(): RuntimeStore["view"] {
    return this.store.view;
  }

  /** VALIDATE_ONLY without writing anything. */
  validate(apiName: string, params: Params, now: Date = this.now()): RuntimeResult {
    if (this.journalUnreadable) return { ok: false, code: this.journalUnreadable.code };
    const guard = guardParams(params);
    if (guard) return { ok: false, code: guard };
    return this.store.apply(apiName, params, { mode: "VALIDATE_ONLY", now });
  }

  /** VALIDATE_ONLY, then VALIDATE_AND_EXECUTE (the runtime runs both), then journal the action. */
  execute(apiName: string, params: Params, now: Date = this.now()): RuntimeResult {
    if (this.journalUnreadable) return { ok: false, code: this.journalUnreadable.code };
    const guard = guardParams(params);
    if (guard) return { ok: false, code: guard };
    const result = this.store.execute(apiName, params, now);
    if (result.ok) {
      const entry: JournalEntry = { a: apiName, p: { ...params }, t: now.toISOString() };
      this.journal.push(entry);
      this.persist();
      for (const l of this.listeners) l(entry);
    }
    return result;
  }

  private commits: Promise<unknown> = Promise.resolve();

  /**
   * execute() for the person's actions: with `saveDurably` the journal including the action is on disk
   * before anything changes here, one action at a time. A failed write changes nothing (AWAI-4391).
   */
  commit(apiName: string, params: Params): Promise<RuntimeResult> {
    const { saveDurably } = this.config;
    if (!saveDurably) return Promise.resolve(this.execute(apiName, params));
    const run = this.commits.then(async (): Promise<RuntimeResult> => {
      const now = this.now();
      const checked = this.validate(apiName, params, now);
      if (!checked.ok) return checked;
      try {
        await saveDurably(this.serialize([...this.journal, { a: apiName, p: { ...params }, t: now.toISOString() }]));
      } catch {
        return { ok: false, code: "JOURNAL_NOT_SAVED" };
      }
      return this.execute(apiName, params, now);
    });
    this.commits = run.catch(() => undefined);
    return run;
  }

  query(apiName: string, params: Params): unknown {
    const q = this.config.queries[apiName];
    if (!q) throw new Error(`UNKNOWN_QUERY:${apiName}`);
    return this.config.runQuery(q, this.store.view, params);
  }

  // --- wire conversion -------------------------------------------------------------------------

  private toWire(objectType: string, row: Row): Row {
    const spec = this.store.objects[objectType];
    const meta = this.config.metadata.objectTypes[objectType]?.objectType;
    const pk = String(row[spec.primaryKey]);
    const title = meta?.titleProperty ? row[meta.titleProperty] : undefined;
    const out: Row = { __apiName: objectType, __primaryKey: pk, __title: title == null ? pk : String(title), __rid: `ri.awai.local.object.${objectType}.${pk}` };
    for (const [k, v] of Object.entries(row)) if (v !== undefined && v !== null && k in spec.properties) out[k] = v;
    return out;
  }

  private list(objectType: string): Array<{ type: string; row: Row }> {
    if (!this.store.objects[objectType]) return []; // imported types (other apps) hold no data here
    return this.store.view.list(objectType).map((row) => ({ type: objectType, row }));
  }

  private matches(row: Row, objectType: string, node?: WhereNode): boolean {
    if (!node) return true;
    if (node.type === "and") return (node.value as WhereNode[]).every((c) => this.matches(row, objectType, c));
    if (node.type === "or") return (node.value as WhereNode[]).some((c) => this.matches(row, objectType, c));
    if (node.type === "not") return !this.matches(row, objectType, node.value as WhereNode);
    const spec = this.store.objects[objectType];
    const field =
      node.propertyIdentifier?.type === "primaryKeyProperty" ? spec.primaryKey : node.propertyIdentifier?.apiName ?? node.field ?? "";
    const val = row[field];
    const want = node.value;
    switch (node.type) {
      case "eq":
        return val === want;
      case "in":
        return Array.isArray(want) && want.includes(val);
      case "gt":
        return val != null && compare(val, want) > 0;
      case "gte":
        return val != null && compare(val, want) >= 0;
      case "lt":
        return val != null && compare(val, want) < 0;
      case "lte":
        return val != null && compare(val, want) <= 0;
      case "isNull":
        return want ? val == null : val != null;
      case "startsWith":
      case "containsAllTermsInOrder":
        return typeof val === "string" && typeof want === "string" && (node.type === "startsWith" ? val.toLowerCase().startsWith(want.toLowerCase()) : val.toLowerCase().includes(want.toLowerCase()));
      case "containsAnyTerm":
      case "containsAllTerms": {
        if (typeof val !== "string" || typeof want !== "string") return false;
        const terms = want.toLowerCase().split(/\s+/).filter(Boolean);
        const hay = val.toLowerCase();
        return node.type === "containsAnyTerm" ? terms.some((t) => hay.includes(t)) : terms.every((t) => hay.includes(t));
      }
      default:
        throw new Error(`UNSUPPORTED_WHERE:${node.type}`);
    }
  }

  private traverse(sources: Array<{ type: string; row: Row }>, link: string): Array<{ type: string; row: Row }> {
    const out = new Map<string, { type: string; row: Row }>();
    for (const s of sources) {
      const l = this.links.get(`${s.type}:${link}`);
      if (!l) continue;
      const key = s.row[l.fromProp];
      if (key == null) continue;
      for (const t of this.list(l.to)) {
        if (t.row[l.toProp] === key) out.set(`${t.type}:${String(t.row[this.store.objects[t.type].primaryKey])}`, t);
      }
    }
    return [...out.values()];
  }

  private evaluate(node: ObjectSetNode | undefined): Array<{ type: string; row: Row }> {
    if (!node) return [];
    const key = (o: { type: string; row: Row }) => `${o.type}:${String(o.row[this.store.objects[o.type].primaryKey])}`;
    switch (node.type) {
      case "base":
        return this.list(node.objectType ?? "");
      case "filter":
        return this.evaluate(node.objectSet).filter((o) => this.matches(o.row, o.type, node.where));
      case "searchAround":
        return this.traverse(this.evaluate(node.objectSet), node.link ?? "");
      case "union": {
        const seen = new Map<string, { type: string; row: Row }>();
        for (const s of node.objectSets ?? []) for (const o of this.evaluate(s)) seen.set(key(o), o);
        return [...seen.values()];
      }
      case "intersect": {
        const lists = (node.objectSets ?? []).map((s) => this.evaluate(s));
        if (!lists.length) return [];
        const rest = lists.slice(1).map((l) => new Set(l.map(key)));
        return lists[0].filter((o) => rest.every((s) => s.has(key(o))));
      }
      case "subtract": {
        const lists = (node.objectSets ?? []).map((s) => this.evaluate(s));
        if (!lists.length) return [];
        const drop = new Set(lists.slice(1).flat().map(key));
        return lists[0].filter((o) => !drop.has(key(o)));
      }
      case "static": {
        const wanted = new Set(node.objects ?? []);
        return Object.keys(this.store.objects).flatMap((t) => this.list(t)).filter((o) => wanted.has(`ri.awai.local.object.${o.type}.${String(o.row[this.store.objects[o.type].primaryKey])}`));
      }
      default:
        throw new Error(`UNSUPPORTED_OBJECT_SET:${node.type}`);
    }
  }

  private page(items: Row[], body: { orderBy?: { fields?: Array<{ field: string; direction?: "asc" | "desc" }> }; pageSize?: number; pageToken?: string }) {
    const fields = body.orderBy?.fields ?? [];
    const sorted = fields.length
      ? [...items].sort((a, b) => {
          for (const { field, direction } of fields) {
            const av = a[field];
            const bv = b[field];
            if (av === bv) continue;
            if (av == null) return 1;
            if (bv == null) return -1;
            const c = compare(av, bv);
            if (c) return direction === "desc" ? -c : c;
          }
          return 0;
        })
      : items;
    const offset = Math.max(0, Number.parseInt(body.pageToken ?? "0", 10) || 0);
    const size = body.pageSize && body.pageSize > 0 ? body.pageSize : 1000;
    const data = sorted.slice(offset, offset + size);
    const next = offset + data.length;
    return { data, nextPageToken: next < sorted.length ? String(next) : undefined, totalCount: String(sorted.length) };
  }

  // --- Functions (query types) -----------------------------------------------------------------

  private wireDataType(t: QueryDataType): unknown {
    switch (t.type) {
      case "object":
        return { type: "object", objectApiName: t.objectType, objectTypeApiName: t.objectType };
      case "list":
        return { type: "array", subType: this.wireDataType(t.of) };
      case "struct":
        return { type: "struct", fields: Object.entries(t.fields).map(([name, f]) => ({ name, fieldType: this.wireDataType(f), required: true })) };
      default:
        return { type: t.type };
    }
  }

  queryTypeWire(q: RuntimeQuery) {
    return {
      apiName: q.apiName,
      displayName: q.displayName,
      description: q.description,
      rid: `ri.awai.local.query.${q.apiName}`,
      version: "1.0.0",
      parameters: Object.fromEntries(Object.entries(q.parameters).map(([k, p]) => [k, { dataType: this.wireDataType(p.dataType), description: "" }])),
      output: this.wireDataType(q.output),
    };
  }

  private wireValue(t: QueryDataType, v: unknown): unknown {
    if (v == null) return v;
    switch (t.type) {
      case "object": {
        if (typeof v === "string") return v;
        return String((v as Row)[this.store.objects[t.objectType].primaryKey]);
      }
      case "list":
        return (v as unknown[]).map((x) => this.wireValue(t.of, x));
      case "struct":
        return Object.fromEntries(Object.entries(t.fields).map(([k, f]) => [k, this.wireValue(f, (v as Row)[k])]));
      default:
        return v;
    }
  }

  // --- the transport ---------------------------------------------------------------------------

  readonly fetch: typeof fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url, LOCAL_ORIGIN);
    if (url.origin !== LOCAL_ORIGIN) throw new Error("ADR-2608130100:EGRESS_REJECTED"); // never leaves the device
    const method = request.method.toUpperCase();
    const raw = method === "GET" ? "" : await request.text();
    const body = (raw ? JSON.parse(raw) : {}) as Record<string, any>;
    const cfg = this.config;
    const path = url.pathname.replace(/^\/api/, "");
    if (method === "GET" && path === "/v2/ontologies") {
      return json({ data: [{ apiName: cfg.ontologyApiName, rid: cfg.ontologyRid, displayName: cfg.displayName, description: "" }] });
    }
    const prefix = `/v2/ontologies/${cfg.ontologyRid}`;
    const altPrefix = `/v2/ontologies/${cfg.ontologyApiName}`;
    const base = path.startsWith(prefix) ? prefix : path.startsWith(altPrefix) ? altPrefix : null;
    if (base === null) return notFound("OntologyNotFound");
    const rest = path.slice(base.length);
    const seg = rest.split("/").filter(Boolean).map(decodeURIComponent);
    try {
      if (method === "GET" && seg.length === 0) {
        return json({ apiName: cfg.ontologyApiName, rid: cfg.ontologyRid, displayName: cfg.displayName, description: "" });
      }
      if (method === "GET" && seg[0] === "objectTypes") {
        const meta = cfg.metadata.objectTypes[seg[1] ?? ""];
        if (!meta) return notFound("ObjectTypeNotFound");
        if (seg[2] === "fullMetadata") return json(meta);
        if (seg[2] === "outgoingLinkTypes") return json({ data: meta.linkTypes });
        return json(meta.objectType);
      }
      if (method === "GET" && seg[0] === "actionTypes") {
        const meta = cfg.metadata.actionTypes[seg[1] ?? ""];
        return meta ? json(meta) : notFound("ActionTypeNotFound");
      }
      if (method === "GET" && seg[0] === "queryTypes") {
        const q = cfg.queries[seg[1] ?? ""];
        return q ? json(this.queryTypeWire(q)) : notFound("QueryTypeNotFound");
      }
      if (method === "GET" && seg[0] === "interfaceTypes") return notFound("InterfaceTypeNotFound");
      if (method === "GET" && seg[0] === "objects") {
        const [, type, pk, links, link, linkedPk] = seg;
        if (!this.store.objects[type]) return notFound("ObjectTypeNotFound");
        if (pk === undefined) return json(this.page(this.list(type).map((o) => this.toWire(o.type, o.row)), { pageSize: Number(url.searchParams.get("pageSize")) || undefined, pageToken: url.searchParams.get("pageToken") ?? undefined }));
        const row = this.store.view.get(type, pk);
        if (!row) return notFound("ObjectNotFound");
        if (links !== "links") return json(this.toWire(type, row));
        const linked = this.traverse([{ type, row }], link ?? "").map((o) => this.toWire(o.type, o.row));
        if (linkedPk !== undefined) {
          const one = linked.find((o) => o.__primaryKey === linkedPk);
          return one ? json(one) : notFound("ObjectNotFound");
        }
        return json(this.page(linked, {}));
      }
      if (method === "POST" && seg[0] === "objectSets" && seg[1] === "loadObjects") {
        const items = this.evaluate(body.objectSet).map((o) => this.toWire(o.type, o.row));
        return json(this.page(items, body));
      }
      if (method === "POST" && seg[0] === "objectSets" && (seg[1] === "loadObjectsMultipleObjectTypes" || seg[1] === "loadObjectsOrInterfaces")) {
        const items = this.evaluate(body.objectSet).map((o) => this.toWire(o.type, o.row));
        return json({ ...this.page(items, body), interfaceToObjectTypeMappings: {}, interfaceToObjectTypeMappingsV2: {} });
      }
      if (method === "POST" && seg[0] === "objectSets" && seg[1] === "aggregate") {
        const items = this.evaluate(body.objectSet);
        return json({ accuracy: "ACCURATE", data: [{ group: {}, metrics: [{ name: "count", value: items.length }] }] });
      }
      if (method === "POST" && seg[0] === "actions" && (seg[2] === "apply" || seg[2] === "applyBatch")) {
        const apiName = seg[1];
        const requests: Params[] = seg[2] === "applyBatch" ? (body.requests ?? []).map((r: { parameters?: Params }) => r.parameters ?? {}) : [body.parameters ?? {}];
        const validateOnly = body.options?.mode === "VALIDATE_ONLY";
        const edits: Array<{ type: string; objectType: string; primaryKey: string }> = [];
        for (const params of requests) {
          const r = validateOnly ? this.validate(apiName, params) : await this.commit(apiName, params);
          if (!r.ok) {
            const message = cfg.describeError ? cfg.describeError(r.code) : r.code;
            return json({ validation: { result: "INVALID", submissionCriteria: [{ result: "INVALID", configuredFailureMessage: message }], parameters: {}, code: r.code } });
          }
          if (!validateOnly) edits.push({ type: r.kind === "create" ? "addObject" : r.kind === "modify" ? "modifyObject" : "deleteObject", objectType: r.objectType, primaryKey: r.primaryKey });
        }
        const validation = { result: "VALID", submissionCriteria: [], parameters: {} };
        if (validateOnly) return json({ validation });
        const count = (t: string) => edits.filter((e) => e.type === t).length;
        return json({
          validation,
          edits: { type: "edits", edits, addedObjectCount: count("addObject"), modifiedObjectsCount: count("modifyObject"), deletedObjectsCount: count("deleteObject"), addedLinksCount: 0, deletedLinksCount: 0 },
        });
      }
      if (method === "POST" && seg[0] === "queries" && seg[2] === "execute") {
        const q = cfg.queries[seg[1]];
        if (!q) return notFound("QueryNotFound");
        const value = this.config.runQuery(q, this.store.view, body.parameters ?? {});
        return json({ value: this.wireValue(q.output, value) });
      }
    } catch (err) {
      const code = (err as { code?: string }).code ?? (err as Error).message;
      return json({ errorCode: "INVALID_ARGUMENT", errorName: "LocalOntologyError", parameters: { code } }, 400);
    }
    return notFound("NotFound");
  };

  createClient(): Client {
    return createClient(LOCAL_ORIGIN, this.config.ontologyRid, async () => "awai-on-device", {}, this.fetch);
  }
}

// In-process executor for the compiled Maker IR (osdk/ontology.json).
//
// The standard apps bunsho, memo, ongaku, yoro and yotei each carry a copy of this executor; the
// other standard apps do not. It reads the action types from the IR itself, so the
// declared parameter types, required flags and allowed values cannot drift from the ontology:
//   - create actions (addObjectRule) need a new primary key, unless listed as upserts
//   - modify/delete actions need an existing object
// Every action must also have a domain rule (fail-closed when one is missing). A rule throws
// RuleError(code) to reject, and may return derived property values to store.
// VALIDATE_ONLY runs every check and writes nothing; VALIDATE_AND_EXECUTE then applies.

export class RuleError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
export const fail = (code: string): never => {
  throw new RuleError(code);
};

export type Row = Record<string, unknown>;
export type Params = Record<string, unknown>;
export type ExecutionMode = "VALIDATE_ONLY" | "VALIDATE_AND_EXECUTE";
export type ActionKind = "create" | "modify" | "delete";

export interface ParamSpec {
  readonly id: string;
  readonly type: string;
  readonly objectType?: string;
  readonly required: boolean;
  readonly oneOf?: readonly string[];
  readonly text?: { readonly minLength?: number; readonly maxLength?: number; readonly regex?: string };
  readonly range?: { readonly min?: number; readonly max?: number };
}
export interface ActionSpec {
  readonly apiName: string;
  readonly kind: ActionKind;
  readonly objectType: string;
  readonly objectParam?: string;
  readonly params: Readonly<Record<string, ParamSpec>>;
  readonly propertyValues: Readonly<Record<string, string>>;
}
export interface ObjectSpec {
  readonly apiName: string;
  readonly primaryKey: string;
  readonly properties: Readonly<Record<string, string>>;
}

export interface StoreView {
  get(objectType: string, pk: string): Row | undefined;
  list(objectType: string): Row[];
}
export interface RuleContext {
  readonly now: Date;
  readonly spec: ActionSpec;
  readonly target?: Row;
}
export type DomainRule = (params: Params, view: StoreView, ctx: RuleContext) => Row | void;

export type ActionResult =
  | { ok: true; mode: ExecutionMode; kind: ActionKind; objectType: string; primaryKey: string; record?: Row }
  | { ok: false; code: string };

type IrValue = { type?: string; [k: string]: unknown };
type Ir = {
  ontology: {
    objectTypes: Record<string, { objectType: { apiName: string; primaryKeys: string[]; propertyTypes: Record<string, { type: IrValue }> } }>;
    actionTypes: Record<string, { actionType: { actionTypeLogic: { logic: { rules: Array<Record<string, any>> }; validation: { parameterValidations: Record<string, any> } }; metadata: { apiName: string; parameters: Record<string, { type: IrValue }> } } }>;
  };
};

const scalar = (t: IrValue | undefined) => (t?.type === "objectReference" ? "objectReference" : String(t?.type ?? "unknown"));

export function loadObjectSpecs(ir: Ir): Record<string, ObjectSpec> {
  const out: Record<string, ObjectSpec> = {};
  for (const [apiName, { objectType }] of Object.entries(ir.ontology.objectTypes)) {
    if (objectType.primaryKeys.length !== 1) throw new Error(`${apiName}: expected exactly one primary key`);
    out[apiName] = {
      apiName,
      primaryKey: objectType.primaryKeys[0],
      properties: Object.fromEntries(Object.entries(objectType.propertyTypes).map(([k, v]) => [k, scalar(v.type)])),
    };
  }
  return out;
}

function paramSpec(id: string, type: IrValue, validation: any): ParamSpec {
  const v = validation?.defaultValidation?.validation ?? {};
  const allowed = v.allowedValues ?? {};
  const spec: { -readonly [K in keyof ParamSpec]: ParamSpec[K] } = { id, type: scalar(type), required: v.required?.type === "required" };
  if (type?.type === "objectReference") spec.objectType = (type as any).objectReference?.objectTypeId;
  if (allowed.type === "oneOf") spec.oneOf = allowed.oneOf.oneOf.labelledValues.map((lv: any) => String(lv.value[lv.value.type]));
  if (allowed.type === "text") {
    const t = allowed.text?.text ?? allowed.text ?? {};
    spec.text = {
      minLength: t.minimumLength?.value ?? t.minLength,
      maxLength: t.maximumLength?.value ?? t.maxLength,
      regex: t.regex?.regex ?? t.regex,
    };
  }
  if (allowed.type === "range") {
    const r = allowed.range?.range ?? allowed.range ?? {};
    const num = (x: any) => (x == null ? undefined : Number(x.value ?? x[x.type] ?? x));
    spec.range = { min: num(r.minimum ?? r.min), max: num(r.maximum ?? r.max) };
  }
  return spec;
}

export function loadActionSpecs(ir: Ir): Record<string, ActionSpec> {
  const out: Record<string, ActionSpec> = {};
  for (const [apiName, { actionType }] of Object.entries(ir.ontology.actionTypes)) {
    const rules = actionType.actionTypeLogic.logic.rules;
    if (rules.length !== 1) throw new Error(`${apiName}: expected exactly one logic rule`);
    const rule = rules[0];
    const params: Record<string, ParamSpec> = {};
    for (const [id, p] of Object.entries(actionType.metadata.parameters)) {
      params[id] = paramSpec(id, p.type, actionType.actionTypeLogic.validation.parameterValidations[id]);
    }
    const pv = (m: Record<string, any> | undefined) =>
      Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => v?.type === "parameterId").map(([k, v]) => [k, v.parameterId as string]));
    if (rule.type === "addObjectRule") {
      out[apiName] = { apiName, kind: "create", objectType: rule.addObjectRule.objectTypeId, params, propertyValues: pv(rule.addObjectRule.propertyValues) };
    } else if (rule.type === "modifyObjectRule") {
      const objectParam = rule.modifyObjectRule.objectToModify as string;
      out[apiName] = { apiName, kind: "modify", objectType: params[objectParam]!.objectType!, objectParam, params, propertyValues: pv(rule.modifyObjectRule.propertyValues) };
    } else if (rule.type === "deleteObjectRule") {
      const objectParam = rule.deleteObjectRule.objectToDelete as string;
      out[apiName] = { apiName, kind: "delete", objectType: params[objectParam]!.objectType!, objectParam, params, propertyValues: {} };
    } else {
      throw new Error(`${apiName}: unsupported rule ${String(rule.type)} (fail-closed)`);
    }
  }
  return out;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function checkParam(spec: ParamSpec, value: unknown): void {
  if (value === undefined || value === null || value === "") {
    if (spec.required) fail(`PARAM_REQUIRED:${spec.id}`);
    return;
  }
  switch (spec.type) {
    case "string":
    case "objectReference":
      if (typeof value !== "string") fail(`PARAM_TYPE:${spec.id}`);
      break;
    case "integer":
    case "long":
      if (!Number.isInteger(value)) fail(`PARAM_TYPE:${spec.id}`);
      break;
    case "double":
      if (typeof value !== "number" || !Number.isFinite(value)) fail(`PARAM_TYPE:${spec.id}`);
      break;
    case "boolean":
      if (typeof value !== "boolean") fail(`PARAM_TYPE:${spec.id}`);
      break;
    case "timestamp":
      if (typeof value !== "string" || !ISO_INSTANT.test(value) || !Number.isFinite(Date.parse(value))) fail(`PARAM_TYPE:${spec.id}`);
      break;
    default:
      fail(`PARAM_UNSUPPORTED_TYPE:${spec.id}`);
  }
  if (spec.oneOf && !spec.oneOf.includes(String(value))) fail(`PARAM_NOT_ALLOWED:${spec.id}`);
  if (spec.text && typeof value === "string") {
    if (spec.text.minLength !== undefined && value.length < spec.text.minLength) fail(`PARAM_TOO_SHORT:${spec.id}`);
    if (spec.text.maxLength !== undefined && value.length > spec.text.maxLength) fail(`PARAM_TOO_LONG:${spec.id}`);
    if (spec.text.regex !== undefined && !new RegExp(spec.text.regex).test(value)) fail(`PARAM_PATTERN:${spec.id}`);
  }
  if (spec.range && typeof value === "number") {
    if (spec.range.min !== undefined && value < spec.range.min) fail(`PARAM_BELOW_MIN:${spec.id}`);
    if (spec.range.max !== undefined && value > spec.range.max) fail(`PARAM_ABOVE_MAX:${spec.id}`);
  }
}

export function createOntologyStore(ir: Ir, rules: Readonly<Record<string, DomainRule>>, opts: { upsert?: readonly string[] } = {}) {
  const upsert = new Set(opts.upsert ?? []);
  const objects = loadObjectSpecs(ir);
  const actions = loadActionSpecs(ir);
  const missing = Object.keys(actions).filter((a) => typeof rules[a] !== "function");
  if (missing.length) throw new Error(`Actions without a domain rule (fail-closed): ${missing.join(", ")}`);
  const extra = Object.keys(rules).filter((a) => !(a in actions));
  if (extra.length) throw new Error(`Domain rules for undeclared actions: ${extra.join(", ")}`);
  const badUpsert = [...upsert].filter((a) => actions[a]?.kind !== "create");
  if (badUpsert.length) throw new Error(`Upserts must be create actions: ${badUpsert.join(", ")}`);

  const data = new Map<string, Map<string, Row>>(Object.keys(objects).map((k) => [k, new Map()]));
  const view: StoreView = {
    get: (t, pk) => {
      const row = data.get(t)?.get(pk);
      return row ? { ...row } : undefined;
    },
    list: (t) => [...(data.get(t)?.values() ?? [])].map((r) => ({ ...r })),
  };

  function apply(apiName: string, params: Params, opts: { mode: ExecutionMode; now: Date }): ActionResult {
    const spec = actions[apiName];
    if (!spec) return { ok: false, code: "UNKNOWN_ACTION" };
    try {
      for (const k of Object.keys(params)) if (!(k in spec.params)) fail(`PARAM_UNDECLARED:${k}`);
      for (const p of Object.values(spec.params)) checkParam(p, params[p.id]);
      const object = objects[spec.objectType];
      if (!object) fail(`UNKNOWN_OBJECT_TYPE:${spec.objectType}`);
      const store = data.get(spec.objectType)!;
      let target: Row | undefined;
      let pk: string;
      if (spec.kind === "create") {
        pk = String(params[spec.propertyValues[object.primaryKey] ?? object.primaryKey] ?? "");
        if (!pk) fail("PRIMARY_KEY_REQUIRED");
        if (store.has(pk)) {
          if (!upsert.has(apiName)) fail("DUPLICATE_PRIMARY_KEY");
          target = store.get(pk);
        }
      } else {
        pk = String(params[spec.objectParam!] ?? "");
        target = store.get(pk);
        if (!target) fail("OBJECT_NOT_FOUND");
      }
      const derived = rules[apiName](params, view, { now: opts.now, spec, target: target ? { ...target } : undefined }) ?? {};
      for (const k of Object.keys(derived)) if (!(k in object.properties)) fail(`RULE_UNDECLARED_PROPERTY:${k}`);
      if (opts.mode === "VALIDATE_ONLY") return { ok: true, mode: opts.mode, kind: spec.kind, objectType: spec.objectType, primaryKey: pk };
      if (spec.kind === "delete") {
        store.delete(pk);
        return { ok: true, mode: opts.mode, kind: spec.kind, objectType: spec.objectType, primaryKey: pk };
      }
      const values: Row = {};
      for (const [prop, paramId] of Object.entries(spec.propertyValues)) if (params[paramId] !== undefined) values[prop] = params[paramId];
      const record: Row = { ...(target ?? {}), ...values, ...derived, [object.primaryKey]: pk };
      store.set(pk, record);
      return { ok: true, mode: opts.mode, kind: spec.kind, objectType: spec.objectType, primaryKey: pk, record: { ...record } };
    } catch (err) {
      if (err instanceof RuleError) return { ok: false, code: err.code };
      throw err;
    }
  }

  /** VALIDATE_ONLY, then VALIDATE_AND_EXECUTE with the same parameters. */
  function execute(apiName: string, params: Params, now: Date): ActionResult {
    const dry = apply(apiName, params, { mode: "VALIDATE_ONLY", now });
    return dry.ok ? apply(apiName, params, { mode: "VALIDATE_AND_EXECUTE", now }) : dry;
  }

  return { objects, actions, view, apply, execute };
}

export type OntologyStore = ReturnType<typeof createOntologyStore>;

export type QueryDataType =
  | { type: "string" | "integer" | "double" | "boolean" | "timestamp" }
  | { type: "object"; objectType: string }
  | { type: "list"; of: QueryDataType }
  | { type: "struct"; fields: Readonly<Record<string, QueryDataType>> };

export interface QueryTypeSpec {
  readonly apiName: string;
  readonly displayName: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, { readonly dataType: QueryDataType; readonly required: boolean }>>;
  readonly output: QueryDataType;
}
export interface QueryType<P extends Params = Params, R = unknown> extends QueryTypeSpec {
  run(view: StoreView, params: P): R;
}
export function defineQuery<P extends Params, R>(q: QueryType<P, R>): QueryType<P, R> {
  return q;
}
export function runQuery<P extends Params, R>(q: QueryType<P, R>, view: StoreView, params: P): R {
  for (const k of Object.keys(params)) if (!(k in q.parameters)) fail(`QUERY_PARAM_UNDECLARED:${k}`);
  for (const [id, p] of Object.entries(q.parameters)) {
    const v = params[id];
    if (v === undefined || v === null) {
      if (p.required) fail(`QUERY_PARAM_REQUIRED:${id}`);
      continue;
    }
    const t = p.dataType.type;
    if (t === "string" && typeof v !== "string") fail(`QUERY_PARAM_TYPE:${id}`);
    if ((t === "integer" || t === "double") && typeof v !== "number") fail(`QUERY_PARAM_TYPE:${id}`);
    if (t === "boolean" && typeof v !== "boolean") fail(`QUERY_PARAM_TYPE:${id}`);
    if (t === "timestamp" && (typeof v !== "string" || !ISO_INSTANT.test(v))) fail(`QUERY_PARAM_TYPE:${id}`);
  }
  return q.run(view, params);
}

export const ms = (iso: unknown): number => {
  const t = typeof iso === "string" ? Date.parse(iso) : Number.NaN;
  if (!Number.isFinite(t)) fail("INVALID_TIME");
  return t;
};

export const OPAQUE_HANDLE = /^[a-z0-9][a-z0-9-]{2,62}[a-z0-9]$/;
const CONTACT_DATA = /[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d\s().-]{8,}\d/;
export function assertOpaqueHandle(value: unknown, code = "HANDLE_NOT_OPAQUE"): void {
  if (typeof value !== "string" || !OPAQUE_HANDLE.test(value) || /\d{7,}/.test(value)) fail(code);
}
export function assertNoContactData(value: unknown, code = "TEXT_CONTAINS_CONTACT_DATA"): void {
  if (typeof value === "string" && CONTACT_DATA.test(value)) fail(code);
}

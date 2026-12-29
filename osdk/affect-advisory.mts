// Default-OFF, strictly opt-in Affect Signal conversation advisory contract for network-awai/app-yoro.
// Scope: codex:AWAI-4619-yoro (AWAI-4619, parent AWAI-4617), aligned with cloud-itonami/itonami ADR-0037 (PR #375).
// Pure TypeScript with zero node:* imports and erasableSyntaxOnly compatibility so it runs in Node 24, WebView, and Vite.
//
// Epistemic and governance guarantees:
// - Default enabled: false (explicit opt-in + complete KOTOBA-164 consentScope required).
// - EU AI Act Art. 5(1)(f) prohibited contexts fail closed (CONTEXT_PROHIBITED).
// - License fail-closed allowlist: commercial-safe non-Hume models only; expressive TTS candidates are isolated by role.
// - Digest-only ADR-0093 output: SHA-256 content digest + opaque ref IDs only; zero raw chat bodies, audio, secrets, or PII.
// - Strict separation between observed measurements and hypothesis emotion estimates.
// - proposalOnly: true, authorityMutated: false, userRankingMutated: false (ADR-0022 / ADR-2611071400), blocksMessageSend: false.
// - Offline/disabled states degrade cleanly to status: "unavailable" without blocking chat flows.
import { containsSecretText } from "./murakumo.mts";

export const AFFECT_ADVISORY_SCOPE = "codex:AWAI-4619-yoro" as const;
export const AFFECT_ADVISORY_LINEAR = "AWAI-4619" as const;
export const AFFECT_ADVISORY_PARENT_LINEAR = "AWAI-4617" as const;
export const AFFECT_ADVISORY_ADR = "ADR-0037" as const;
export const AFFECT_ADVISORY_TAXONOMY_REFERENCE =
  "Cowen & Keltner / GoEmotions (Apache-2.0) / Hume docs reference only" as const;
export const DEFAULT_YORO_AFFECT_MODEL_ID = "murakumo:qwen4-35b-a3b" as const;
export const DEFAULT_YORO_AFFECT_ADVISORY_ENABLED = false as const;
export const AFFECT_ADVISORY_MAX_AGE_MS = 30 * 60 * 1000;
export const AFFECT_ADVISORY_DISAGREEMENT_THRESHOLD = 0.35;

export type AffectModality = "text" | "audio" | "image" | "video";
export type AffectPerspective = "expressed" | "perceived-hypothesis";
export type AffectModelRole = "affect-analysis" | "expressive-tts" | "blocked";

export const AFFECT_PROHIBITED_CONTEXTS = [
  "workplace-monitoring",
  "education-monitoring",
  "forensic-lie-detection",
  "credit-or-reward-scoring",
] as const;

export const AFFECT_ALLOWED_CONTEXTS = [
  "self-communication-aid",
  "public-media-analysis",
  "authoring-expression-check",
  "consented-inbox-triage-aid",
] as const;

export type AffectProhibitedContext = (typeof AFFECT_PROHIBITED_CONTEXTS)[number];
export type AffectAllowedContext = (typeof AFFECT_ALLOWED_CONTEXTS)[number];
export type AffectContext = AffectAllowedContext | AffectProhibitedContext;

export interface AffectConsentScope {
  readonly reversible: boolean;
  readonly externalTransmission: boolean;
  readonly piiIncluded: boolean;
  readonly impactScope: string;
}

export const AFFECT_ADVISORY_FAIL_CODES = [
  "ADVISORY_DISABLED",
  "LICENSE_GATE_FAILED",
  "UNKNOWN_MODEL",
  "INVALID_MODEL_ROLE",
  "CONTEXT_PROHIBITED",
  "CONSENT_REQUIRED",
  "EGRESS_FORBIDDEN",
  "SECRET_OR_PII_FORBIDDEN",
  "RAW_CONTENT_FORBIDDEN",
  "OBSERVED_HYPOTHESIS_CONFLATION",
  "FORENSIC_TRUTH_CLAIM_FORBIDDEN",
  "INVALID_BOUNDS",
  "RUNTIME_OFFLINE",
  "NO_SIGNALS",
  "STALE_OR_FUTURE_TIMESTAMP",
] as const;

export type AffectAdvisoryFailCode = (typeof AFFECT_ADVISORY_FAIL_CODES)[number];

export class AffectAdvisoryGateError extends Error {
  readonly code: AffectAdvisoryFailCode;
  constructor(code: AffectAdvisoryFailCode, message: string) {
    super(message);
    this.name = "AffectAdvisoryGateError";
    this.code = code;
  }
}

export interface AffectModelProfile {
  readonly modelId: string;
  readonly displayName: string;
  readonly role: AffectModelRole;
  readonly modality: AffectModality | "multimodal";
  readonly license: string;
  readonly commercialAllowed: boolean;
  readonly licenseGatePassed: boolean;
  readonly attributionRequired: boolean;
  readonly egressRequired: boolean;
  readonly notes: string;
}

export const YORO_AFFECT_MODEL_REGISTRY: readonly AffectModelProfile[] = [
  // Allowed commercial-safe non-Hume affect-analysis models (5)
  {
    modelId: "murakumo:qwen4-35b-a3b",
    displayName: "Murakumo Qwen4 35B A3B",
    role: "affect-analysis",
    modality: "text",
    license: "local-fleet (owned inference, no external API)",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Primary text/multilingual advisory model on the owned local fleet.",
  },
  {
    modelId: "qwen:qwen2.5-omni-7b",
    displayName: "Qwen2.5-Omni 7B",
    role: "affect-analysis",
    modality: "multimodal",
    license: "Apache-2.0",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Commercial-safe 7B multimodal affect-analysis adapter candidate (3B variant is blocked).",
  },
  {
    modelId: "openbmb:minicpm-o-2.6",
    displayName: "MiniCPM-o 2.6",
    role: "affect-analysis",
    modality: "multimodal",
    license: "Apache-2.0",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Commercial-safe multimodal affect-analysis candidate.",
  },
  {
    modelId: "openbmb:minicpm-o-4.5",
    displayName: "MiniCPM-o 4.5",
    role: "affect-analysis",
    modality: "multimodal",
    license: "Apache-2.0",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Commercial-safe multimodal affect-analysis candidate.",
  },
  {
    modelId: "samlowe:roberta-base-go_emotions",
    displayName: "RoBERTa base GoEmotions",
    role: "affect-analysis",
    modality: "text",
    license: "MIT",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "English multi-label text classifier; MIT code with GoEmotions provenance note.",
  },

  // Allowed expressive voice TTS candidates (3; never accepted as affect-analysis signal models)
  {
    modelId: "resemble:chatterbox-multilingual",
    displayName: "Chatterbox Multilingual",
    role: "expressive-tts",
    modality: "audio",
    license: "MIT",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Expressive multilingual voice synthesis candidate; TTS output role only.",
  },
  {
    modelId: "funaudio:cosyvoice3-0.5b",
    displayName: "CosyVoice3 0.5B",
    role: "expressive-tts",
    modality: "audio",
    license: "Apache-2.0",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Expressive voice synthesis candidate; TTS output role only.",
  },
  {
    modelId: "qwen:qwen3-tts",
    displayName: "Qwen3-TTS",
    role: "expressive-tts",
    modality: "audio",
    license: "Apache-2.0",
    commercialAllowed: true,
    licenseGatePassed: true,
    attributionRequired: false,
    egressRequired: false,
    notes: "Expressive voice synthesis candidate; TTS output role only.",
  },

  // Explicitly blocked models (11; fail closed)
  {
    modelId: "hume:expression-measurement-api",
    displayName: "Hume Expression Measurement API",
    role: "blocked",
    modality: "multimodal",
    license: "proprietary SaaS (owner directive excluded)",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: true,
    notes: "Reference taxonomy only. Zero external SaaS calls.",
  },
  {
    modelId: "gftd:lg-hume-oka-student",
    displayName: "GFTD Oka student (Hume-derived)",
    role: "blocked",
    modality: "audio",
    license: "GFTD boundary + Hume sunset 2026-06-14",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: true,
    notes: "Excluded by GFTD boundary and model sunset.",
  },
  {
    modelId: "ids-cv:wrime",
    displayName: "WRIME",
    role: "blocked",
    modality: "image",
    license: "CC BY-NC-ND 4.0",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Non-commercial, no derivatives. Research only.",
  },
  {
    modelId: "qwen:qwen2.5-omni-3b",
    displayName: "Qwen2.5-Omni 3B",
    role: "blocked",
    modality: "multimodal",
    license: "Qwen Research License (non-commercial)",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "3B checkpoint carries a non-commercial research license; use qwen:qwen2.5-omni-7b instead.",
  },
  {
    modelId: "audeering:opensmile-egemaps",
    displayName: "openSMILE eGeMAPS",
    role: "blocked",
    modality: "audio",
    license: "audEERING proprietary NC license",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Proprietary non-commercial license. Research only.",
  },
  {
    modelId: "audeering:wav2vec2-msp-dim",
    displayName: "wav2vec2 MSP-DIM",
    role: "blocked",
    modality: "audio",
    license: "CC BY-NC-SA 4.0",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Non-commercial share-alike. Research only.",
  },
  {
    modelId: "usc:libreface",
    displayName: "LibreFace",
    role: "blocked",
    modality: "image",
    license: "USC Research License",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Research license. Research only.",
  },
  {
    modelId: "py-feat:detector-v2",
    displayName: "Py-Feat detector v2",
    role: "blocked",
    modality: "image",
    license: "CC BY-NC 4.0 (pretrained weights)",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Non-commercial pretrained weights. Research only.",
  },
  {
    modelId: "funaudio:emotion2vec-plus",
    displayName: "emotion2vec+",
    role: "blocked",
    modality: "audio",
    license: "FunASR custom model license",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Requires explicit commercial clearance before any commercial use.",
  },
  {
    modelId: "humanmllm:r1-omni",
    displayName: "R1-Omni",
    role: "blocked",
    modality: "multimodal",
    license: "Research-only / non-commercial dataset provenance",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Blocked fail-closed due to research-only / non-commercial provenance.",
  },
  {
    modelId: "affectgpt:qwen2.5-7b",
    displayName: "AffectGPT Qwen2.5-7B",
    role: "blocked",
    modality: "multimodal",
    license: "Research-only / non-commercial weights & data",
    commercialAllowed: false,
    licenseGatePassed: false,
    attributionRequired: false,
    egressRequired: false,
    notes: "Blocked fail-closed due to research-only / non-commercial weights and data.",
  },
] as const;

const MODEL_BY_ID = new Map<string, AffectModelProfile>(
  YORO_AFFECT_MODEL_REGISTRY.map((profile) => [profile.modelId, profile]),
);

const PROHIBITED_CONTEXT_SET = new Set<string>(AFFECT_PROHIBITED_CONTEXTS);
const ALLOWED_CONTEXT_SET = new Set<string>(AFFECT_ALLOWED_CONTEXTS);

// Pure-TS FIPS 180-4 SHA-256 (synchronous, zero dependencies, runs in Node, browser/WebView, and Vite).
const SHA256_H0 = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const textEncoder = new TextEncoder();

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256Hex(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? textEncoder.encode(input) : input;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const buffer = new Uint8Array(paddedLength);
  buffer.set(bytes, 0);
  buffer[bytes.length] = 0x80;

  const view = new DataView(buffer.buffer);
  const bitLengthHigh = Math.floor(bytes.length / 0x20000000);
  const bitLengthLow = (bytes.length << 3) >>> 0;
  view.setUint32(paddedLength - 8, bitLengthHigh, false);
  view.setUint32(paddedLength - 4, bitLengthLow, false);

  let h0 = SHA256_H0[0]!;
  let h1 = SHA256_H0[1]!;
  let h2 = SHA256_H0[2]!;
  let h3 = SHA256_H0[3]!;
  let h4 = SHA256_H0[4]!;
  let h5 = SHA256_H0[5]!;
  let h6 = SHA256_H0[6]!;
  let h7 = SHA256_H0[7]!;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const wi15 = w[i - 15]!;
      const wi2 = w[i - 2]!;
      const s0 = rotr(wi15, 7) ^ rotr(wi15, 18) ^ (wi15 >>> 3);
      const s1 = rotr(wi2, 17) ^ rotr(wi2, 19) ^ (wi2 >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i]! + w[i]!) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((word) => word.toString(16).padStart(8, "0"))
    .join("");
}

export function computeAffectContentDigest(content: string | Uint8Array): string {
  return `sha256:${sha256Hex(content)}`;
}

// ADR-0093 digest-only and PII/secret guards.
const CONTACT_PII_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d\s().-]{8,}\d/;
const DIGEST_PATTERN = /^(?:sha256:)?[0-9a-f]{64}$/i;
const ISO_INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_GUARD_DEPTH = 12;

const FORBIDDEN_RAW_CONTENT_KEYS = new Set([
  "rawbody",
  "rawtext",
  "rawmessage",
  "bodytext",
  "messagetext",
  "messagebody",
  "rawaudio",
  "voiceaudio",
  "audiobytes",
  "rawmedia",
  "faceframes",
  "framedata",
  "transcript",
  "prompt",
  "chathistory",
]);

const FORBIDDEN_CREDENTIAL_KEYS = new Set([
  "privatekey",
  "private_key",
  "passphrase",
  "secret",
  "apikey",
  "api_key",
  "humeapikey",
  "hume_api_key",
  "password",
  "token",
  "accesstoken",
  "access_token",
  "authorization",
  "cookie",
]);

function containsContactPii(value: string): boolean {
  return CONTACT_PII_PATTERN.test(value);
}

function hasForbiddenRawContentKey(value: unknown, seen: Set<object> = new Set(), depth = 0): boolean {
  if (depth > MAX_GUARD_DEPTH || value === null || typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenRawContentKey(item, seen, depth + 1));
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_RAW_CONTENT_KEYS.has(key.toLowerCase())) return true;
    if (hasForbiddenRawContentKey(entry, seen, depth + 1)) return true;
  }
  return false;
}

function isSafeStructuredField(key: string | undefined, value: string): boolean {
  if (key === "contentDigest") return DIGEST_PATTERN.test(value.trim());
  if (key === "observedAt") return ISO_INSTANT_PATTERN.test(value.trim());
  if (key === "modelVersion") return ISO_DATE_PATTERN.test(value.trim());
  return false;
}

function hasSecretOrPii(value: unknown, seen: Set<object> = new Set(), depth = 0, parentKey?: string): boolean {
  if (depth > MAX_GUARD_DEPTH || value === null || value === undefined) return false;
  if (typeof value === "string") {
    if (containsSecretText(value)) return true;
    return isSafeStructuredField(parentKey, value) ? false : containsContactPii(value);
  }
  if (typeof value !== "object") return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.some((item) => hasSecretOrPii(item, seen, depth + 1));
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_CREDENTIAL_KEYS.has(key.toLowerCase())) return true;
    if (hasSecretOrPii(entry, seen, depth + 1, key)) return true;
  }
  return false;
}

function normalizeDigest(digest: unknown): string | null {
  if (typeof digest !== "string" || !DIGEST_PATTERN.test(digest.trim())) return null;
  return `sha256:${digest.trim().replace(/^sha256:/i, "").toLowerCase()}`;
}

function assertOpaqueRef(label: string, value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", `${label} must be a non-empty opaque reference id`);
  }
  const trimmed = value.trim();
  if (containsSecretText(trimmed) || containsContactPii(trimmed)) {
    throw new AffectAdvisoryGateError("SECRET_OR_PII_FORBIDDEN", `ADR-0093: ${label} must not contain secrets or PII`);
  }
  return trimmed;
}

function sanitizeRefForOutput(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "redacted-ref";
  const trimmed = value.trim();
  if (containsSecretText(trimmed) || containsContactPii(trimmed)) return "redacted-ref";
  return trimmed;
}

export interface AffectLicenseCheck {
  readonly modelId: string;
  readonly known: boolean;
  readonly role: AffectModelRole | "unknown";
  readonly licenseGatePassed: boolean;
  readonly commercialAllowed: boolean;
  readonly attributionRequired: boolean;
  readonly reason: string;
}

export function checkAffectModelLicense(modelId: string): AffectLicenseCheck {
  const normalized = typeof modelId === "string" ? modelId.trim() : "";
  const profile = MODEL_BY_ID.get(normalized);
  if (!profile) {
    return {
      modelId: normalized,
      known: false,
      role: "unknown",
      licenseGatePassed: false,
      commercialAllowed: false,
      attributionRequired: false,
      reason: "unknown model id fails closed",
    };
  }
  return {
    modelId: profile.modelId,
    known: true,
    role: profile.role,
    licenseGatePassed: profile.licenseGatePassed,
    commercialAllowed: profile.commercialAllowed,
    attributionRequired: profile.attributionRequired,
    reason: profile.licenseGatePassed
      ? profile.role === "expressive-tts"
        ? "commercial-safe expressive voice TTS candidate on the allowlist"
        : "commercial-safe non-Hume affect-analysis model on the allowlist"
      : "blocked by the license gate (non-commercial, unverified, or owner-excluded)",
  };
}

export function validateExpressiveVoiceCandidate(modelId: string): AffectLicenseCheck & { readonly validForTts: boolean } {
  const check = checkAffectModelLicense(modelId);
  const validForTts = check.known && check.licenseGatePassed && check.commercialAllowed && check.role === "expressive-tts";
  return {
    ...check,
    validForTts,
    reason: validForTts
      ? check.reason
      : check.known && check.licenseGatePassed
        ? `model '${check.modelId}' is not registered as an expressive-tts candidate`
        : check.reason,
  };
}

export interface AffectContextCheck {
  readonly allowed: boolean;
  readonly context: string;
  readonly prohibited: boolean;
  readonly code: "ALLOWED" | "CONTEXT_PROHIBITED" | "CONSENT_REQUIRED" | "EGRESS_FORBIDDEN" | "SECRET_OR_PII_FORBIDDEN";
  readonly reason: string;
}

export function checkAffectContextAllowed(
  context: string | null | undefined,
  consent?: AffectConsentScope | null,
): AffectContextCheck {
  const normalizedContext = typeof context === "string" ? context.trim() : "";
  if (PROHIBITED_CONTEXT_SET.has(normalizedContext)) {
    return {
      allowed: false,
      context: normalizedContext,
      prohibited: true,
      code: "CONTEXT_PROHIBITED",
      reason: "prohibited under EU AI Act Article 5(1)(f) and ADR-0022",
    };
  }
  if (!normalizedContext || !ALLOWED_CONTEXT_SET.has(normalizedContext)) {
    return {
      allowed: false,
      context: normalizedContext,
      prohibited: false,
      code: "CONSENT_REQUIRED",
      reason: "missing or unknown context fails closed",
    };
  }
  if (
    !consent ||
    typeof consent.reversible !== "boolean" ||
    consent.reversible !== true ||
    typeof consent.externalTransmission !== "boolean" ||
    typeof consent.piiIncluded !== "boolean" ||
    typeof consent.impactScope !== "string" ||
    consent.impactScope.trim() === ""
  ) {
    return {
      allowed: false,
      context: normalizedContext,
      prohibited: false,
      code: "CONSENT_REQUIRED",
      reason: "complete KOTOBA-164 consentScope is required (reversible: true, externalTransmission, piiIncluded, non-empty impactScope)",
    };
  }
  if (consent.piiIncluded || containsSecretText(consent.impactScope) || containsContactPii(consent.impactScope)) {
    return {
      allowed: false,
      context: normalizedContext,
      prohibited: false,
      code: "SECRET_OR_PII_FORBIDDEN",
      reason: "ADR-0093: PII and secrets are excluded from affect advisory consent records",
    };
  }
  if (consent.externalTransmission) {
    return {
      allowed: false,
      context: normalizedContext,
      prohibited: false,
      code: "EGRESS_FORBIDDEN",
      reason: "ADR-2608130100: egressOff requires externalTransmission=false",
    };
  }
  return {
    allowed: true,
    context: normalizedContext,
    prohibited: false,
    code: "ALLOWED",
    reason: "consented transparent context with a complete KOTOBA-164 consentScope",
  };
}

export interface SemanticSpaceDimension {
  readonly id: string;
  readonly ja: string;
  readonly en: string;
  readonly group: "positive" | "negative" | "ambiguous" | "neutral";
}

export const AFFECT_SEMANTIC_SPACE_DIMENSIONS: readonly SemanticSpaceDimension[] = [
  { id: "admiration", ja: "感嘆・称賛", en: "admiration", group: "positive" },
  { id: "amusement", ja: "可笑しさ", en: "amusement", group: "positive" },
  { id: "anger", ja: "怒り", en: "anger", group: "negative" },
  { id: "annoyance", ja: "いら立ち", en: "annoyance", group: "negative" },
  { id: "approval", ja: "承認・了承", en: "approval", group: "positive" },
  { id: "caring", ja: "気遣い", en: "caring", group: "positive" },
  { id: "confusion", ja: "当惑", en: "confusion", group: "ambiguous" },
  { id: "curiosity", ja: "好奇心", en: "curiosity", group: "ambiguous" },
  { id: "desire", ja: "欲求", en: "desire", group: "ambiguous" },
  { id: "disappointment", ja: "失望", en: "disappointment", group: "negative" },
  { id: "disapproval", ja: "不承認", en: "disapproval", group: "negative" },
  { id: "disgust", ja: "嫌悪", en: "disgust", group: "negative" },
  { id: "embarrassment", ja: "恥ずかしさ", en: "embarrassment", group: "ambiguous" },
  { id: "excitement", ja: "興奮・期待", en: "excitement", group: "positive" },
  { id: "fear", ja: "恐怖", en: "fear", group: "negative" },
  { id: "gratitude", ja: "感謝", en: "gratitude", group: "positive" },
  { id: "grief", ja: "悲嘆", en: "grief", group: "negative" },
  { id: "joy", ja: "喜び", en: "joy", group: "positive" },
  { id: "love", ja: "愛情・好意", en: "love", group: "positive" },
  { id: "nervousness", ja: "神経質・緊張", en: "nervousness", group: "negative" },
  { id: "optimism", ja: "楽観", en: "optimism", group: "positive" },
  { id: "pride", ja: "誇り", en: "pride", group: "positive" },
  { id: "realization", ja: "気づき", en: "realization", group: "ambiguous" },
  { id: "relief", ja: "安堵", en: "relief", group: "positive" },
  { id: "remorse", ja: "後悔・反省", en: "remorse", group: "negative" },
  { id: "sadness", ja: "悲しみ", en: "sadness", group: "negative" },
  { id: "surprise", ja: "驚き", en: "surprise", group: "ambiguous" },
  { id: "neutral", ja: "中立", en: "neutral", group: "neutral" },
] as const;

const DIMENSION_ID_SET = new Set(AFFECT_SEMANTIC_SPACE_DIMENSIONS.map((dimension) => dimension.id));

export interface YoroAffectAdvisorySettings {
  readonly enabled: boolean;
  readonly context?: AffectContext | string | null;
  readonly consentScope?: AffectConsentScope | null;
  readonly modelId?: string;
  readonly expressiveVoiceModelId?: string | null;
  readonly online?: boolean;
}

export const DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS: Readonly<YoroAffectAdvisorySettings> = Object.freeze({
  enabled: DEFAULT_YORO_AFFECT_ADVISORY_ENABLED,
  context: null,
  consentScope: null,
  modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
  expressiveVoiceModelId: null,
  online: false,
});

export function createDefaultAffectAdvisorySettings(
  overrides?: Partial<YoroAffectAdvisorySettings> | null,
): YoroAffectAdvisorySettings {
  return {
    enabled: overrides?.enabled === true,
    context: overrides?.context ?? null,
    consentScope: overrides?.consentScope ? { ...overrides.consentScope } : null,
    modelId:
      typeof overrides?.modelId === "string" && overrides.modelId.trim()
        ? overrides.modelId.trim()
        : DEFAULT_YORO_AFFECT_MODEL_ID,
    expressiveVoiceModelId:
      typeof overrides?.expressiveVoiceModelId === "string" && overrides.expressiveVoiceModelId.trim()
        ? overrides.expressiveVoiceModelId.trim()
        : null,
    online: overrides?.online === true,
  };
}

export interface ConversationTurnRef {
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly contentDigest: string;
}

export function buildConversationTurnRef(input: {
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly messageText: string | Uint8Array;
}): ConversationTurnRef {
  const spaceRefId = assertOpaqueRef("spaceRefId", input.spaceRefId);
  const threadRefId = assertOpaqueRef("threadRefId", input.threadRefId);
  const turnRefId = assertOpaqueRef("turnRefId", input.turnRefId);
  if (typeof input.messageText !== "string" && !(input.messageText instanceof Uint8Array)) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", "messageText must be a string or Uint8Array");
  }
  return {
    spaceRefId,
    threadRefId,
    turnRefId,
    contentDigest: computeAffectContentDigest(input.messageText),
  };
}

export interface ConversationAffectSignalInput {
  readonly signalId: string;
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly contentDigest: string;
  readonly modality: AffectModality;
  readonly perspective: AffectPerspective;
  readonly epistemicStatus?: string;
  readonly modelId: string;
  readonly modelVersion: string;
  readonly valence: number;
  readonly arousal: number;
  readonly dominance: number;
  readonly urgency: number;
  readonly confidence: number;
  readonly categories?: Readonly<Record<string, number>>;
  readonly context: AffectContext | string;
  readonly consentScope?: AffectConsentScope | null;
  readonly observedAt: string;
  readonly forensicTruth?: boolean;
}

export interface ConversationAffectSignal {
  readonly signalId: string;
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly contentDigest: string;
  readonly modality: AffectModality;
  readonly perspective: AffectPerspective;
  readonly epistemicStatus: "hypothesis";
  readonly modelId: string;
  readonly modelVersion: string;
  readonly licenseGatePassed: true;
  readonly attributionRequired: boolean;
  readonly valence: number;
  readonly arousal: number;
  readonly dominance: number;
  readonly urgency: number;
  readonly confidence: number;
  readonly categories: Readonly<Record<string, number>>;
  readonly topCategories: ReadonlyArray<{ readonly id: string; readonly score: number }>;
  readonly context: AffectAllowedContext;
  readonly consentScope: AffectConsentScope;
  readonly observedAt: string;
  readonly piiExcluded: true;
  readonly egressOff: true;
  readonly forensicTruthClaimForbidden: true;
  readonly requiresHumanInterpretation: true;
  readonly taxonomyReference: typeof AFFECT_ADVISORY_TAXONOMY_REFERENCE;
}

function assertUnitInterval(label: string, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", `${label} must be a finite number in [0, 1]`);
  }
  return value;
}

export function createConversationAffectSignal(
  input: ConversationAffectSignalInput,
): ConversationAffectSignal {
  if (hasForbiddenRawContentKey(input)) {
    throw new AffectAdvisoryGateError(
      "RAW_CONTENT_FORBIDDEN",
      "ADR-0093: raw chat bodies, audio, media, or transcripts are forbidden in affect signals",
    );
  }
  if (hasSecretOrPii(input)) {
    throw new AffectAdvisoryGateError("SECRET_OR_PII_FORBIDDEN", "ADR-0093: secrets or PII are forbidden in affect signals");
  }
  const license = checkAffectModelLicense(input.modelId);
  if (!license.known) {
    throw new AffectAdvisoryGateError("UNKNOWN_MODEL", `unknown affect model '${input.modelId}' fails closed`);
  }
  if (!license.licenseGatePassed || !license.commercialAllowed) {
    throw new AffectAdvisoryGateError("LICENSE_GATE_FAILED", `model '${license.modelId}' is blocked: ${license.reason}`);
  }
  if (license.role !== "affect-analysis") {
    throw new AffectAdvisoryGateError(
      "INVALID_MODEL_ROLE",
      `model '${license.modelId}' has role '${license.role}' and cannot produce affect-analysis signals`,
    );
  }
  const profile = MODEL_BY_ID.get(license.modelId)!;
  if (profile.modality !== "multimodal" && profile.modality !== input.modality) {
    throw new AffectAdvisoryGateError(
      "INVALID_BOUNDS",
      `model '${license.modelId}' does not serve modality '${input.modality}'`,
    );
  }
  if (input.forensicTruth === true) {
    throw new AffectAdvisoryGateError(
      "FORENSIC_TRUTH_CLAIM_FORBIDDEN",
      "affect signals are behavioural hypotheses, never forensic truth",
    );
  }
  if (input.epistemicStatus !== undefined && input.epistemicStatus !== "hypothesis") {
    throw new AffectAdvisoryGateError(
      "OBSERVED_HYPOTHESIS_CONFLATION",
      "ConversationAffectSignal is strictly a hypothesis; observed measurements must be stored separately",
    );
  }
  if (input.perspective !== "expressed" && input.perspective !== "perceived-hypothesis") {
    throw new AffectAdvisoryGateError(
      "INVALID_BOUNDS",
      "perspective must be 'expressed' or 'perceived-hypothesis'",
    );
  }

  const contextCheck = checkAffectContextAllowed(input.context, input.consentScope ?? null);
  if (!contextCheck.allowed) {
    const code: AffectAdvisoryFailCode = contextCheck.code === "ALLOWED" ? "CONSENT_REQUIRED" : contextCheck.code;
    throw new AffectAdvisoryGateError(code, contextCheck.reason);
  }

  const signalId = assertOpaqueRef("signalId", input.signalId);
  const spaceRefId = assertOpaqueRef("spaceRefId", input.spaceRefId);
  const threadRefId = assertOpaqueRef("threadRefId", input.threadRefId);
  const turnRefId = assertOpaqueRef("turnRefId", input.turnRefId);
  const normalizedDigest = normalizeDigest(input.contentDigest);
  if (!normalizedDigest) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", "contentDigest must be a valid SHA-256 hex digest");
  }
  const modelVersion = typeof input.modelVersion === "string" ? input.modelVersion.trim() : "";
  if (!modelVersion) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", "modelVersion must be non-empty");
  }
  if (typeof input.observedAt !== "string" || Number.isNaN(Date.parse(input.observedAt))) {
    throw new AffectAdvisoryGateError("INVALID_BOUNDS", "observedAt must be a valid ISO timestamp");
  }

  const categories: Record<string, number> = {};
  for (const [key, value] of Object.entries(input.categories ?? {})) {
    if (!DIMENSION_ID_SET.has(key)) {
      throw new AffectAdvisoryGateError("INVALID_BOUNDS", `unknown semantic-space dimension '${key}'`);
    }
    categories[key] = assertUnitInterval(`categories.${key}`, value);
  }
  const topCategories = Object.entries(categories)
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, 10);

  return {
    signalId,
    spaceRefId,
    threadRefId,
    turnRefId,
    contentDigest: normalizedDigest,
    modality: input.modality,
    perspective: input.perspective,
    epistemicStatus: "hypothesis",
    modelId: license.modelId,
    modelVersion,
    licenseGatePassed: true,
    attributionRequired: profile.attributionRequired,
    valence: assertUnitInterval("valence", input.valence),
    arousal: assertUnitInterval("arousal", input.arousal),
    dominance: assertUnitInterval("dominance", input.dominance),
    urgency: assertUnitInterval("urgency", input.urgency),
    confidence: assertUnitInterval("confidence", input.confidence),
    categories,
    topCategories,
    context: contextCheck.context as AffectAllowedContext,
    consentScope: {
      reversible: input.consentScope!.reversible,
      externalTransmission: input.consentScope!.externalTransmission,
      piiIncluded: input.consentScope!.piiIncluded,
      impactScope: input.consentScope!.impactScope.trim(),
    },
    observedAt: input.observedAt,
    piiExcluded: true,
    egressOff: true,
    forensicTruthClaimForbidden: true,
    requiresHumanInterpretation: true,
    taxonomyReference: AFFECT_ADVISORY_TAXONOMY_REFERENCE,
  };
}

export interface ConversationAffectFusion {
  readonly valence: number;
  readonly arousal: number;
  readonly dominance: number;
  readonly urgency: number;
  readonly confidence: number;
  readonly categories: Readonly<Record<string, number>>;
  readonly topCategories: ReadonlyArray<{ readonly id: string; readonly score: number }>;
  readonly modalitiesPresent: readonly AffectModality[];
  readonly modalityDisagreement: number;
  readonly incongruenceIndex: number;
  readonly uncertaintyReasons: readonly string[];
  readonly signalIds: readonly string[];
}

export interface ConversationAffectHints {
  readonly elevatedUrgencyHint: boolean;
  readonly tensionOrDistressHint: boolean;
  readonly modalityIncongruenceHint: boolean;
  readonly recommendCarefulTone: boolean;
}

export interface ConversationAffectAdvisory {
  readonly status: "available" | "unavailable";
  readonly enabled: boolean;
  readonly scope: typeof AFFECT_ADVISORY_SCOPE;
  readonly linearIssue: typeof AFFECT_ADVISORY_LINEAR;
  readonly parentLinearIssue: typeof AFFECT_ADVISORY_PARENT_LINEAR;
  readonly adr: typeof AFFECT_ADVISORY_ADR;
  readonly failCode: AffectAdvisoryFailCode | null;
  readonly reasons: readonly string[];
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly contentDigest: string | null;
  readonly modelId: string | null;
  readonly expressiveVoiceModelId: string | null;
  readonly context: string | null;
  readonly epistemicStatus: "hypothesis";
  readonly fusion: ConversationAffectFusion | null;
  readonly hints: ConversationAffectHints;
  readonly proposalOnly: true;
  readonly authorityMutated: false;
  readonly requiresOwnerMutated: false;
  readonly holdMutated: false;
  readonly rewardMutated: false;
  readonly consentMutated: false;
  readonly userRankingMutated: false;
  readonly userScoringForbidden: true;
  readonly blocksMessageSend: false;
  readonly piiExcluded: true;
  readonly egressOff: true;
  readonly forensicTruthClaimForbidden: true;
  readonly requiresHumanInterpretation: true;
  readonly taxonomyReference: typeof AFFECT_ADVISORY_TAXONOMY_REFERENCE;
}

export interface ConversationAffectAdvisoryRequest {
  readonly settings?: YoroAffectAdvisorySettings | null;
  readonly turnRef: ConversationTurnRef;
  readonly signals?: readonly ConversationAffectSignal[] | null;
  readonly runtimeAvailable?: boolean;
  readonly live?: boolean;
  readonly now?: number;
  readonly maxAgeMs?: number;
}

const EMPTY_HINTS: ConversationAffectHints = Object.freeze({
  elevatedUrgencyHint: false,
  tensionOrDistressHint: false,
  modalityIncongruenceHint: false,
  recommendCarefulTone: false,
});

function unavailableAdvisory(opts: {
  readonly enabled: boolean;
  readonly failCode: AffectAdvisoryFailCode;
  readonly reason: string;
  readonly spaceRefId: string;
  readonly threadRefId: string;
  readonly turnRefId: string;
  readonly contentDigest: string | null;
  readonly modelId: string | null;
  readonly expressiveVoiceModelId: string | null;
  readonly context: string | null;
}): ConversationAffectAdvisory {
  return {
    status: "unavailable",
    enabled: opts.enabled,
    scope: AFFECT_ADVISORY_SCOPE,
    linearIssue: AFFECT_ADVISORY_LINEAR,
    parentLinearIssue: AFFECT_ADVISORY_PARENT_LINEAR,
    adr: AFFECT_ADVISORY_ADR,
    failCode: opts.failCode,
    reasons: [opts.reason],
    spaceRefId: opts.spaceRefId,
    threadRefId: opts.threadRefId,
    turnRefId: opts.turnRefId,
    contentDigest: opts.contentDigest,
    modelId: opts.modelId,
    expressiveVoiceModelId: opts.expressiveVoiceModelId,
    context: opts.context,
    epistemicStatus: "hypothesis",
    fusion: null,
    hints: EMPTY_HINTS,
    proposalOnly: true,
    authorityMutated: false,
    requiresOwnerMutated: false,
    holdMutated: false,
    rewardMutated: false,
    consentMutated: false,
    userRankingMutated: false,
    userScoringForbidden: true,
    blocksMessageSend: false,
    piiExcluded: true,
    egressOff: true,
    forensicTruthClaimForbidden: true,
    requiresHumanInterpretation: true,
    taxonomyReference: AFFECT_ADVISORY_TAXONOMY_REFERENCE,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function fuseValidatedSignals(signals: readonly ConversationAffectSignal[]): ConversationAffectFusion {
  let weightSum = 0;
  let valenceSum = 0;
  let arousalSum = 0;
  let dominanceSum = 0;
  let urgencySum = 0;
  let confidenceSum = 0;
  const categories: Record<string, number> = {};
  const modalities = new Set<AffectModality>();

  for (const signal of signals) {
    const w = signal.confidence;
    weightSum += w;
    valenceSum += signal.valence * w;
    arousalSum += signal.arousal * w;
    dominanceSum += signal.dominance * w;
    urgencySum += signal.urgency * w;
    confidenceSum += signal.confidence * w;
    modalities.add(signal.modality);
    for (const [id, score] of Object.entries(signal.categories)) {
      categories[id] = Math.max(categories[id] ?? 0, score);
    }
  }

  const mean = (total: number) => (weightSum > 0 ? round6(total / weightSum) : 0);
  let maxValenceDiff = 0;
  let maxArousalDiff = 0;
  for (let i = 0; i < signals.length; i++) {
    for (let j = i + 1; j < signals.length; j++) {
      const left = signals[i]!;
      const right = signals[j]!;
      if (left.modality === right.modality) continue;
      maxValenceDiff = Math.max(maxValenceDiff, Math.abs(left.valence - right.valence));
      maxArousalDiff = Math.max(maxArousalDiff, Math.abs(left.arousal - right.arousal));
    }
  }

  const modalityDisagreement = round6(clamp01(Math.max(maxValenceDiff, maxArousalDiff)));
  const meanConfidence = mean(confidenceSum);
  const uncertaintyReasons: string[] = [];
  if (modalities.size === 1) uncertaintyReasons.push("single-modality");
  if (meanConfidence < 0.4) uncertaintyReasons.push("low-mean-confidence");
  for (const modality of ["text", "audio", "image", "video"] as const) {
    if (!modalities.has(modality)) uncertaintyReasons.push(`missing-modality:${modality}`);
  }
  if (modalityDisagreement > 0) uncertaintyReasons.push("cross-modality-disagreement");

  const topCategories = Object.entries(categories)
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
    .slice(0, 10);

  return {
    valence: mean(valenceSum),
    arousal: mean(arousalSum),
    dominance: mean(dominanceSum),
    urgency: mean(urgencySum),
    confidence: meanConfidence,
    categories,
    topCategories,
    modalitiesPresent: [...modalities].sort() as AffectModality[],
    modalityDisagreement,
    incongruenceIndex: modalityDisagreement,
    uncertaintyReasons,
    signalIds: signals.map((signal) => signal.signalId),
  };
}

export function evaluateConversationAffectAdvisory(
  request: ConversationAffectAdvisoryRequest,
): ConversationAffectAdvisory {
  const spaceRefId = sanitizeRefForOutput(request?.turnRef?.spaceRefId);
  const threadRefId = sanitizeRefForOutput(request?.turnRef?.threadRefId);
  const turnRefId = sanitizeRefForOutput(request?.turnRef?.turnRefId);
  const contentDigest = normalizeDigest(request?.turnRef?.contentDigest);
  const enabled = request?.settings?.enabled === true;
  const configuredModelId =
    typeof request?.settings?.modelId === "string" && request.settings.modelId.trim()
      ? request.settings.modelId.trim()
      : DEFAULT_YORO_AFFECT_MODEL_ID;
  const configuredVoiceModelId =
    typeof request?.settings?.expressiveVoiceModelId === "string" && request.settings.expressiveVoiceModelId.trim()
      ? request.settings.expressiveVoiceModelId.trim()
      : null;
  const rawContext = typeof request?.settings?.context === "string" ? request.settings.context.trim() : null;
  const safeModelId = containsSecretText(configuredModelId) || containsContactPii(configuredModelId) ? null : configuredModelId;
  const safeVoiceModelId =
    configuredVoiceModelId && !containsSecretText(configuredVoiceModelId) && !containsContactPii(configuredVoiceModelId)
      ? configuredVoiceModelId
      : null;
  const safeContext = rawContext && !containsSecretText(rawContext) && !containsContactPii(rawContext) ? rawContext : null;

  const base = {
    enabled,
    spaceRefId,
    threadRefId,
    turnRefId,
    contentDigest,
    modelId: safeModelId,
    expressiveVoiceModelId: safeVoiceModelId,
    context: safeContext,
  };

  if (hasForbiddenRawContentKey(request)) {
    return unavailableAdvisory({
      ...base,
      failCode: "RAW_CONTENT_FORBIDDEN",
      reason: "ADR-0093: raw chat bodies, audio, media, or transcripts are forbidden",
    });
  }
  if (hasSecretOrPii(request)) {
    return unavailableAdvisory({
      ...base,
      failCode: "SECRET_OR_PII_FORBIDDEN",
      reason: "ADR-0093: secrets or PII are forbidden in affect advisory inputs",
    });
  }
  if (!request?.settings || request.settings.enabled !== true) {
    return unavailableAdvisory({
      ...base,
      enabled: false,
      failCode: "ADVISORY_DISABLED",
      reason: "affect advisory is default-OFF and requires explicit opt-in",
    });
  }
  if (!contentDigest || spaceRefId === "redacted-ref" || threadRefId === "redacted-ref" || turnRefId === "redacted-ref") {
    return unavailableAdvisory({
      ...base,
      failCode: "INVALID_BOUNDS",
      reason: "opaque turn ref IDs and a valid SHA-256 contentDigest are required",
    });
  }

  const contextCheck = checkAffectContextAllowed(request.settings.context, request.settings.consentScope ?? null);
  if (!contextCheck.allowed) {
    const code: AffectAdvisoryFailCode = contextCheck.code === "ALLOWED" ? "CONSENT_REQUIRED" : contextCheck.code;
    return unavailableAdvisory({
      ...base,
      failCode: code,
      reason: contextCheck.reason,
    });
  }

  const modelCheck = checkAffectModelLicense(configuredModelId);
  if (!modelCheck.known) {
    return unavailableAdvisory({
      ...base,
      failCode: "UNKNOWN_MODEL",
      reason: modelCheck.reason,
    });
  }
  if (!modelCheck.licenseGatePassed || !modelCheck.commercialAllowed) {
    return unavailableAdvisory({
      ...base,
      failCode: "LICENSE_GATE_FAILED",
      reason: modelCheck.reason,
    });
  }
  if (modelCheck.role !== "affect-analysis") {
    return unavailableAdvisory({
      ...base,
      failCode: "INVALID_MODEL_ROLE",
      reason: `model '${modelCheck.modelId}' is not an affect-analysis model`,
    });
  }

  if (configuredVoiceModelId) {
    const voiceCheck = validateExpressiveVoiceCandidate(configuredVoiceModelId);
    if (!voiceCheck.known) {
      return unavailableAdvisory({
        ...base,
        failCode: "UNKNOWN_MODEL",
        reason: voiceCheck.reason,
      });
    }
    if (!voiceCheck.licenseGatePassed || !voiceCheck.commercialAllowed) {
      return unavailableAdvisory({
        ...base,
        failCode: "LICENSE_GATE_FAILED",
        reason: voiceCheck.reason,
      });
    }
    if (!voiceCheck.validForTts) {
      return unavailableAdvisory({
        ...base,
        failCode: "INVALID_MODEL_ROLE",
        reason: voiceCheck.reason,
      });
    }
  }

  if (request.settings.online === false || request.runtimeAvailable === false) {
    return unavailableAdvisory({
      ...base,
      failCode: "RUNTIME_OFFLINE",
      reason: "affect advisory runtime is offline or disabled",
    });
  }

  const rawSignals = request.signals;
  if (!Array.isArray(rawSignals) || rawSignals.length === 0) {
    return unavailableAdvisory({
      ...base,
      failCode: "NO_SIGNALS",
      reason: "no validated affect signals were provided",
    });
  }

  const validatedSignals: ConversationAffectSignal[] = [];
  for (const candidate of rawSignals) {
    try {
      const checked = createConversationAffectSignal({
        signalId: candidate.signalId,
        spaceRefId: candidate.spaceRefId,
        threadRefId: candidate.threadRefId,
        turnRefId: candidate.turnRefId,
        contentDigest: candidate.contentDigest,
        modality: candidate.modality,
        perspective: candidate.perspective,
        epistemicStatus: candidate.epistemicStatus,
        modelId: candidate.modelId,
        modelVersion: candidate.modelVersion,
        valence: candidate.valence,
        arousal: candidate.arousal,
        dominance: candidate.dominance,
        urgency: candidate.urgency,
        confidence: candidate.confidence,
        categories: candidate.categories,
        context: candidate.context,
        consentScope: candidate.consentScope,
        observedAt: candidate.observedAt,
      });
      if (
        checked.spaceRefId !== spaceRefId ||
        checked.threadRefId !== threadRefId ||
        checked.turnRefId !== turnRefId ||
        checked.contentDigest !== contentDigest
      ) {
        return unavailableAdvisory({
          ...base,
          failCode: "INVALID_BOUNDS",
          reason: "signal reference or contentDigest does not match turnRef",
        });
      }
      validatedSignals.push(checked);
    } catch (error) {
      if (error instanceof AffectAdvisoryGateError) {
        return unavailableAdvisory({
          ...base,
          failCode: error.code,
          reason: error.message,
        });
      }
      return unavailableAdvisory({
        ...base,
        failCode: "INVALID_BOUNDS",
        reason: "invalid affect signal payload",
      });
    }
  }

  if (request.live === true) {
    const now = request.now ?? Date.now();
    const maxAgeMs = request.maxAgeMs ?? AFFECT_ADVISORY_MAX_AGE_MS;
    const staleOrFuture = validatedSignals.some((signal) => {
      const ts = Date.parse(signal.observedAt);
      return Number.isNaN(ts) || now - ts > maxAgeMs || ts > now;
    });
    if (staleOrFuture) {
      return unavailableAdvisory({
        ...base,
        failCode: "STALE_OR_FUTURE_TIMESTAMP",
        reason: "signal observedAt is stale or in the future under live evaluation",
      });
    }
  }

  const fusion = fuseValidatedSignals(validatedSignals);
  const elevatedUrgencyHint = fusion.urgency >= 0.7;
  const tensionOrDistressHint = fusion.arousal >= 0.65 && fusion.valence <= 0.4;
  const modalityIncongruenceHint = fusion.modalityDisagreement >= AFFECT_ADVISORY_DISAGREEMENT_THRESHOLD;
  const reasons = [...fusion.uncertaintyReasons];
  if (elevatedUrgencyHint) reasons.push("elevated-urgency-hint");
  if (tensionOrDistressHint) reasons.push("tension-or-distress-hint");
  if (modalityIncongruenceHint) reasons.push("modality-incongruence-hint");

  return {
    status: "available",
    enabled: true,
    scope: AFFECT_ADVISORY_SCOPE,
    linearIssue: AFFECT_ADVISORY_LINEAR,
    parentLinearIssue: AFFECT_ADVISORY_PARENT_LINEAR,
    adr: AFFECT_ADVISORY_ADR,
    failCode: null,
    reasons,
    spaceRefId,
    threadRefId,
    turnRefId,
    contentDigest,
    modelId: modelCheck.modelId,
    expressiveVoiceModelId: safeVoiceModelId,
    context: contextCheck.context,
    epistemicStatus: "hypothesis",
    fusion,
    hints: {
      elevatedUrgencyHint,
      tensionOrDistressHint,
      modalityIncongruenceHint,
      recommendCarefulTone: elevatedUrgencyHint || tensionOrDistressHint || modalityIncongruenceHint,
    },
    proposalOnly: true,
    authorityMutated: false,
    requiresOwnerMutated: false,
    holdMutated: false,
    rewardMutated: false,
    consentMutated: false,
    userRankingMutated: false,
    userScoringForbidden: true,
    blocksMessageSend: false,
    piiExcluded: true,
    egressOff: true,
    forensicTruthClaimForbidden: true,
    requiresHumanInterpretation: true,
    taxonomyReference: AFFECT_ADVISORY_TAXONOMY_REFERENCE,
  };
}

export function attachConversationAffectAdvisory<T extends Record<string, unknown>>(
  chatOutcome: T,
  request: ConversationAffectAdvisoryRequest,
): T & { readonly affectAdvisory: ConversationAffectAdvisory } {
  return {
    ...chatOutcome,
    affectAdvisory: evaluateConversationAffectAdvisory(request),
  };
}

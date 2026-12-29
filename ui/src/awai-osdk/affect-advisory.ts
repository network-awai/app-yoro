// Thin browser/host boundary for the default-OFF, opt-in Affect Signal conversation advisory contract.
// Zero network calls; reads optional globalThis.__YORO_AFFECT_ADVISORY__ and defaults strictly to enabled: false.
import {
  AFFECT_ADVISORY_ADR,
  AFFECT_ADVISORY_DISAGREEMENT_THRESHOLD,
  AFFECT_ADVISORY_FAIL_CODES,
  AFFECT_ADVISORY_LINEAR,
  AFFECT_ADVISORY_MAX_AGE_MS,
  AFFECT_ADVISORY_PARENT_LINEAR,
  AFFECT_ADVISORY_SCOPE,
  AFFECT_ADVISORY_TAXONOMY_REFERENCE,
  AFFECT_ALLOWED_CONTEXTS,
  AFFECT_PROHIBITED_CONTEXTS,
  AFFECT_SEMANTIC_SPACE_DIMENSIONS,
  AffectAdvisoryGateError,
  DEFAULT_YORO_AFFECT_ADVISORY_ENABLED,
  DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS,
  DEFAULT_YORO_AFFECT_MODEL_ID,
  YORO_AFFECT_MODEL_REGISTRY,
  attachConversationAffectAdvisory,
  buildConversationTurnRef,
  checkAffectContextAllowed,
  checkAffectModelLicense,
  computeAffectContentDigest,
  createConversationAffectSignal,
  createDefaultAffectAdvisorySettings,
  evaluateConversationAffectAdvisory,
  sha256Hex,
  validateExpressiveVoiceCandidate,
  type AffectAdvisoryFailCode,
  type AffectAllowedContext,
  type AffectConsentScope,
  type AffectContext,
  type AffectContextCheck,
  type AffectLicenseCheck,
  type AffectModality,
  type AffectModelProfile,
  type AffectModelRole,
  type AffectPerspective,
  type AffectProhibitedContext,
  type ConversationAffectAdvisory,
  type ConversationAffectAdvisoryRequest,
  type ConversationAffectFusion,
  type ConversationAffectHints,
  type ConversationAffectSignal,
  type ConversationAffectSignalInput,
  type ConversationTurnRef,
  type SemanticSpaceDimension,
  type YoroAffectAdvisorySettings,
} from "../../../osdk/affect-advisory.mts";

export {
  AFFECT_ADVISORY_ADR,
  AFFECT_ADVISORY_DISAGREEMENT_THRESHOLD,
  AFFECT_ADVISORY_FAIL_CODES,
  AFFECT_ADVISORY_LINEAR,
  AFFECT_ADVISORY_MAX_AGE_MS,
  AFFECT_ADVISORY_PARENT_LINEAR,
  AFFECT_ADVISORY_SCOPE,
  AFFECT_ADVISORY_TAXONOMY_REFERENCE,
  AFFECT_ALLOWED_CONTEXTS,
  AFFECT_PROHIBITED_CONTEXTS,
  AFFECT_SEMANTIC_SPACE_DIMENSIONS,
  AffectAdvisoryGateError,
  DEFAULT_YORO_AFFECT_ADVISORY_ENABLED,
  DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS,
  DEFAULT_YORO_AFFECT_MODEL_ID,
  YORO_AFFECT_MODEL_REGISTRY,
  attachConversationAffectAdvisory,
  buildConversationTurnRef,
  checkAffectContextAllowed,
  checkAffectModelLicense,
  computeAffectContentDigest,
  createConversationAffectSignal,
  createDefaultAffectAdvisorySettings,
  evaluateConversationAffectAdvisory,
  sha256Hex,
  validateExpressiveVoiceCandidate,
};

export type {
  AffectAdvisoryFailCode,
  AffectAllowedContext,
  AffectConsentScope,
  AffectContext,
  AffectContextCheck,
  AffectLicenseCheck,
  AffectModality,
  AffectModelProfile,
  AffectModelRole,
  AffectPerspective,
  AffectProhibitedContext,
  ConversationAffectAdvisory,
  ConversationAffectAdvisoryRequest,
  ConversationAffectFusion,
  ConversationAffectHints,
  ConversationAffectSignal,
  ConversationAffectSignalInput,
  ConversationTurnRef,
  SemanticSpaceDimension,
  YoroAffectAdvisorySettings,
};

export function readBrowserAffectAdvisorySettings(): YoroAffectAdvisorySettings {
  const injected = (
    globalThis as { __YORO_AFFECT_ADVISORY__?: Partial<YoroAffectAdvisorySettings> | null }
  ).__YORO_AFFECT_ADVISORY__;
  return createDefaultAffectAdvisorySettings(injected ?? null);
}

export function evaluateBrowserConversationAffectAdvisory(
  input: Omit<ConversationAffectAdvisoryRequest, "settings"> & {
    readonly settings?: YoroAffectAdvisorySettings | null;
  },
): ConversationAffectAdvisory {
  return evaluateConversationAffectAdvisory({
    ...input,
    settings: input.settings ?? readBrowserAffectAdvisorySettings(),
  });
}

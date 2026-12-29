import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  AFFECT_ALLOWED_CONTEXTS,
  AFFECT_PROHIBITED_CONTEXTS,
  AFFECT_SEMANTIC_SPACE_DIMENSIONS,
  AffectAdvisoryGateError,
  DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS,
  DEFAULT_YORO_AFFECT_MODEL_ID,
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
  type AffectConsentScope,
  type ConversationAffectSignalInput,
  type YoroAffectAdvisorySettings,
} from "./affect-advisory.mts";
import { RULES } from "./domain-rules.mts";
import {
  DEFAULT_MURAKUMO_MODEL_ID,
  createMurakumoAgentChatClient,
  runAgentChatTurn,
  type MurakumoFetch,
} from "./murakumo.mts";
import { createOntologyStore } from "./ontology-runtime.mts";

const osdkDir = import.meta.dirname;
const ontologyIr = JSON.parse(readFileSync(join(osdkDir, "ontology.json"), "utf8"));

const validConsent: AffectConsentScope = {
  reversible: true,
  externalTransmission: false,
  piiIncluded: false,
  impactScope: "self-conversation-advisory",
};

const optInSettings: YoroAffectAdvisorySettings = {
  enabled: true,
  context: "self-communication-aid",
  consentScope: validConsent,
  modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
  online: true,
};

const allowedAnalysisModels = [
  "murakumo:qwen4-35b-a3b",
  "qwen:qwen2.5-omni-7b",
  "openbmb:minicpm-o-2.6",
  "openbmb:minicpm-o-4.5",
  "samlowe:roberta-base-go_emotions",
] as const;

const allowedExpressiveTtsModels = [
  "resemble:chatterbox-multilingual",
  "funaudio:cosyvoice3-0.5b",
  "qwen:qwen3-tts",
] as const;

const blockedModels = [
  "hume:expression-measurement-api",
  "gftd:lg-hume-oka-student",
  "ids-cv:wrime",
  "qwen:qwen2.5-omni-3b",
  "audeering:opensmile-egemaps",
  "audeering:wav2vec2-msp-dim",
  "usc:libreface",
  "py-feat:detector-v2",
  "funaudio:emotion2vec-plus",
  "humanmllm:r1-omni",
  "affectgpt:qwen2.5-7b",
] as const;

function baseSignalInput(overrides: Partial<ConversationAffectSignalInput> = {}): ConversationAffectSignalInput {
  const turnRef = buildConversationTurnRef({
    spaceRefId: "space-ref-1",
    threadRefId: "thread-ref-1",
    turnRefId: "turn-ref-1",
    messageText: "今日は少し急ぎで確認したいことがあります。",
  });
  return {
    signalId: "sig-text-1",
    spaceRefId: turnRef.spaceRefId,
    threadRefId: turnRef.threadRefId,
    turnRefId: turnRef.turnRefId,
    contentDigest: turnRef.contentDigest,
    modality: "text",
    perspective: "expressed",
    modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
    modelVersion: "2026-12-29",
    valence: 0.35,
    arousal: 0.72,
    dominance: 0.5,
    urgency: 0.78,
    confidence: 0.82,
    categories: { nervousness: 0.61, neutral: 0.25 },
    context: "self-communication-aid",
    consentScope: validConsent,
    observedAt: "2026-12-29T08:00:00.000Z",
    ...overrides,
  };
}

describe("Yoro Affect Signal conversation advisory (AWAI-4619 / ADR-0037)", () => {
  it("computes FIPS 180-4 SHA-256 digests matching node:crypto across UTF-8 and multi-block inputs", () => {
    const samples = [
      "",
      "abc",
      "こんにちは、よろの相談メッセージです。",
      "multi-block-payload:".repeat(12),
    ];
    for (const sample of samples) {
      const expected = createHash("sha256").update(sample, "utf8").digest("hex");
      assert.equal(sha256Hex(sample), expected);
      assert.equal(computeAffectContentDigest(sample), `sha256:${expected}`);
    }
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    assert.equal(sha256Hex(bytes), createHash("sha256").update(bytes).digest("hex"));
  });

  it("defaults strictly OFF and returns unavailable without blocking chat", () => {
    assert.equal(DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS.enabled, false);
    assert.equal(createDefaultAffectAdvisorySettings().enabled, false);
    assert.equal(createDefaultAffectAdvisorySettings({ enabled: false }).enabled, false);

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-1",
      threadRefId: "thread-ref-1",
      turnRefId: "turn-ref-1",
      messageText: "secret-chat-body-default-off",
    });
    const signal = createConversationAffectSignal(baseSignalInput());

    for (const settings of [undefined, null, DEFAULT_YORO_AFFECT_ADVISORY_SETTINGS, { ...optInSettings, enabled: false }]) {
      const advisory = evaluateConversationAffectAdvisory({ settings, turnRef, signals: [signal] });
      assert.equal(advisory.status, "unavailable");
      assert.equal(advisory.enabled, false);
      assert.equal(advisory.failCode, "ADVISORY_DISABLED");
      assert.equal(advisory.blocksMessageSend, false);
      assert.equal(advisory.proposalOnly, true);
      assert.equal(advisory.authorityMutated, false);
      assert.equal(advisory.userRankingMutated, false);
      assert.equal(advisory.userScoringForbidden, true);
      assert.equal(advisory.piiExcluded, true);
      assert.equal(advisory.egressOff, true);
      assert.equal(advisory.forensicTruthClaimForbidden, true);
      assert.equal(advisory.requiresHumanInterpretation, true);
      assert.equal(advisory.fusion, null);
      assert.equal(JSON.stringify(advisory).includes("secret-chat-body-default-off"), false);
    }
  });

  it("enforces complete KOTOBA-164 consent scope fail-closed", () => {
    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-1",
      threadRefId: "thread-ref-1",
      turnRefId: "turn-ref-1",
      messageText: "consent check",
    });

    const invalidCases: Array<{ label: string; context: string | null | undefined; consent: AffectConsentScope | null | undefined; code: string }> = [
      { label: "missing consent", context: "self-communication-aid", consent: null, code: "CONSENT_REQUIRED" },
      { label: "irreversible", context: "self-communication-aid", consent: { ...validConsent, reversible: false }, code: "CONSENT_REQUIRED" },
      { label: "empty impactScope", context: "self-communication-aid", consent: { ...validConsent, impactScope: "   " }, code: "CONSENT_REQUIRED" },
      { label: "external transmission", context: "self-communication-aid", consent: { ...validConsent, externalTransmission: true }, code: "EGRESS_FORBIDDEN" },
      { label: "pii included", context: "self-communication-aid", consent: { ...validConsent, piiIncluded: true }, code: "SECRET_OR_PII_FORBIDDEN" },
      { label: "unknown context", context: "arbitrary-context", consent: validConsent, code: "CONSENT_REQUIRED" },
    ];

    for (const tc of invalidCases) {
      const check = checkAffectContextAllowed(tc.context, tc.consent);
      assert.equal(check.allowed, false, tc.label);
      assert.equal(check.code, tc.code, tc.label);

      assert.throws(
        () => createConversationAffectSignal(baseSignalInput({ context: tc.context ?? "", consentScope: tc.consent })),
        (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === tc.code,
        tc.label,
      );

      const advisory = evaluateConversationAffectAdvisory({
        settings: { ...optInSettings, context: tc.context, consentScope: tc.consent },
        turnRef,
        signals: [],
      });
      assert.equal(advisory.status, "unavailable", tc.label);
      assert.equal(advisory.failCode, tc.code, tc.label);
      assert.equal(advisory.blocksMessageSend, false, tc.label);
    }

    for (const allowed of AFFECT_ALLOWED_CONTEXTS) {
      assert.equal(checkAffectContextAllowed(allowed, validConsent).allowed, true, allowed);
    }
  });

  it("blocks EU AI Act Art. 5(1)(f) prohibited contexts even when opted in with full consent", () => {
    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-1",
      threadRefId: "thread-ref-1",
      turnRefId: "turn-ref-1",
      messageText: "eu ai act check",
    });

    for (const prohibited of AFFECT_PROHIBITED_CONTEXTS) {
      const check = checkAffectContextAllowed(prohibited, validConsent);
      assert.equal(check.allowed, false, prohibited);
      assert.equal(check.prohibited, true, prohibited);
      assert.equal(check.code, "CONTEXT_PROHIBITED", prohibited);

      assert.throws(
        () => createConversationAffectSignal(baseSignalInput({ context: prohibited })),
        (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "CONTEXT_PROHIBITED",
        prohibited,
      );

      const advisory = evaluateConversationAffectAdvisory({
        settings: { ...optInSettings, context: prohibited },
        turnRef,
        signals: [],
      });
      assert.equal(advisory.status, "unavailable", prohibited);
      assert.equal(advisory.failCode, "CONTEXT_PROHIBITED", prohibited);
      assert.equal(advisory.blocksMessageSend, false, prohibited);
    }
  });

  it("enforces the commercial-safe non-Hume model allowlist and separates expressive TTS candidates", () => {
    assert.equal(AFFECT_SEMANTIC_SPACE_DIMENSIONS.length, 28);

    for (const modelId of allowedAnalysisModels) {
      const check = checkAffectModelLicense(modelId);
      assert.equal(check.known, true, modelId);
      assert.equal(check.role, "affect-analysis", modelId);
      assert.equal(check.licenseGatePassed, true, modelId);
      assert.equal(check.commercialAllowed, true, modelId);
      assert.equal(validateExpressiveVoiceCandidate(modelId).validForTts, false, modelId);
      const signal = createConversationAffectSignal(baseSignalInput({ modelId }));
      assert.equal(signal.licenseGatePassed, true);
    }

    for (const modelId of allowedExpressiveTtsModels) {
      const check = checkAffectModelLicense(modelId);
      assert.equal(check.known, true, modelId);
      assert.equal(check.role, "expressive-tts", modelId);
      assert.equal(check.licenseGatePassed, true, modelId);
      assert.equal(check.commercialAllowed, true, modelId);
      assert.equal(validateExpressiveVoiceCandidate(modelId).validForTts, true, modelId);
      assert.throws(
        () => createConversationAffectSignal(baseSignalInput({ modality: "audio", modelId })),
        (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "INVALID_MODEL_ROLE",
        modelId,
      );
    }

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-1",
      threadRefId: "thread-ref-1",
      turnRefId: "turn-ref-1",
      messageText: "license gate check",
    });

    for (const modelId of blockedModels) {
      const check = checkAffectModelLicense(modelId);
      assert.equal(check.known, true, modelId);
      assert.equal(check.role, "blocked", modelId);
      assert.equal(check.licenseGatePassed, false, modelId);
      assert.equal(check.commercialAllowed, false, modelId);
      assert.equal(validateExpressiveVoiceCandidate(modelId).validForTts, false, modelId);

      assert.throws(
        () => createConversationAffectSignal(baseSignalInput({ modelId })),
        (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "LICENSE_GATE_FAILED",
        modelId,
      );

      const advisory = evaluateConversationAffectAdvisory({
        settings: { ...optInSettings, modelId },
        turnRef,
        signals: [],
      });
      assert.equal(advisory.status, "unavailable", modelId);
      assert.equal(advisory.failCode, "LICENSE_GATE_FAILED", modelId);
    }

    assert.equal(checkAffectModelLicense("qwen:qwen2.5-omni-3b").licenseGatePassed, false);
    assert.equal(checkAffectModelLicense("qwen:qwen2.5-omni-7b").licenseGatePassed, true);

    assert.equal(checkAffectModelLicense("vendor:unlisted-model").known, false);
    assert.equal(checkAffectModelLicense("vendor:unlisted-model").licenseGatePassed, false);
    assert.throws(
      () => createConversationAffectSignal(baseSignalInput({ modelId: "vendor:unlisted-model" })),
      (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "UNKNOWN_MODEL",
    );

    const matchingSignal = createConversationAffectSignal(baseSignalInput({ contentDigest: turnRef.contentDigest }));
    const withVoice = evaluateConversationAffectAdvisory({
      settings: { ...optInSettings, expressiveVoiceModelId: "qwen:qwen3-tts" },
      turnRef,
      signals: [matchingSignal],
    });
    assert.equal(withVoice.status, "available");
    assert.equal(withVoice.expressiveVoiceModelId, "qwen:qwen3-tts");

    const badVoice = evaluateConversationAffectAdvisory({
      settings: { ...optInSettings, expressiveVoiceModelId: "hume:expression-measurement-api" },
      turnRef,
      signals: [matchingSignal],
    });
    assert.equal(badVoice.status, "unavailable");
    assert.equal(badVoice.failCode, "LICENSE_GATE_FAILED");
  });

  it("keeps ADR-0093 digest-only output with zero raw chat bodies, PII, or secrets", () => {
    const rawMessage = "Confidential chat body with private context 9988";
    const fakeEmail = ["alice", "example.invalid"].join("@");
    const fakePhone = "+81-90-1234-5678";
    const fakeToken = ["ghp", "syntheticTest00000000000000000"].join("_");

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-digest",
      threadRefId: "thread-ref-digest",
      turnRefId: "turn-ref-digest",
      messageText: rawMessage,
    });
    assert.deepEqual(Object.keys(turnRef).sort(), ["contentDigest", "spaceRefId", "threadRefId", "turnRefId"]);
    assert.equal(turnRef.contentDigest, computeAffectContentDigest(rawMessage));
    assert.equal(JSON.stringify(turnRef).includes(rawMessage), false);

    assert.throws(
      () =>
        buildConversationTurnRef({
          spaceRefId: fakeEmail,
          threadRefId: "thread-ref-1",
          turnRefId: "turn-ref-1",
          messageText: "ok",
        }),
      (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "SECRET_OR_PII_FORBIDDEN",
    );

    const rawKeys = ["rawBody", "bodyText", "rawAudio", "transcript"] as const;
    for (const key of rawKeys) {
      assert.throws(
        () =>
          createConversationAffectSignal({
            ...baseSignalInput(),
            [key]: rawMessage,
          } as unknown as ConversationAffectSignalInput),
        (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "RAW_CONTENT_FORBIDDEN",
        key,
      );
    }

    const rawRequestAdvisory = evaluateConversationAffectAdvisory({
      settings: optInSettings,
      turnRef: { ...turnRef, rawBody: rawMessage } as unknown as typeof turnRef,
      signals: [],
    });
    assert.equal(rawRequestAdvisory.status, "unavailable");
    assert.equal(rawRequestAdvisory.failCode, "RAW_CONTENT_FORBIDDEN");
    assert.equal(JSON.stringify(rawRequestAdvisory).includes(rawMessage), false);

    for (const leaked of [fakeEmail, fakePhone, fakeToken]) {
      const piiAdvisory = evaluateConversationAffectAdvisory({
        settings: optInSettings,
        turnRef: { ...turnRef, turnRefId: leaked },
        signals: [],
      });
      assert.equal(piiAdvisory.status, "unavailable");
      assert.equal(piiAdvisory.failCode, "SECRET_OR_PII_FORBIDDEN");
      assert.equal(piiAdvisory.turnRefId, "redacted-ref");
      assert.equal(JSON.stringify(piiAdvisory).includes(leaked), false);
    }

    const okSignal = createConversationAffectSignal(
      baseSignalInput({
        spaceRefId: turnRef.spaceRefId,
        threadRefId: turnRef.threadRefId,
        turnRefId: turnRef.turnRefId,
        contentDigest: turnRef.contentDigest,
      }),
    );
    const okAdvisory = evaluateConversationAffectAdvisory({
      settings: optInSettings,
      turnRef,
      signals: [okSignal],
    });
    assert.equal(okAdvisory.status, "available");
    assert.equal(okAdvisory.contentDigest, turnRef.contentDigest);
    assert.equal(okAdvisory.piiExcluded, true);
    assert.equal(okAdvisory.egressOff, true);
    assert.equal(okAdvisory.forensicTruthClaimForbidden, true);
    assert.equal(okAdvisory.requiresHumanInterpretation, true);
    const serialized = JSON.stringify(okAdvisory);
    assert.equal(serialized.includes(rawMessage), false);
    assert.equal(serialized.includes(fakeEmail), false);
    assert.equal(serialized.includes(fakePhone), false);
    assert.equal(serialized.includes(fakeToken), false);
  });

  it("enforces epistemic separation, offline unavailable degradation, and live timestamp freshness", () => {
    assert.throws(
      () => createConversationAffectSignal(baseSignalInput({ epistemicStatus: "observed" })),
      (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "OBSERVED_HYPOTHESIS_CONFLATION",
    );
    assert.throws(
      () => createConversationAffectSignal(baseSignalInput({ forensicTruth: true })),
      (err: unknown) => err instanceof AffectAdvisoryGateError && err.code === "FORENSIC_TRUTH_CLAIM_FORBIDDEN",
    );

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ref-1",
      threadRefId: "thread-ref-1",
      turnRefId: "turn-ref-1",
      messageText: "今日は少し急ぎで確認したいことがあります。",
    });
    const signal = createConversationAffectSignal(baseSignalInput({ observedAt: "2026-12-29T08:00:00.000Z" }));

    const offline = evaluateConversationAffectAdvisory({
      settings: { ...optInSettings, online: false },
      turnRef,
      signals: [signal],
    });
    assert.equal(offline.status, "unavailable");
    assert.equal(offline.failCode, "RUNTIME_OFFLINE");
    assert.equal(offline.blocksMessageSend, false);

    const runtimeDown = evaluateConversationAffectAdvisory({
      settings: optInSettings,
      turnRef,
      signals: [signal],
      runtimeAvailable: false,
    });
    assert.equal(runtimeDown.status, "unavailable");
    assert.equal(runtimeDown.failCode, "RUNTIME_OFFLINE");

    const stale = evaluateConversationAffectAdvisory({
      settings: optInSettings,
      turnRef,
      signals: [signal],
      live: true,
      now: Date.parse("2026-12-29T09:00:00.000Z"),
    });
    assert.equal(stale.status, "unavailable");
    assert.equal(stale.failCode, "STALE_OR_FUTURE_TIMESTAMP");

    const future = evaluateConversationAffectAdvisory({
      settings: optInSettings,
      turnRef,
      signals: [signal],
      live: true,
      now: Date.parse("2026-12-29T07:59:00.000Z"),
    });
    assert.equal(future.status, "unavailable");
    assert.equal(future.failCode, "STALE_OR_FUTURE_TIMESTAMP");
  });

  it("wraps Murakumo agent-chat turns as proposalOnly without ranking users or blocking message send", async () => {
    const store = createOntologyStore(ontologyIr, RULES, { upsert: ["archive-space", "edit-message"] });
    const created = store.execute(
      "create-space",
      {
        spaceId: "space-agent-affect-1",
        spaceType: "agent-chat",
        spaceState: "active",
        displayName: "Affect Advisory 検証",
        modelId: DEFAULT_MURAKUMO_MODEL_ID,
        isArchived: false,
        egressPermitted: false,
        executionMode: "VALIDATE_AND_EXECUTE",
        validationDigest: "governed",
        governanceStatus: "recorded",
        createdAt: "2026-12-29T08:00:00.000Z",
      },
      new Date("2026-12-29T08:00:00.000Z"),
    );
    assert.equal(created.ok, true);

    const fetchImpl: MurakumoFetch = async () =>
      new Response(
        JSON.stringify({
          model: DEFAULT_MURAKUMO_MODEL_ID,
          choices: [{ message: { role: "assistant", content: "落ち着いて整理しましょう。" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );

    const murakumo = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl,
    });
    let seq = 0;
    const prompt = "提出前に丁寧な言い回しかだけ確認したいです。";
    const chatOutcome = await runAgentChatTurn({
      store,
      murakumo,
      spaceId: "space-agent-affect-1",
      prompt,
      createId: (prefix) => `${prefix}-${++seq}`,
      now: () => new Date("2026-12-29T08:01:00.000Z"),
    });
    assert.equal(chatOutcome.ok, true);
    if (!chatOutcome.ok) return;

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-agent-affect-1",
      threadRefId: String(chatOutcome.userMessage.messageId),
      turnRefId: String(chatOutcome.userMessage.messageId),
      messageText: prompt,
    });

    const textSignal = createConversationAffectSignal({
      signalId: "sig-text-chat",
      spaceRefId: turnRef.spaceRefId,
      threadRefId: turnRef.threadRefId,
      turnRefId: turnRef.turnRefId,
      contentDigest: turnRef.contentDigest,
      modality: "text",
      perspective: "expressed",
      modelId: "murakumo:qwen4-35b-a3b",
      modelVersion: "2026-12-29",
      valence: 0.72,
      arousal: 0.25,
      dominance: 0.55,
      urgency: 0.3,
      confidence: 0.85,
      categories: { caring: 0.65 },
      context: "authoring-expression-check",
      consentScope: validConsent,
      observedAt: "2026-12-29T08:01:00.000Z",
    });

    const audioSignal = createConversationAffectSignal({
      signalId: "sig-audio-chat",
      spaceRefId: turnRef.spaceRefId,
      threadRefId: turnRef.threadRefId,
      turnRefId: turnRef.turnRefId,
      contentDigest: turnRef.contentDigest,
      modality: "audio",
      perspective: "perceived-hypothesis",
      modelId: "qwen:qwen2.5-omni-7b",
      modelVersion: "2026-12-29",
      valence: 0.2,
      arousal: 0.82,
      dominance: 0.4,
      urgency: 0.84,
      confidence: 0.78,
      categories: { nervousness: 0.71 },
      context: "authoring-expression-check",
      consentScope: validConsent,
      observedAt: "2026-12-29T08:01:00.000Z",
    });

    const defaultWrapped = attachConversationAffectAdvisory(chatOutcome, { turnRef, signals: [textSignal] });
    assert.equal(defaultWrapped.ok, true);
    assert.equal(defaultWrapped.affectAdvisory.status, "unavailable");
    assert.equal(defaultWrapped.affectAdvisory.blocksMessageSend, false);

    const optInWrapped = attachConversationAffectAdvisory(chatOutcome, {
      settings: { ...optInSettings, context: "authoring-expression-check" },
      turnRef,
      signals: [textSignal, audioSignal],
      live: true,
      now: Date.parse("2026-12-29T08:02:00.000Z"),
    });
    assert.equal(optInWrapped.ok, true);
    assert.equal(optInWrapped.affectAdvisory.status, "available");
    assert.equal(optInWrapped.affectAdvisory.proposalOnly, true);
    assert.equal(optInWrapped.affectAdvisory.authorityMutated, false);
    assert.equal(optInWrapped.affectAdvisory.userRankingMutated, false);
    assert.equal(optInWrapped.affectAdvisory.userScoringForbidden, true);
    assert.equal(optInWrapped.affectAdvisory.blocksMessageSend, false);
    assert.equal(optInWrapped.affectAdvisory.hints.modalityIncongruenceHint, true);
    assert.equal(optInWrapped.affectAdvisory.hints.recommendCarefulTone, true);
    assert.equal(JSON.stringify(optInWrapped.affectAdvisory).includes(prompt), false);
    assert.equal(JSON.stringify(optInWrapped.affectAdvisory).includes("落ち着いて整理しましょう。"), false);

    assert.equal(store.view.list("Message").filter((m) => m.messageRole === "user").length, 1);
    assert.equal(store.view.list("Message").filter((m) => m.messageRole === "agent").length, 1);
  });
});

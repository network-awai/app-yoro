import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_YORO_AFFECT_MODEL_ID,
  buildConversationTurnRef,
  createConversationAffectSignal,
  evaluateBrowserConversationAffectAdvisory,
  readBrowserAffectAdvisorySettings,
  type AffectConsentScope,
  type YoroAffectAdvisorySettings,
} from "../../src/awai-osdk/affect-advisory.js";

const validConsent: AffectConsentScope = {
  reversible: true,
  externalTransmission: false,
  piiIncluded: false,
  impactScope: "self-conversation-advisory",
};

const globalHost = globalThis as { __YORO_AFFECT_ADVISORY__?: Partial<YoroAffectAdvisorySettings> | null };

afterEach(() => {
  delete globalHost.__YORO_AFFECT_ADVISORY__;
  vi.restoreAllMocks();
});

describe("browser affect-advisory boundary", () => {
  it("defaults strictly OFF with zero network calls", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const settings = readBrowserAffectAdvisorySettings();
    expect(settings.enabled).toBe(false);

    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ui-1",
      threadRefId: "thread-ui-1",
      turnRefId: "turn-ui-1",
      messageText: "default-off browser message body",
    });
    const advisory = evaluateBrowserConversationAffectAdvisory({ turnRef, signals: [] });
    expect(advisory.status).toBe("unavailable");
    expect(advisory.failCode).toBe("ADVISORY_DISABLED");
    expect(advisory.blocksMessageSend).toBe(false);
    expect(advisory.proposalOnly).toBe(true);
    expect(advisory.authorityMutated).toBe(false);
    expect(JSON.stringify(advisory)).not.toContain("default-off browser message body");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("supports explicit opt-in with valid consent and fails closed on blocked models or EU AI Act contexts", () => {
    const turnRef = buildConversationTurnRef({
      spaceRefId: "space-ui-2",
      threadRefId: "thread-ui-2",
      turnRefId: "turn-ui-2",
      messageText: "opt-in advisory check",
    });
    const signal = createConversationAffectSignal({
      signalId: "sig-ui-1",
      spaceRefId: turnRef.spaceRefId,
      threadRefId: turnRef.threadRefId,
      turnRefId: turnRef.turnRefId,
      contentDigest: turnRef.contentDigest,
      modality: "text",
      perspective: "expressed",
      modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
      modelVersion: "2026-12-29",
      valence: 0.6,
      arousal: 0.4,
      dominance: 0.5,
      urgency: 0.2,
      confidence: 0.85,
      categories: { neutral: 0.6 },
      context: "authoring-expression-check",
      consentScope: validConsent,
      observedAt: "2026-12-29T08:00:00.000Z",
    });

    globalHost.__YORO_AFFECT_ADVISORY__ = {
      enabled: true,
      context: "authoring-expression-check",
      consentScope: validConsent,
      modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
      online: true,
    };
    const available = evaluateBrowserConversationAffectAdvisory({ turnRef, signals: [signal] });
    expect(available.status).toBe("available");
    expect(available.proposalOnly).toBe(true);
    expect(available.userRankingMutated).toBe(false);
    expect(available.blocksMessageSend).toBe(false);
    expect(JSON.stringify(available)).not.toContain("opt-in advisory check");

    for (const blocked of ["qwen:qwen2.5-omni-3b", "hume:expression-measurement-api"]) {
      globalHost.__YORO_AFFECT_ADVISORY__ = {
        enabled: true,
        context: "authoring-expression-check",
        consentScope: validConsent,
        modelId: blocked,
        online: true,
      };
      const rejected = evaluateBrowserConversationAffectAdvisory({ turnRef, signals: [signal] });
      expect(rejected.status).toBe("unavailable");
      expect(rejected.failCode).toBe("LICENSE_GATE_FAILED");
    }

    globalHost.__YORO_AFFECT_ADVISORY__ = {
      enabled: true,
      context: "workplace-monitoring",
      consentScope: validConsent,
      modelId: DEFAULT_YORO_AFFECT_MODEL_ID,
      online: true,
    };
    const prohibited = evaluateBrowserConversationAffectAdvisory({ turnRef, signals: [signal] });
    expect(prohibited.status).toBe("unavailable");
    expect(prohibited.failCode).toBe("CONTEXT_PROHIBITED");
  });

  it("production sources contain zero forbidden Hume SaaS, lg-student, or Hermes references", () => {
    const uiRoot = resolve(import.meta.dirname, "../..");
    const repoRoot = resolve(uiRoot, "..");
    const bannedPatterns = [
      ["api", "hume", "ai"].join("."),
      ["lg", "hume"].join("_"),
      ["her", "mes"].join(""),
    ];

    const collectTs = (dir: string): string[] =>
      (readdirSync(dir, { recursive: true }) as string[])
        .filter((f) => /\.(?:mts|tsx?)$/.test(f) && !f.endsWith(".test.mts") && !f.endsWith(".test.ts") && !f.endsWith(".test.tsx"))
        .map((f) => join(dir, f));

    const targets = [
      ...collectTs(join(uiRoot, "src")),
      ...(readdirSync(join(repoRoot, "osdk")) as string[])
        .filter((f) => /\.mts$/.test(f) && !f.endsWith(".test.mts"))
        .map((f) => join(repoRoot, "osdk", f)),
      ...(readdirSync(join(repoRoot, "operations")) as string[])
        .filter((f) => /\.mts$/.test(f) && !f.endsWith(".test.mts"))
        .map((f) => join(repoRoot, "operations", f)),
    ];

    for (const file of targets) {
      const content = readFileSync(file, "utf8").toLowerCase();
      for (const token of bannedPatterns) {
        expect(content, `${file} must not reference ${token}`).not.toContain(token);
      }
    }
  });
});

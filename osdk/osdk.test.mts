import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ACTION_BINDINGS, CROSS_ONTOLOGY_MODE, ONTOLOGY_RID, type ActionApiName } from "./constants.mts";
import { RULES } from "./domain-rules.mts";
import {
  DEFAULT_MURAKUMO_MODEL_ID,
  createMurakumoAgentChatClient,
  listAgentChatSpaces,
  runAgentChatTurn,
  validateMurakumoEndpoint,
  type MurakumoFetch,
} from "./murakumo.mts";
import { createOntologyStore } from "./ontology-runtime.mts";
import { computeValidationDigest, createDomainOsdkRuntime, getSchemaSummary } from "./runtime.mts";

const osdkDir = import.meta.dirname;
const ontologyIr = JSON.parse(readFileSync(join(osdkDir, "ontology.json"), "utf8"));

describe("network-awai/app-yoro Palantir OSDK & Kotoba OaC", () => {
  it("matches compiled ontology IR, generated SDK manifest, and Kotoba OaC companion", () => {
    const manifest = JSON.parse(readFileSync(join(osdkDir, "sdk-manifest.json"), "utf8")) as {
      ontologyRid: string;
      ontologySha256: string;
      sdkTreeSha256: string;
      fileCount: number;
    };
    const summary = getSchemaSummary();

    assert.equal(manifest.ontologyRid, ONTOLOGY_RID);
    assert.match(manifest.ontologySha256, /^[0-9a-f]{64}$/);
    assert.match(manifest.sdkTreeSha256, /^[0-9a-f]{64}$/);
    assert.ok(manifest.fileCount >= 6);
    assert.ok(summary.objectTypes.length >= 3);
    assert.ok(summary.actionTypes.length >= 3);
    assert.ok(summary.linkTypes.length >= 2);
    assert.equal(summary.kotobaOacPresent, true);

    const oacTxt = readFileSync(join(osdkDir, "ontology.oac.kotoba"), "utf8");
    assert.match(oacTxt, /\(:schema-version "kotoba\/oac\/v1"\)/);

    if (CROSS_ONTOLOGY_MODE) {
      assert.equal(summary.interfaceTypes.length, 0, "Zero duplicate local interfaces in cross-ontology mode");
      assert.ok(summary.importedInterfaceTypes.includes("gov.DomainGovernedArtifact"));
      assert.ok(summary.importedObjectTypes.includes("gov.RepositoryAnchor"));
      assert.ok(summary.crossOntologyLinks.length >= 2, "Expected >= 2 cross-ontology defineLinks");
      assert.equal(summary.docsManifestPresent, true);
      assert.match(oacTxt, /\(:imports \[/);
    }
  });

  it("enforces VALIDATE_ONLY -> VALIDATE_AND_EXECUTE and Green-Cross fail-closed", () => {
    const runtime = createDomainOsdkRuntime();
    const firstAction = Object.keys(ACTION_BINDINGS)[0] as ActionApiName;
    const binding = ACTION_BINDINGS[firstAction];

    // Reject missing primary key fail-closed
    const badPk = runtime.executeAction(firstAction, "VALIDATE_ONLY", { egressPermitted: false });
    assert.equal(badPk.ok, false);

    // Reject egressPermitted=true fail-closed (ADR-2608130100)
    const badEgress = runtime.executeAction(firstAction, "VALIDATE_ONLY", {
      [binding.primaryKey]: "id-1",
      egressPermitted: true,
    });
    assert.equal(badEgress.ok, false);

    // Reject secret leak (ADR-0093)
    const badSecretKey = runtime.executeAction(firstAction, "VALIDATE_ONLY", {
      [binding.primaryKey]: "id-secret-key",
      egressPermitted: false,
      token: "synthetic-redacted-key",
    });
    assert.equal(badSecretKey.ok, false);

    const badSecretVal = runtime.executeAction(firstAction, "VALIDATE_ONLY", {
      [binding.primaryKey]: "id-secret-val",
      egressPermitted: false,
      note: ["ghp", "syntheticTest00000000000000000"].join("_"),
    });
    assert.equal(badSecretVal.ok, false);

    // Pass VALIDATE_ONLY then VALIDATE_AND_EXECUTE
    const payload: Record<string, unknown> = {
      [binding.primaryKey]: "id-valid-001",
      egressPermitted: false,
      executionMode: "VALIDATE_ONLY",
      governanceStatus: "admitted",
      createdAt: "2026-12-15T00:00:00.000Z",
    };
    const digest = computeValidationDigest(payload);
    payload.validationDigest = digest;

    const dry = runtime.executeAction(firstAction, "VALIDATE_ONLY", payload);
    assert.equal(dry.ok, true);
    assert.equal(runtime.listObjects(binding.objectType).length, 0);

    const exec = runtime.executeAction(firstAction, "VALIDATE_AND_EXECUTE", {
      ...payload,
      executionMode: "VALIDATE_AND_EXECUTE",
    });
    assert.equal(exec.ok, true);
    assert.equal(runtime.listObjects(binding.objectType).length, 1);

    // Reject duplicate execution idempotency violation
    const dup = runtime.executeAction(firstAction, "VALIDATE_AND_EXECUTE", payload);
    assert.equal(dup.ok, false);
  });
});

describe("in-repo OSDK + Murakumo agent-chat", () => {
  const retiredProxy = ["https://chat-agent", "etzhayyim", "com"].join(".");

  function baseSpaceParams(overrides: Record<string, unknown>) {
    return {
      spaceId: "space-agent-1",
      spaceType: "agent-chat",
      spaceState: "active",
      displayName: "Murakumo 相談",
      modelId: DEFAULT_MURAKUMO_MODEL_ID,
      isArchived: false,
      egressPermitted: false,
      executionMode: "VALIDATE_AND_EXECUTE",
      validationDigest: "governed",
      governanceStatus: "recorded",
      createdAt: "2026-12-24T00:00:00.000Z",
      ...overrides,
    };
  }

  function createSeqId() {
    let seq = 0;
    return (prefix: string) => `${prefix}-${++seq}`;
  }

  it("enforces a strict Murakumo endpoint allowlist and fails closed", () => {
    assert.equal(validateMurakumoEndpoint({ endpoint: null }).ok, false);
    assert.equal(validateMurakumoEndpoint({ endpoint: "" }).ok, false);

    const unconfigured = validateMurakumoEndpoint({ endpoint: "   " });
    assert.equal(unconfigured.ok, false);
    if (!unconfigured.ok) assert.equal(unconfigured.code, "MURAKUMO_UNCONFIGURED");

    for (const bad of [
      retiredProxy,
      `${retiredProxy}/runs/stream`,
      "https://api.gftd.co/v1",
      "http://127.0.0.1:8788/v1",
      "http://169.254.169.254/latest",
      "http://api.murakumo.cloud/v1",
      "http://user:pass@127.0.0.1:18236/v1",
      "http://127.0.0.1:18236/v1?debug=1",
      "http://127.0.0.1:18236/other",
    ]) {
      const res = validateMurakumoEndpoint({ endpoint: bad, allowOwnedHttps: true });
      assert.equal(res.ok, false, `expected rejection for ${bad}`);
      if (!res.ok) assert.equal(res.code, "MURAKUMO_ENDPOINT_REJECTED", `unexpected code for ${bad}`);
    }

    const httpsOff = validateMurakumoEndpoint({ endpoint: "https://api.murakumo.cloud/v1" });
    assert.equal(httpsOff.ok, false);
    if (!httpsOff.ok) assert.equal(httpsOff.code, "MURAKUMO_EGRESS_DISABLED");

    const httpsOn = validateMurakumoEndpoint({ endpoint: "https://api.murakumo.cloud/v1", allowOwnedHttps: true });
    assert.equal(httpsOn.ok, true);
    if (httpsOn.ok) {
      assert.equal(httpsOn.routeKind, "owned-https");
      assert.equal(httpsOn.completionsUrl, "https://api.murakumo.cloud/v1/chat/completions");
    }

    const loopback = validateMurakumoEndpoint({ endpoint: "http://127.0.0.1:18236/v1" });
    assert.equal(loopback.ok, true);
    if (loopback.ok) {
      assert.equal(loopback.routeKind, "loopback");
      assert.equal(loopback.completionsUrl, "http://127.0.0.1:18236/v1/chat/completions");
    }
  });

  it("enforces agent-chat space and message domain rules and lists agent-chat spaces", () => {
    const store = createOntologyStore(ontologyIr, RULES, { upsert: ["archive-space", "edit-message"] });
    const now = new Date("2026-12-24T01:00:00.000Z");

    const missingModel = store.execute("create-space", baseSpaceParams({ spaceId: "space-no-model", modelId: "" }), now);
    assert.equal(missingModel.ok, false);
    if (!missingModel.ok) assert.equal(missingModel.code, "AGENT_MODEL_REQUIRED");

    const modelOnRegular = store.execute("create-space", baseSpaceParams({ spaceId: "space-reg-model", spaceType: "space" }), now);
    assert.equal(modelOnRegular.ok, false);
    if (!modelOnRegular.ok) assert.equal(modelOnRegular.code, "AGENT_MODEL_ONLY_FOR_AGENT_CHAT");

    const regular = store.execute("create-space", baseSpaceParams({ spaceId: "space-reg", spaceType: "space", modelId: undefined }), now);
    assert.equal(regular.ok, true);

    const agent = store.execute("create-space", baseSpaceParams({ spaceId: "space-agent-1" }), now);
    assert.equal(agent.ok, true);

    const agentInRegular = store.execute(
      "post-message",
      {
        messageId: "msg-bad-agent",
        spaceId: "space-reg",
        messageState: "sent",
        messageRole: "agent",
        bodyText: "should fail",
        isEdited: false,
        isRevoked: false,
        sentAt: now.toISOString(),
        egressPermitted: false,
        executionMode: "VALIDATE_AND_EXECUTE",
        validationDigest: "governed",
        governanceStatus: "recorded",
        createdAt: now.toISOString(),
      },
      now,
    );
    assert.equal(agentInRegular.ok, false);
    if (!agentInRegular.ok) assert.equal(agentInRegular.code, "AGENT_MESSAGE_ONLY_IN_AGENT_CHAT");

    const agentSpaces = listAgentChatSpaces(store.view.list("Space"));
    assert.equal(agentSpaces.length, 1);
    assert.equal(agentSpaces[0]?.spaceId, "space-agent-1");
  });

  it("persists user and agent messages via OSDK post-message across turns with loopback Murakumo", async () => {
    const store = createOntologyStore(ontologyIr, RULES, { upsert: ["archive-space", "edit-message"] });
    const created = store.execute("create-space", baseSpaceParams({ spaceId: "space-agent-1" }), new Date("2026-12-24T01:00:00.000Z"));
    assert.equal(created.ok, true);

    const calls: Array<{ url: string; init: RequestInit; body: { model: string; messages: Array<{ role: string; content: string }> } }> = [];
    const fetchImpl: MurakumoFetch = async (url, init) => {
      const body = JSON.parse(String(init.body ?? "{}"));
      calls.push({ url, init, body });
      return new Response(
        JSON.stringify({
          model: DEFAULT_MURAKUMO_MODEL_ID,
          choices: [{ message: { role: "assistant", content: `reply-${calls.length}` } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const murakumo = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl,
    });
    const nextId = createSeqId();
    let tick = Date.parse("2026-12-24T01:01:00.000Z");
    const now = () => new Date((tick += 10));

    const turn1 = await runAgentChatTurn({ store, murakumo, spaceId: "space-agent-1", prompt: "hello", createId: nextId, now });
    assert.equal(turn1.ok, true);
    const turn2 = await runAgentChatTurn({ store, murakumo, spaceId: "space-agent-1", prompt: "follow up", createId: nextId, now });
    assert.equal(turn2.ok, true);

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, "http://127.0.0.1:18236/v1/chat/completions");
    assert.equal(calls[0]?.init.credentials, "omit");
    assert.equal((calls[0]?.init.headers as Record<string, string>).authorization, undefined);
    assert.deepEqual(calls[1]?.body.messages, [
      { role: "user", content: "hello" },
      { role: "assistant", content: "reply-1" },
      { role: "user", content: "follow up" },
    ]);

    const stored = store.view.list("Message").sort((a, b) => String(a.sentAt).localeCompare(String(b.sentAt)));
    assert.deepEqual(
      stored.map((m) => ({ role: m.messageRole, body: m.bodyText })),
      [
        { role: "user", body: "hello" },
        { role: "agent", body: "reply-1" },
        { role: "user", body: "follow up" },
        { role: "agent", body: "reply-2" },
      ],
    );
  });

  it("fails closed when Murakumo is unconfigured, offline, or receives/returns secrets", async () => {
    const store = createOntologyStore(ontologyIr, RULES, { upsert: ["archive-space", "edit-message"] });
    const created = store.execute("create-space", baseSpaceParams({ spaceId: "space-agent-1" }), new Date("2026-12-24T01:00:00.000Z"));
    assert.equal(created.ok, true);
    const nextId = createSeqId();

    const unconfiguredFetch = async () => {
      throw new Error("must not be called");
    };
    const unconfigured = createMurakumoAgentChatClient({ endpoint: null, fetchImpl: unconfiguredFetch });
    const rUnconf = await runAgentChatTurn({ store, murakumo: unconfigured, spaceId: "space-agent-1", prompt: "hi", createId: nextId });
    assert.equal(rUnconf.ok, false);
    if (!rUnconf.ok) assert.equal(rUnconf.code, "MURAKUMO_UNCONFIGURED");
    assert.equal(store.view.list("Message").filter((m) => m.messageRole === "agent").length, 0);

    const seenUrls: string[] = [];
    const offline = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl: async (url) => {
        seenUrls.push(url);
        return new Response("down", { status: 503 });
      },
    });
    const rOffline = await runAgentChatTurn({ store, murakumo: offline, spaceId: "space-agent-1", prompt: "ping", createId: nextId });
    assert.equal(rOffline.ok, false);
    if (!rOffline.ok) assert.equal(rOffline.code, "MURAKUMO_UNAVAILABLE");
    assert.deepEqual(seenUrls, ["http://127.0.0.1:18236/v1/chat/completions"]);
    assert.ok(seenUrls.every((u) => !u.includes("etzhayyim")));
    assert.equal(store.view.list("Message").filter((m) => m.messageRole === "agent").length, 0);

    let secretPromptCalls = 0;
    const secretPromptClient = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl: async () => {
        secretPromptCalls++;
        return new Response("{}", { status: 200 });
      },
    });
    const fakeToken = ["ghp", "syntheticTest00000000000000000"].join("_");
    const rSecretPrompt = await runAgentChatTurn({
      store,
      murakumo: secretPromptClient,
      spaceId: "space-agent-1",
      prompt: `leak ${fakeToken}`,
      createId: nextId,
    });
    assert.equal(rSecretPrompt.ok, false);
    if (!rSecretPrompt.ok) assert.equal(rSecretPrompt.code, "MURAKUMO_SECRET_REJECTED");
    assert.equal(secretPromptCalls, 0);

    const secretReplyClient = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { role: "assistant", content: `bad ${fakeToken}` } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const rSecretReply = await runAgentChatTurn({
      store,
      murakumo: secretReplyClient,
      spaceId: "space-agent-1",
      prompt: "safe prompt",
      createId: nextId,
    });
    assert.equal(rSecretReply.ok, false);
    if (!rSecretReply.ok) assert.equal(rSecretReply.code, "MURAKUMO_SECRET_REJECTED");
    assert.equal(store.view.list("Message").filter((m) => m.messageRole === "agent").length, 0);
  });
});

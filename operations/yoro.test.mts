import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "..");
const descriptor = JSON.parse(readFileSync(resolve(root, "operations/descriptor.json"), "utf8"));
const ontology = JSON.parse(readFileSync(resolve(root, "osdk/ontology.json"), "utf8"));

test("Yoro descriptor is generated from the app ontology catalog", () => {
  assert.equal(descriptor.appId, "network.awai.yoro");
  assert.equal(descriptor.screen.id, "app");
  assert.equal(descriptor.operationsModule, "operations/yoro.mts");
  assert.equal(descriptor.bridgeRegistration.appId, descriptor.appId);
  assert.equal(descriptor.bridgeRegistration.prefix, "yoro");
  assert.deepEqual(descriptor.catalog.objects, ["Space", "Member", "Message", "Thread", "Mention", "Reaction"]);
  assert.deepEqual(descriptor.catalog.actions, ["create-space", "post-message", "edit-message", "archive-space", "add-reaction", "start-thread"]);
  assert.equal(descriptor.catalog.toolCount, 12);
  assert.equal(descriptor.operations.length, 12);
  assert.equal(descriptor.operations.filter((operation: any) => operation.readOnly).length, 6);
  assert.equal(descriptor.operations.filter((operation: any) => !operation.readOnly).length, 6);
  assert.equal(descriptor.screenTools.length, 2);
  assert.equal(descriptor.screenTools.filter((operation: any) => operation.visibility?.[0] === "app").length, 2);
});

test("every descriptor operation maps to an MCP tool, AG-UI event and A2UI component", () => {
  for (const operation of descriptor.operations) {
    const tool = descriptor.mcpTools.find((entry: any) => entry.operationId === operation.name);
    assert.ok(tool, `missing MCP tool for ${operation.name}`);
    assert.equal(tool.consentRequired, !operation.readOnly);
    assert.equal(tool.resourceUri, "ui://network.awai.yoro/app");
    const agUi = descriptor.agUiMappings.find((entry: any) => entry.operationId === operation.name);
    assert.ok(agUi, `missing AG-UI mapping for ${operation.name}`);
    assert.equal(agUi.eventName, operation.readOnly ? "STATE_SNAPSHOT" : "ACTION_REQUEST");
    const a2ui = descriptor.a2UiMappings.find((entry: any) => entry.operationId === operation.name);
    assert.ok(a2ui, `missing A2UI mapping for ${operation.name}`);
    assert.equal(a2ui.componentType, operation.readOnly ? "List" : "Button");
  }
  assert.ok(descriptor.a2UiMappings.every((entry: any) => entry.componentType !== "Text" || entry.sourceKind === "function"));
});

test("the operations module is the generated Itonami module shape and exposes the screen descriptor", () => {
  const source = readFileSync(resolve(root, "operations/yoro.mts"), "utf8");
  assert.match(source, /export const app = descriptor\.app/);
  assert.match(source, /export const screens = \[\{ \.\.\.descriptor\.screen, html: \(\) => buildScreen\(\) \}\]/);
  assert.match(source, /export const operations = \[/);
  assert.match(source, /\.\.\.descriptor\.operations\.map/);
  assert.match(source, /export function call\(/);
  assert.match(source, /consent: \(_args: Record<string, unknown>\) => consent\[operation\.name\]/);
});

test("screen tools carry app-only visibility and consent-gated writes", () => {
  assert.deepEqual(descriptor.screenTools.map((operation: any) => operation.name), ["get_state", "put_state"]);
  assert.deepEqual(descriptor.screenTools.map((operation: any) => operation.visibility), [["app"], ["app"]]);
  assert.equal(descriptor.screenTools.find((operation: any) => operation.name === "put_state").destructive, true);
  assert.equal(descriptor.screenTools.find((operation: any) => operation.name === "put_state").readOnly, false);
});

test("the screen module embeds the real app body bundle and marks MCP mode", () => {
  const screen = readFileSync(resolve(root, "operations/screen.mts"), "utf8");
  const main = readFileSync(resolve(root, "ui/src/main.tsx"), "utf8");
  assert.match(screen, /readFileSync\(resolve\(dist, "app\.js"\)/);
  assert.match(screen, /globalThis\.__YORO_MCP__=true/);
  assert.match(screen, /readFileSync\(resolve\(dist, "style\.css"\)/);
  assert.match(main, /yoro_get_state/);
  assert.match(main, /yoro_put_state/);
  assert.match(main, /engine\.execute =/);
});

test("the ontology source contains no orphan object or action outside the descriptor", () => {
  assert.deepEqual(Object.keys(ontology.ontology.objectTypes).filter((name) => descriptor.catalog.objects.includes(name)).sort(), [...descriptor.catalog.objects].sort());
  assert.deepEqual(Object.keys(ontology.ontology.actionTypes).sort(), [...descriptor.catalog.actions].sort());
});

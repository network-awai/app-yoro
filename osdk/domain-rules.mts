// Domain rules for the six actions present in the current generated Yoro SDK.
// Parameter types, required fields and allowed values come from ontology.json.
import { assertNoContactData, fail, type DomainRule } from "./ontology-runtime.mts";

const governed = (p: Record<string, unknown>) => {
  if (p.egressPermitted === true) fail("ADR-2608130100:EGRESS_REJECTED");
  if (p.executionMode !== "VALIDATE_AND_EXECUTE" && p.executionMode !== "VALIDATE_ONLY") fail("GOVERNANCE_MODE_INVALID");
  if (!["admitted", "passed", "recorded"].includes(String(p.governanceStatus))) fail("GOVERNANCE_STATUS_INVALID");
};

export const RULES: Record<string, DomainRule> = {
  "create-space": (p) => {
    governed(p);
    if (!["space", "group-chat", "direct-message", "agent-chat"].includes(String(p.spaceType))) fail("SPACE_TYPE_INVALID");
    if (p.spaceType === "space" && !String(p.displayName ?? "").trim()) fail("SPACE_NAME_REQUIRED");
    if (p.spaceType === "direct-message" && p.isArchived === true) fail("DM_NOT_ARCHIVED");
    if (p.spaceType === "agent-chat" && !String(p.modelId ?? "").trim()) fail("AGENT_MODEL_REQUIRED");
    if (p.spaceType !== "agent-chat" && String(p.modelId ?? "").trim()) fail("AGENT_MODEL_ONLY_FOR_AGENT_CHAT");
    assertNoContactData(p.displayName);
    return { spaceState: p.spaceState === "archived" ? "archived" : "active" };
  },
  "archive-space": (p, _v, { target }) => {
    governed(p);
    if (!target) fail("SPACE_NOT_FOUND");
    if (p.spaceState !== "archived") fail("ARCHIVE_STATE_REQUIRED");
    return { isArchived: true };
  },
  "post-message": (p, view) => {
    governed(p);
    if (!String(p.bodyText ?? "").trim()) fail("MESSAGE_EMPTY");
    if (p.messageRole === "system") fail("SYSTEM_MESSAGES_ARE_HOST_ONLY");
    if (p.messageRole !== "user" && p.messageRole !== "agent") fail("ROLE_SENDER_MISMATCH");
    if (p.messageRole === "agent") {
      const spaceId = String(p.spaceId ?? "").trim();
      const space = spaceId ? view.get("Space", spaceId) : undefined;
      if (!space || space.spaceType !== "agent-chat") fail("AGENT_MESSAGE_ONLY_IN_AGENT_CHAT");
    }
    assertNoContactData(p.bodyText);
    return { messageState: "sent" };
  },
  "edit-message": (p, _v, { target }) => {
    governed(p);
    if (!target) fail("MESSAGE_NOT_FOUND");
    if (target?.messageRole === "agent") fail("ONLY_USER_MESSAGES_ARE_EDITABLE");
    if (!String(p.bodyText ?? "").trim()) fail("MESSAGE_EMPTY");
    assertNoContactData(p.bodyText);
    return { isEdited: true, messageState: "edited" };
  },
  "add-reaction": (p) => {
    governed(p);
    if (!String(p.emojiSymbol ?? "").trim()) fail("REACTION_EMPTY");
    if (p.reactionCount !== 1) fail("REACTION_COUNT_INVALID");
    return {};
  },
  "start-thread": (p) => {
    governed(p);
    if (!String(p.rootMessageId ?? "").trim()) fail("ROOT_MESSAGE_REQUIRED");
    if (p.replyCount !== 0) fail("NEW_THREAD_HAS_NO_REPLIES");
    return {};
  },
};

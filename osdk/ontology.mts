import {
  type InterfaceType,
  type ObjectType,
  OntologyEntityTypeEnum,
  defineCreateObjectAction,
  defineLink,
  defineObject,
  importOntologyEntity,
  importSharedPropertyType,
} from "@osdk/maker";

const str = () => ({ type: "string" as const });
const int = () => ({ type: "integer" as const });
const dbl = () => ({ type: "double" as const });
const bool = () => ({ type: "boolean" as const });
const ts = () => ({ type: "timestamp" as const });

const oneOf = (values: readonly string[]) => ({
  type: "oneOf" as const,
  oneOf: values.map((value) => ({
    label: value,
    value: { type: "string" as const, string: value },
  })),
});

const reqStr = () => ({ customParameterType: "string" as const, required: true });
const reqInt = () => ({ customParameterType: "integer" as const, required: true });
const reqDbl = () => ({ customParameterType: "double" as const, required: true });
const reqBool = () => ({ customParameterType: "boolean" as const, required: true });
const reqTs = () => ({ customParameterType: "timestamp" as const, required: true });
const reqChoice = (values: readonly string[]) => ({
  customParameterType: "string" as const,
  required: true,
  allowedValues: oneOf(values),
});

// Canonical SharedPropertyTypes imported from com-junkawasaki/west-manifest governance-core (zero local duplication)
export const sptValidationDigest = importSharedPropertyType({
  apiName: "validationDigest",
  packageName: "gov",
  typeHint: "string",
});
export const sptExecutionMode = importSharedPropertyType({
  apiName: "executionMode",
  packageName: "gov",
  typeHint: "string",
});
export const sptEgressPermitted = importSharedPropertyType({
  apiName: "egressPermitted",
  packageName: "gov",
  typeHint: "boolean",
});
export const sptGovernanceStatus = importSharedPropertyType({
  apiName: "governanceStatus",
  packageName: "gov",
  typeHint: "string",
});

// Canonical InterfaceType imported from west-manifest.governance-core
export const extDomainGovernedArtifact = {
  __type: OntologyEntityTypeEnum.INTERFACE_TYPE,
  apiName: "gov.DomainGovernedArtifact",
  displayMetadata: {
    displayName: "DomainGovernedArtifact",
    description: "Canonical governed artifact interface imported from west-manifest governance-core.",
  },
  status: { type: "active" as const },
  extendsInterfaces: [],
  links: [],
  propertiesV2: {
    "gov.validationDigest": { required: true, sharedPropertyType: sptValidationDigest },
    "gov.executionMode": { required: true, sharedPropertyType: sptExecutionMode },
    "gov.egressPermitted": { required: true, sharedPropertyType: sptEgressPermitted },
    "gov.governanceStatus": { required: true, sharedPropertyType: sptGovernanceStatus },
  },
  propertiesV3: {
    "gov.validationDigest": { required: true, sharedPropertyType: sptValidationDigest },
    "gov.executionMode": { required: true, sharedPropertyType: sptExecutionMode },
    "gov.egressPermitted": { required: true, sharedPropertyType: sptEgressPermitted },
    "gov.governanceStatus": { required: true, sharedPropertyType: sptGovernanceStatus },
  },
} as const;
importOntologyEntity(extDomainGovernedArtifact as unknown as Parameters<typeof importOntologyEntity>[0]);

// Canonical parent ObjectTypes imported for cross-ontology defineLink
export const extRepositoryAnchor = {
  __type: OntologyEntityTypeEnum.OBJECT_TYPE,
  apiName: "gov.RepositoryAnchor",
  displayName: "Repository Anchor",
  pluralDisplayName: "Repository Anchors",
  primaryKeyPropertyApiName: "repoId",
  titlePropertyApiName: "repoId",
  properties: [
    { apiName: "repoId", type: "string", displayName: "Repository ID" },
    { apiName: "org", type: "string", displayName: "Owned Organization" },
    { apiName: "verificationState", type: "string", displayName: "Verification State" },
  ],
} as const;
importOntologyEntity(extRepositoryAnchor as unknown as Parameters<typeof importOntologyEntity>[0]);

export const extCanonicalParent = {
  __type: OntologyEntityTypeEnum.OBJECT_TYPE,
  apiName: "oac.SekaiShushuDomain",
  displayName: "Sekai Shushu Domain",
  pluralDisplayName: "Sekai Shushu Domains",
  primaryKeyPropertyApiName: "domainId",
  titlePropertyApiName: "domainId",
  properties: [
    { apiName: "domainId", type: "string", displayName: "Canonical Parent ID" },
    { apiName: "canonicalCode", type: "string", displayName: "Canonical Code" },
  ],
} as const;
importOntologyEntity(extCanonicalParent as unknown as Parameters<typeof importOntologyEntity>[0]);

const interfaceMapping = [
  {
    implements: extDomainGovernedArtifact as unknown as InterfaceType,
    propertyMapping: [
      { interfaceProperty: "gov.validationDigest", mapsTo: "validationDigest" },
      { interfaceProperty: "gov.executionMode", mapsTo: "executionMode" },
      { interfaceProperty: "gov.egressPermitted", mapsTo: "egressPermitted" },
      { interfaceProperty: "gov.governanceStatus", mapsTo: "governanceStatus" },
    ],
  },
];

export const objSpace = defineObject({
  apiName: "Space",
  displayName: "Space",
  pluralDisplayName: "Spaces",
  description: "A chat space that can be a regular space, group chat, direct message, or agent-chat conversation.",
  primaryKeyPropertyApiName: "spaceId",
  titlePropertyApiName: "spaceId",
  implementsInterfaces: interfaceMapping,
  properties: {
    spaceId: str(),
    spaceType: str(),
    spaceState: str(),
    displayName: str(),
    modelId: str(),
    isArchived: bool(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const objMember = defineObject({
  apiName: "Member",
  displayName: "Member",
  pluralDisplayName: "Members",
  description: "A participant in a space, either a human user or an agent.",
  primaryKeyPropertyApiName: "memberId",
  titlePropertyApiName: "memberId",
  implementsInterfaces: interfaceMapping,
  properties: {
    memberId: str(),
    personId: str(),
    memberKind: str(),
    memberRole: str(),
    memberState: str(),
    memberAudience: str(),
    notificationLevel: str(),
    spaceId: str(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const objMessage = defineObject({
  apiName: "Message",
  displayName: "Message",
  pluralDisplayName: "Messages",
  description: "A single message posted in a space, authored by a user, agent, or system.",
  primaryKeyPropertyApiName: "messageId",
  titlePropertyApiName: "messageId",
  implementsInterfaces: interfaceMapping,
  properties: {
    messageId: str(),
    messageState: str(),
    messageRole: str(),
    bodyText: str(),
    isEdited: bool(),
    isRevoked: bool(),
    sentAt: ts(),
    spaceId: str(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const objThread = defineObject({
  apiName: "Thread",
  displayName: "Thread",
  pluralDisplayName: "Threads",
  description: "A reply thread attached to a message within a space.",
  primaryKeyPropertyApiName: "threadId",
  titlePropertyApiName: "threadId",
  implementsInterfaces: interfaceMapping,
  properties: {
    threadId: str(),
    rootMessageId: str(),
    replyCount: int(),
    lastReplyAt: ts(),
    isClosed: bool(),
    messageId: str(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const objMention = defineObject({
  apiName: "Mention",
  displayName: "Mention",
  pluralDisplayName: "Mentions",
  description: "An @-mention reference within a message pointing to a member or all members.",
  primaryKeyPropertyApiName: "mentionId",
  titlePropertyApiName: "mentionId",
  implementsInterfaces: interfaceMapping,
  properties: {
    mentionId: str(),
    mentionKind: str(),
    handle: str(),
    isResolved: bool(),
    messageId: str(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const objReaction = defineObject({
  apiName: "Reaction",
  displayName: "Reaction",
  pluralDisplayName: "Reactions",
  description: "An emoji or symbol reaction added by a member to a message.",
  primaryKeyPropertyApiName: "reactionId",
  titlePropertyApiName: "reactionId",
  implementsInterfaces: interfaceMapping,
  properties: {
    reactionId: str(),
    emojiSymbol: str(),
    reactionCount: int(),
    reactedAt: ts(),
    messageId: str(),
    repositoryAnchorId: str(),
    canonicalTargetId: str(),
    ontologyVerificationState: str(),
    validationDigest: { type: "string" as const, sharedPropertyType: sptValidationDigest },
    executionMode: { type: "string" as const, sharedPropertyType: sptExecutionMode },
    egressPermitted: { type: "boolean" as const, sharedPropertyType: sptEgressPermitted },
    governanceStatus: { type: "string" as const, sharedPropertyType: sptGovernanceStatus },
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const linkSpaceHasMember = defineLink({
  apiName: "spaceHasMember",
  one: {
    object: objSpace,
    metadata: {
      apiName: "members",
      displayName: "members",
      pluralDisplayName: "members",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objMember,
    metadata: {
      apiName: "space",
      displayName: "space",
      pluralDisplayName: "space",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "spaceId",
});

export const linkSpaceHasMessage = defineLink({
  apiName: "spaceHasMessage",
  one: {
    object: objSpace,
    metadata: {
      apiName: "messages",
      displayName: "messages",
      pluralDisplayName: "messages",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objMessage,
    metadata: {
      apiName: "space",
      displayName: "space",
      pluralDisplayName: "space",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "spaceId",
});

export const linkMessageHasThread = defineLink({
  apiName: "messageHasThread",
  one: {
    object: objMessage,
    metadata: {
      apiName: "threads",
      displayName: "threads",
      pluralDisplayName: "threads",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objThread,
    metadata: {
      apiName: "rootMessage",
      displayName: "rootMessage",
      pluralDisplayName: "rootMessage",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "messageId",
});

export const linkMessageHasMention = defineLink({
  apiName: "messageHasMention",
  one: {
    object: objMessage,
    metadata: {
      apiName: "mentions",
      displayName: "mentions",
      pluralDisplayName: "mentions",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objMention,
    metadata: {
      apiName: "message",
      displayName: "message",
      pluralDisplayName: "message",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "messageId",
});

export const linkMessageHasReaction = defineLink({
  apiName: "messageHasReaction",
  one: {
    object: objMessage,
    metadata: {
      apiName: "reactions",
      displayName: "reactions",
      pluralDisplayName: "reactions",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objReaction,
    metadata: {
      apiName: "message",
      displayName: "message",
      pluralDisplayName: "message",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "messageId",
});

export const linkToRepositoryAnchor = defineLink({
  apiName: "yoroChatOntologyToRepositoryAnchor",
  one: {
    object: extRepositoryAnchor as unknown as ObjectType,
    metadata: {
      apiName: "yoroChatOntologyGovernedRecords",
      displayName: "yoroChatOntologyGovernedRecords",
      pluralDisplayName: "yoroChatOntologyGovernedRecords",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objSpace,
    metadata: {
      apiName: "repositoryAnchor",
      displayName: "repositoryAnchor",
      pluralDisplayName: "repositoryAnchor",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "repositoryAnchorId",
});

export const linkToCanonicalParent = defineLink({
  apiName: "yoroChatOntologyToCanonicalParent",
  one: {
    object: extCanonicalParent as unknown as ObjectType,
    metadata: {
      apiName: "yoroChatOntologyDomainItems",
      displayName: "yoroChatOntologyDomainItems",
      pluralDisplayName: "yoroChatOntologyDomainItems",
      visibility: "NORMAL",
    },
  },
  toMany: {
    object: objSpace,
    metadata: {
      apiName: "canonicalDomain",
      displayName: "canonicalDomain",
      pluralDisplayName: "canonicalDomain",
      visibility: "NORMAL",
    },
  },
  manyForeignKeyProperty: "canonicalTargetId",
});

export const actionCreateSpace = defineCreateObjectAction({
  objectType: objSpace,
  apiName: "create-space",
  displayName: "Create Space",
  description: "Creates a new space of the specified type with an initial display name and optional model binding for agent-chat spaces.",
  status: "active",
  parameterConfiguration: {
    spaceId: reqStr(),
    spaceType: reqStr(),
    spaceState: reqStr(),
    displayName: reqStr(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

export const actionPostMessage = defineCreateObjectAction({
  objectType: objMessage,
  apiName: "post-message",
  displayName: "Post Message",
  description: "Posts a new message, optionally in a space. Its author, mentions and thread are not stored yet (2027-01-01, AWAI-5153).",
  status: "active",
  parameterConfiguration: {
    messageId: reqStr(),
    messageState: reqStr(),
    messageRole: reqStr(),
    bodyText: reqStr(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

export const actionEditMessage = defineCreateObjectAction({
  objectType: objMessage,
  apiName: "edit-message",
  displayName: "Edit Message",
  description: "Modifies the body text of an existing message and marks it as edited.",
  status: "active",
  parameterConfiguration: {
    messageId: reqStr(),
    messageState: reqStr(),
    messageRole: reqStr(),
    bodyText: reqStr(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

export const actionArchiveSpace = defineCreateObjectAction({
  objectType: objSpace,
  apiName: "archive-space",
  displayName: "Archive Space",
  description: "Archives a space, preventing further messages and marking all members as left.",
  status: "active",
  parameterConfiguration: {
    spaceId: reqStr(),
    spaceType: reqStr(),
    spaceState: reqStr(),
    displayName: reqStr(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

export const actionAddReaction = defineCreateObjectAction({
  objectType: objReaction,
  apiName: "add-reaction",
  displayName: "Add Reaction",
  description: "Adds an emoji reaction to a message by a member.",
  status: "active",
  parameterConfiguration: {
    reactionId: reqStr(),
    emojiSymbol: reqStr(),
    reactionCount: reqInt(),
    reactedAt: reqTs(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

export const actionStartThread = defineCreateObjectAction({
  objectType: objThread,
  apiName: "start-thread",
  displayName: "Start Thread",
  description: "Creates a new reply thread that names its root message. It is not checked yet that this message exists, and the space is not stored (2027-01-01, AWAI-5153).",
  status: "active",
  parameterConfiguration: {
    threadId: reqStr(),
    rootMessageId: reqStr(),
    replyCount: reqInt(),
    lastReplyAt: reqTs(),
    egressPermitted: reqBool(),
    executionMode: reqChoice(["VALIDATE_ONLY", "VALIDATE_AND_EXECUTE"]),
    validationDigest: reqStr(),
    governanceStatus: reqChoice(["admitted", "passed", "recorded", "blocked"]),
    createdAt: reqTs(),
  },
});

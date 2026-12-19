<!-- Auto-generated from osdk/ontology.mts + osdk/ontology.oac.kotoba. Do not hand-edit. -->
# network-awai/app-yoro — Palantir OSDK & Kotoba OaC

- **Ontology RID**: `ri.ontology.main.ontology.network-awai-app-yoro-v1`
- **Display Name**: Yoro Chat Ontology
- **Verification State**: `hypothesis`
- **Canonical Interface**: `gov.DomainGovernedArtifact` (zero local interface duplication)
- **Canonical Parent Target**: `oac.SekaiShushuDomain`
- **Cross-Ontology Links (2)**: `yoroChatOntologyToRepositoryAnchor` -> `gov.RepositoryAnchor`, `yoroChatOntologyToCanonicalParent` -> `oac.SekaiShushuDomain`
- **Indexed Markdown Artifacts**: 1 (`osdk/docs-manifest.oac.kotoba`)

## Local ObjectTypes (6)
- `Space` (PK: `spaceId`) — A chat space that can be a regular space, group chat, direct message, or agent-chat conversation.
- `Member` (PK: `memberId`) — A participant in a space, either a human user or an agent.
- `Message` (PK: `messageId`) — A single message posted in a space, authored by a user, agent, or system.
- `Thread` (PK: `threadId`) — A reply thread attached to a message within a space.
- `Mention` (PK: `mentionId`) — An @-mention reference within a message pointing to a member or all members.
- `Reaction` (PK: `reactionId`) — An emoji or symbol reaction added by a member to a message.

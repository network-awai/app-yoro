import { useMemo, useState } from "react";
import type { Osdk } from "@osdk/client";
import { useOsdkObjects } from "@osdk/react";
import { ActionButton, Dialog, SkeletonBar } from "@osdk/react-components/primitives";
import { Button, Card, Container, Field, Heading, Navigation, SearchField, Stack, Status } from "@awai/ui/react";
import { Member, Mention, Message, Reaction, Space, Thread, addReaction, archiveSpace, createSpace, editMessage, postMessage, startThread } from "@yoro/osdk";
import { newId, nowIso, useAction, useAwai } from "./awai-osdk/osdk.js";
import { archiveThroughCanonicalConsent } from "./consent.js";
import { SPACE_TYPE_JA, type SpaceType } from "./lib.js";

export type ScreenState = "loading" | "empty" | "denied" | "error" | "stale" | "unknown";
export interface YoroScreenProps { forcedState?: ScreenState; }
type SpaceObj = Osdk.Instance<Space>;

const STATE_COPY: Record<ScreenState, { title: string; detail: string }> = {
  loading: { title: "チャットを読み込んでいます。", detail: "読み込みが終わるまで、値は表示しません。" },
  empty: { title: "チャットはまだありません。", detail: "最初のスペースを作ると、ここに表示されます。" },
  denied: { title: "チャットを表示できません。", detail: "この端末では、チャットを見る許可がありません。" },
  error: { title: "チャットを読み込めませんでした。", detail: "通信をやり直してください。" },
  stale: { title: "チャットが古い可能性があります。", detail: "読み込み済みの内容は残していますが、最新とは確認できません。" },
  unknown: { title: "チャットの状態を確認できません。", detail: "値が未確認のため、件数や内容を表示しません。" },
};

function stateFromError(error: unknown): ScreenState {
  const status = (error as { status?: number } | null)?.status;
  const code = (error as { code?: string } | null)?.code;
  if (status === 401 || status === 403 || code === "PERMISSION_DENIED" || code === "DENIED") return "denied";
  if (status === 503 || status === 504 || code === "STALE") return "stale";
  if (status === 502 || code === "UNKNOWN") return "unknown";
  return "error";
}

const spaceTypeLabel = (type: unknown): string => SPACE_TYPE_JA[type as SpaceType] ?? "チャット";
const spaceName = (space: SpaceObj): string => String(space.displayName ?? "") || spaceTypeLabel(space.spaceType);
const governed = { egressPermitted: false, executionMode: "VALIDATE_AND_EXECUTE", validationDigest: "governed", governanceStatus: "recorded" } as const;

export function YoroScreen({ forcedState }: YoroScreenProps) {
  if (forcedState) return <YoroStateView state={forcedState} />;
  return <YoroWorkspace />;
}

function YoroStateView({ state }: { state: ScreenState }) {
  const copy = STATE_COPY[state];
  return (
    <Container className="yoro-shell" data-state={state}>
      <Stack>
        <Heading level={1}>よろ</Heading>
        <Status>{state}</Status>
        <Card>
          <Heading level={2}>{copy.title}</Heading>
          <p>{copy.detail}</p>
          {state === "loading" ? <SkeletonBar width="72%" height={16} /> : null}
          {state === "error" ? <Button onClick={() => window.location.reload()}>再読み込み</Button> : null}
          {state === "empty" ? <Button onClick={() => window.location.reload()}>最初のスペースを作る</Button> : null}
        </Card>
      </Stack>
    </Container>
  );
}

function YoroWorkspace() {
  const { me } = useAwai();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, isLoading, error, refetch } = useOsdkObjects(Space, { pageSize: 200, orderBy: { createdAt: "desc" } });
  const state: ScreenState | "ready" = isLoading ? "loading" : error ? stateFromError(error) : data && data.length === 0 ? "empty" : "ready";
  const spaces = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data ?? []).filter((space) => !needle || spaceName(space).toLowerCase().includes(needle));
  }, [data, query]);
  const create = useAction(createSpace);
  const archive = useAction(archiveSpace);
  const selected = spaces.find((space) => space.spaceId === selectedId) ?? spaces[0];

  async function createSpaceAction(type: Exclude<SpaceType, "agent-chat">, name: string) {
    const ok = await create.run(
      { ...governed, spaceId: newId("space"), spaceType: type, spaceState: "active", displayName: name.trim() || spaceTypeLabel(type), isArchived: false, createdAt: nowIso() },
      "新しいチャットを作りました。",
    );
    if (ok) setCreating(false);
  }

  async function archiveSpaceAction(space: SpaceObj) {
    await archiveThroughCanonicalConsent(String(space.spaceId), spaceName(space), async () => {
      await archive.run(
        { ...governed, spaceId: space.spaceId, spaceType: space.spaceType ?? "space", spaceState: "archived", displayName: spaceName(space), isArchived: true, createdAt: space.createdAt ?? nowIso(), updatedAt: nowIso() },
        "スペースをアーカイブしました。",
      );
    });
  }

  if (state === "denied" || state === "error") return <YoroStateView state={state} />;
  return (
    <Container className="yoro-shell awai-native-host" data-state={state}>
      <Stack>
        <Heading level={1}>よろ</Heading>
        <Status>{state}</Status>
        {state === "stale" || state === "unknown" ? (
          <Card>
            <p>{state === "stale" ? "読み込み済みの内容は古い可能性があります。" : "値が未確認のため、件数や内容を表示しません。"}</p>
            <Button onClick={() => void refetch()}>再読み込み</Button>
          </Card>
        ) : null}
        <SearchField id="yoro-search" label="チャットを検索" value={query} onInput={(event) => setQuery((event.target as HTMLInputElement).value)} />
        <div className="yoro-toolbar">
          <ActionButton variant="primary" onClick={() => setCreating(true)} disabled={create.isPending}>新しいチャット</ActionButton>
          <Button variant="text" onClick={() => void refetch()}>再読み込み</Button>
        </div>
        <Card>
          <Heading level={2}>スペースとチャット</Heading>
          {state === "loading" ? <SkeletonBar width="100%" height={20} /> : null}
          {state === "empty" ? <p>まだチャットはありません。最初のスペースを作ってください。</p> : null}
          {state === "ready" && spaces.length === 0 ? <p>見つかりませんでした。</p> : null}
          <ul className="yoro-space-list">
            {spaces.map((space) => (
              <li key={space.spaceId}>
                <button type="button" className="yoro-space-row" aria-current={space.spaceId === selected?.spaceId ? "page" : undefined} onClick={() => setSelectedId(String(space.spaceId))}>
                  <strong>{spaceName(space)}</strong>
                  <span>{spaceTypeLabel(space.spaceType)}{space.spaceState === "archived" || space.isArchived ? "・アーカイブ済み" : ""}</span>
                </button>
                <Button variant="text" onClick={() => void archiveSpaceAction(space)}>アーカイブする</Button>
              </li>
            ))}
          </ul>
        </Card>
        {selected ? <SpaceManagement space={selected} /> : null}
        <p className="awai-caption awai-muted">スペースの一覧、メッセージ、スレッド、リアクションをこの画面で管理します。</p>
      </Stack>
      <Dialog isOpen={creating} onOpenChange={setCreating} title="新しいチャット" footer={<Button onClick={() => setCreating(false)}>閉じる</Button>}>
        <NewSpaceForm onSubmit={createSpaceAction} busy={create.isPending} />
      </Dialog>
      <Navigation label="よろの画面" current="spaces" items={[{ id: "spaces", label: "スペース", href: "#spaces" }]} />
    </Container>
  );
}

function SpaceManagement({ space }: { space: SpaceObj }) {
  const messages = useOsdkObjects(Message, { pageSize: 200 });
  const members = useOsdkObjects(Member, { pageSize: 200 });
  const reactions = useOsdkObjects(Reaction, { pageSize: 200 });
  const threads = useOsdkObjects(Thread, { pageSize: 200 });
  const mentions = useOsdkObjects(Mention, { pageSize: 200 });
  const post = useAction(postMessage);
  const edit = useAction(editMessage);
  const react = useAction(addReaction);
  const thread = useAction(startThread);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const ownMessages = (messages.data ?? []).filter((message) => message.spaceId === space.spaceId);
  const first = ownMessages[0];
  const now = nowIso();

  async function postMessageAction() {
    if (!draft.trim()) return;
    const messageId = newId("msg");
    const ok = await post.run({ ...governed, messageId, spaceId: space.spaceId, messageState: "sent", messageRole: "user", bodyText: draft, isEdited: false, isRevoked: false, sentAt: now, createdAt: now }, "メッセージを投稿しました。");
    if (ok) setDraft("");
  }
  async function editMessageAction(message: Osdk.Instance<Message>) {
    const ok = await edit.run({ ...governed, messageId: message.messageId, spaceId: space.spaceId, messageState: "edited", messageRole: message.messageRole ?? "user", bodyText: editText, isEdited: true, isRevoked: false, sentAt: message.sentAt ?? now, createdAt: message.createdAt ?? now, updatedAt: now }, "メッセージを更新しました。");
    if (ok) { setEditingId(null); setEditText(""); }
  }
  async function addReactionAction(messageId: unknown, emoji: string) {
    await react.run({ ...governed, reactionId: newId("react"), messageId, emojiSymbol: emoji, reactionCount: 1, reactedAt: now, createdAt: now }, "リアクションを追加しました。");
  }
  async function startThreadAction(message: Osdk.Instance<Message>) {
    await thread.run({ ...governed, threadId: newId("thread"), rootMessageId: message.messageId, messageId: message.messageId, replyCount: 0, lastReplyAt: now, createdAt: now }, "スレッドを始めました。");
  }

  return (
    <Card className="yoro-management">
      <Heading level={2}>メッセージとスレッドの管理</Heading>
      <p className="awai-caption awai-muted">メンバー {members.data?.length ?? "未確認"} 人、メンション {mentions.data?.length ?? "未確認"} 件、リアクション {reactions.data?.length ?? "未確認"} 件、スレッド {threads.data?.length ?? "未確認"} 件を読み込みます。</p>
      <Field id="yoro-message-draft" label="投稿するメッセージ">{(attributes) => <textarea {...attributes} rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} />}</Field>
      <ActionButton variant="primary" disabled={!draft.trim() || post.isPending} onClick={() => void postMessageAction()}>投稿する</ActionButton>
      <ul className="yoro-message-list" aria-label="メッセージ">
        {ownMessages.map((message) => (
          <li key={message.messageId}>
            {editingId === message.messageId ? (
              <Stack>
                <Field id={`yoro-edit-${message.messageId}`} label="メッセージを直す">{(attributes) => <textarea {...attributes} rows={2} value={editText} onChange={(event) => setEditText(event.target.value)} />}</Field>
                <ActionButton variant="primary" onClick={() => void editMessageAction(message)}>保存する</ActionButton>
              </Stack>
            ) : (
              <>
                <p>{String(message.bodyText ?? "")}</p>
                <Button variant="text" onClick={() => { setEditingId(String(message.messageId)); setEditText(String(message.bodyText ?? "")); }}>直す</Button>
                <Button variant="text" onClick={() => void addReactionAction(message.messageId, "👍")}>👍で反応</Button>
                {!threads.data?.some((row) => row.rootMessageId === message.messageId) ? <Button variant="text" onClick={() => void startThreadAction(message)}>スレッドで返信</Button> : null}
              </>
            )}
          </li>
        ))}
      </ul>
      {first ? <p className="awai-caption awai-muted">最初のメッセージからスレッドとリアクションを管理できます。</p> : null}
    </Card>
  );
}

function NewSpaceForm({ onSubmit, busy }: { onSubmit: (type: Exclude<SpaceType, "agent-chat">, name: string) => Promise<void>; busy: boolean }) {
  const [type, setType] = useState<Exclude<SpaceType, "agent-chat">>("space");
  const [name, setName] = useState("");
  return (
    <Stack>
      <Field id="yoro-space-type" label="種類">{(attributes) => (
        <select {...attributes} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
          <option value="space">{SPACE_TYPE_JA.space}</option>
          <option value="group-chat">{SPACE_TYPE_JA["group-chat"]}</option>
          <option value="direct-message">{SPACE_TYPE_JA["direct-message"]}</option>
        </select>
      )}</Field>
      <Field id="yoro-space-name" label="名前">{(attributes) => <input {...attributes} value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />}</Field>
      <ActionButton variant="primary" disabled={busy || (type === "space" && !name.trim())} onClick={() => void onSubmit(type, name)}>作る</ActionButton>
    </Stack>
  );
}

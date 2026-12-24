import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { YoroScreen, type ScreenState } from "../../src/YoroScreen.js";
import { DEFAULT_MURAKUMO_MODEL_ID, createMurakumoAgentChatClient } from "../../src/awai-osdk/murakumo.js";
import { ARCHIVE_SELECTOR, createArchiveBroker } from "../../src/consent.js";
import { renderYoro } from "./helpers.js";

const labels: Record<ScreenState, string> = {
  loading: "チャットを読み込んでいます。",
  empty: "チャットはまだありません。",
  denied: "チャットを表示できません。",
  error: "チャットを読み込めませんでした。",
  stale: "チャットが古い可能性があります。",
  unknown: "チャットの状態を確認できません。",
};

afterEach(cleanup);

describe("YoroScreen", () => {
  it.each(Object.entries(labels) as Array<[ScreenState, string]>)("renders %s distinctly", (state, label) => {
    render(<YoroScreen forcedState={state} />);
    expect(screen.getByRole("heading", { name: label })).toBeInTheDocument();
    expect(screen.getByText(state)).toBeInTheDocument();
  });

  it("does not show zero for an unconfirmed state", () => {
    render(<YoroScreen forcedState="unknown" />);
    expect(screen.queryByText(/0 件|0件/)).not.toBeInTheDocument();
  });

  it("renders through OsdkProvider and creates a space with VALIDATE_ONLY before apply", async () => {
    const r = renderYoro();
    const validate = vi.spyOn(r.engine, "validate");
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "スペースとチャット" })).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "新しいチャット" }));
    await user.type(screen.getByLabelText("名前"), "読書会");
    await user.click(screen.getByRole("button", { name: "作る" }));
    await waitFor(() => expect(r.engine.view.list("Space")).toHaveLength(1));
    expect(r.engine.view.list("Space")[0]).toMatchObject({ displayName: "読書会", spaceType: "space", spaceState: "active" });
    expect(validate).toHaveBeenCalledWith("create-space", expect.objectContaining({ spaceId: expect.any(String), displayName: "読書会" }));
    expect(await screen.findByRole("button", { name: /読書会/ })).toBeInTheDocument();
  });

  it("declares archive consent through the canonical runtime broker", () => {
    const operation = createArchiveBroker(async () => ({ archived: true })).operations[0] as { consent: string; endpoint: { "browser-action": string } };
    expect(ARCHIVE_SELECTOR).toMatchObject({ capability: "awai.yoro.archive", service: "user-selected-space", operation: "archive-space" });
    expect(operation.consent).toBe("each-operation");
    expect(operation.endpoint["browser-action"]).toBe("archive");
  });

  it("creates an agent-chat space, lists it, and persists user and agent messages via OSDK + Murakumo", async () => {
    const requests: Array<{ url: string; messages: Array<{ role: string; content: string }> }> = [];
    const murakumo = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl: async (url, init) => {
        const parsed = JSON.parse(String(init.body ?? "{}")) as { messages: Array<{ role: string; content: string }> };
        requests.push({ url, messages: parsed.messages });
        return new Response(
          JSON.stringify({
            model: DEFAULT_MURAKUMO_MODEL_ID,
            choices: [{ message: { role: "assistant", content: `応答 ${requests.length}` } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const r = renderYoro({ murakumo });
    const validate = vi.spyOn(r.engine, "validate");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "新しいエージェントチャット" }));
    await user.type(screen.getByLabelText("名前"), "設計相談");
    await user.click(screen.getByRole("button", { name: "作る" }));

    await waitFor(() => expect(r.engine.view.list("Space")).toHaveLength(1));
    expect(r.engine.view.list("Space")[0]).toMatchObject({
      displayName: "設計相談",
      spaceType: "agent-chat",
      modelId: DEFAULT_MURAKUMO_MODEL_ID,
      spaceState: "active",
    });
    const agentList = await screen.findByRole("list", { name: "エージェントチャット一覧" });
    expect(await within(agentList).findByRole("button", { name: /設計相談/ })).toBeInTheDocument();

    const composer = await screen.findByLabelText("エージェントへのメッセージ");
    await user.type(composer, "最初の質問");
    await user.click(screen.getByRole("button", { name: "送信する" }));

    expect(await screen.findByText("応答 1")).toBeInTheDocument();
    await user.type(screen.getByLabelText("エージェントへのメッセージ"), "続きの質問");
    await user.click(screen.getByRole("button", { name: "送信する" }));

    expect(await screen.findByText("応答 2")).toBeInTheDocument();
    const persisted = r.engine.view
      .list("Message")
      .sort((a, b) => String(a.sentAt).localeCompare(String(b.sentAt)));
    expect(persisted.map((m) => ({ role: m.messageRole, text: m.bodyText }))).toEqual([
      { role: "user", text: "最初の質問" },
      { role: "agent", text: "応答 1" },
      { role: "user", text: "続きの質問" },
      { role: "agent", text: "応答 2" },
    ]);
    expect(validate).toHaveBeenCalledWith("post-message", expect.objectContaining({ messageRole: "user", bodyText: "最初の質問" }));
    expect(validate).toHaveBeenCalledWith("post-message", expect.objectContaining({ messageRole: "agent", bodyText: "応答 1" }));
    expect(requests).toHaveLength(2);
    expect(requests[0]?.url).toBe("http://127.0.0.1:18236/v1/chat/completions");
    expect(requests[1]?.messages).toEqual([
      { role: "user", content: "最初の質問" },
      { role: "assistant", content: "応答 1" },
      { role: "user", content: "続きの質問" },
    ]);
  });

  it("fails closed with zero network calls when Murakumo is unconfigured by default", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const r = renderYoro();
      const user = userEvent.setup();

      await user.click(await screen.findByRole("button", { name: "新しいエージェントチャット" }));
      await user.type(screen.getByLabelText("名前"), "未設定テスト");
      await user.click(screen.getByRole("button", { name: "作る" }));
      await waitFor(() => expect(r.engine.view.list("Space")).toHaveLength(1));

      await user.type(await screen.findByLabelText("エージェントへのメッセージ"), "こんにちは");
      await user.click(screen.getByRole("button", { name: "送信する" }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("未設定");
      const messages = r.engine.view.list("Message");
      expect(messages.filter((m) => m.messageRole === "user")).toHaveLength(1);
      expect(messages.filter((m) => m.messageRole === "agent")).toHaveLength(0);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("fails closed cleanly when Murakumo is offline without hitting external proxy URLs", async () => {
    const seenUrls: string[] = [];
    const retiredHost = ["chat-agent", "etzhayyim", "com"].join(".");
    const murakumo = createMurakumoAgentChatClient({
      endpoint: "http://127.0.0.1:18236/v1",
      fetchImpl: async (url) => {
        seenUrls.push(url);
        return new Response("offline", { status: 503 });
      },
    });
    const r = renderYoro({ murakumo });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "新しいエージェントチャット" }));
    await user.type(screen.getByLabelText("名前"), "オフラインテスト");
    await user.click(screen.getByRole("button", { name: "作る" }));
    await waitFor(() => expect(r.engine.view.list("Space")).toHaveLength(1));

    await user.type(await screen.findByLabelText("エージェントへのメッセージ"), "疎通確認");
    await user.click(screen.getByRole("button", { name: "送信する" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("代替送信はしません");
    const messages = r.engine.view.list("Message");
    expect(messages.filter((m) => m.messageRole === "user")).toHaveLength(1);
    expect(messages.filter((m) => m.messageRole === "agent")).toHaveLength(0);
    expect(seenUrls).toEqual(["http://127.0.0.1:18236/v1/chat/completions"]);
    expect(seenUrls.every((url) => !url.includes(retiredHost))).toBe(true);
  });
});

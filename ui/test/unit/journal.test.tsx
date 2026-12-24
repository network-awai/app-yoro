// AWAI-4391: an entry saved right before Android kills the app must still be there afterwards.
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { openJournal } from "../../src/awai-osdk/journal.js";
import { createYoroEngine, STORAGE_KEY } from "../../src/runtime.js";
import { renderYoro } from "./helpers.js";

afterEach(cleanup);

/** One device: localStorage that never reached the disk before kill(), and the native journal file. */
function device(local: string | null = null) {
  const inMemory = new Map(local === null ? [] : [[STORAGE_KEY, local]]);
  const d = {
    native: null as string | null,
    fail: "" as "" | "read" | "write",
    local: { getItem: (k: string) => inMemory.get(k) ?? null, setItem: (k: string, v: string) => void inMemory.set(k, v) },
    kill: () => inMemory.clear(),
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === "awai_journal_read") {
        if (d.fail === "read") throw "journal-unreadable";
        return d.native;
      }
      if (command !== "awai_journal_write") throw new Error(`unknown command ${command}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (d.fail === "write") throw "journal-io-failed";
      d.native = args!.journal as string;
      return null;
    },
  };
  return d;
}
type Device = ReturnType<typeof device>;
type Engine = ReturnType<typeof createYoroEngine>;
const open = (d: Device) => openJournal(STORAGE_KEY, d.local, d.invoke);
const restart = async (d: Device) => createYoroEngine(await open(d));

/** The buttons are drawn again once the first load is done. */
const ready = () => waitFor(() => expect(screen.queryByText("読み込んでいます。")).toBeNull());
const SAVED = ["読書会"];
const saved = (engine: Engine) => engine.view.list("Space").map((s) => s.displayName);
async function tap() {
  await userEvent.click(await screen.findByRole("button", { name: "新しいチャット" }));
  await userEvent.type(screen.getByLabelText("名前"), "読書会");
  await userEvent.click(screen.getByRole("button", { name: "作る" }));
}
async function save(_engine: Engine) {
  await tap();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

describe("journal storage (AWAI-4391)", () => {
  it("gives back an entry when the app is killed right after the save was reported", async () => {
    const d = device();
    const r = renderYoro({ journal: await open(d) });
    await ready();
    await save(r.engine);
    cleanup();
    d.kill();
    expect(d.local.getItem(STORAGE_KEY)).toBeNull();
    expect(saved(await restart(d))).toEqual(SAVED);
  });

  it("shows the error and saves nothing when the native write fails", async () => {
    const d = device();
    d.fail = "write";
    const r = renderYoro({ journal: await open(d) });
    await ready();
    await tap();
    expect((await screen.findAllByText("保存できませんでした。もう一度お試しください。")).length).toBeGreaterThan(0);
    expect(saved(r.engine)).toEqual([]);
    expect(saved(await restart(d))).toEqual([]);
  });

  it("takes over an existing localStorage journal and leaves the original in place", async () => {
    const first = device();
    const r = renderYoro({ journal: await open(first) });
    await ready();
    await save(r.engine);
    const old = first.native!;
    const d = device(old);
    expect(saved(await restart(d))).toEqual(SAVED);
    expect(d.native).toBe(old);
    expect(d.local.getItem(STORAGE_KEY)).toBe(old);
  });

  it("an unreadable native file shows a notice, stops saving and is not replaced (AWAI-4597)", async () => {
    const d = device();
    d.native = "{\"schema\":";
    d.fail = "read";
    const r = renderYoro({ journal: await open(d) });
    expect(await screen.findByText("保存内容を読めません。元のデータは保持し、上書きを停止しました。")).toBeInTheDocument();
    expect(r.engine.journalUnreadable).toEqual({ code: "ONTOLOGY_JOURNAL_UNREADABLE" });
    await ready();
    await tap();
    await waitFor(() => expect(document.querySelector(".kit-toast")?.textContent).not.toBe(""));
    expect(saved(r.engine)).toEqual([]);
    expect(d.native).toBe("{\"schema\":");
  });
});

// Negative controls for the screens: strict CSP (style-src 'self'), no HTML injection, no blocking
// dialogs, no hand-rolled network calls (all data goes through the generated OSDK client and the
// on-device engine), and the Android manifest asks for no INTERNET permission.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const src = join(root, "src");
const screens = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("awai-osdk"));
const read = (f: string) => readFileSync(join(src, f), "utf8");

describe("negative controls", () => {
  it.each(screens)("%s has no inline styles, HTML injection, blocking dialogs or network calls", (f) => {
    const code = read(f);
    expect(code).not.toMatch(/\bstyle=\{/);
    expect(code).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=/);
    expect(code).not.toMatch(/\b(?:window\.)?(?:alert|confirm|prompt)\(/);
    expect(code).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/);
  });
  it("index.html keeps the strict CSP", () => {
    const html = readFileSync(join(src, "index.html"), "utf8");
    expect(html).toContain("style-src 'self'");
    expect(html).toContain("connect-src ipc: http://ipc.localhost");
    expect(html).not.toMatch(/<style|<script>(?!<\/script>)/);
  });
  it("the Android app asks for no INTERNET permission", () => {
    const manifest = readFileSync(join(root, "src-tauri/gen/android/app/src/main/AndroidManifest.xml"), "utf8");
    expect(manifest).not.toContain("android.permission.INTERNET");
  });
  it("production sources contain zero references to the retired external chat-agent proxy", () => {
    const repoRoot = resolve(root, "..");
    const retiredHost = ["chat-agent", "etzhayyim", "com"].join(".");
    const targets: string[] = [
      ...screens.map((f) => join(src, f)),
      join(src, "awai-osdk/murakumo.ts"),
      ...(readdirSync(join(repoRoot, "osdk")) as string[])
        .filter((f) => /\.(?:mts|ts)$/.test(f) && !f.endsWith(".test.mts"))
        .map((f) => join(repoRoot, "osdk", f)),
      ...(readdirSync(join(repoRoot, "operations")) as string[])
        .filter((f) => /\.(?:mts|ts)$/.test(f) && !f.endsWith(".test.mts"))
        .map((f) => join(repoRoot, "operations", f)),
    ];
    for (const file of targets) {
      expect(readFileSync(file, "utf8"), file).not.toContain(retiredHost);
    }
  });
});

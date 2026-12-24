import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const ui = process.cwd();
const css = readFileSync(join(ui, "src/styles/yoro.css"), "utf8");
const tokens = readFileSync(join(ui, "vendor/awai-ui/awai-ui.css"), "utf8");
const themes = [...tokens.matchAll(/\{(--awai-background:[^}]*)\}/g)].map((m) => Object.fromEntries(m[1]!.split(";").filter(Boolean).map((d) => d.split(":") as [string, string])));

function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

test("the selected row names its own text color, readable in every theme (4.5:1)", () => {
  const rule = /\.yoro-space-row\[aria-current[^\]]*\]\s*\{([^}]*)\}/.exec(css)![1]!;
  const pick = (name: string) => new RegExp(`(?:^|[;\\s])${name}:\\s*var\\((--awai-\\w+)\\)`).exec(rule)![1]!;
  const fg = pick("color"), bg = pick("background");
  expect(themes.length).toBeGreaterThanOrEqual(3);
  for (const t of themes) expect(contrast(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(4.5);
});

test("rows keep their own look: the button decorator leaves them alone", () => {
  expect(readFileSync(join(ui, "src/App.tsx"), "utf8")).toMatch(/skip: "[^"]*\.yoro-space-row[,"]/);
});

test("no screen shows an internal state word", () => {
  for (const f of readdirSync(join(ui, "src")).filter((f) => f.endsWith("Screen.tsx"))) {
    const source = readFileSync(join(ui, "src", f), "utf8");
    expect(source).not.toMatch(/<Status>\{?(state|empty|ready|outcome\.code)\}?<\/Status>/);
    expect(source).not.toMatch(/>\s*(ready|empty|active|loading|private)\s*</);
    expect(source).not.toMatch(/\?\? "(active|private)"\)\}</);
  }
});

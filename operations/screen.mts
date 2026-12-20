// The MCP Apps screen is the app's own body UI: ui/src/index.html, ui/src/App.tsx,
// generated OSDK client and on-device runtime are bundled by Vite into ui/dist. The MCP
// host shim only supplies the Itonami screen's transport boundary; it does not fork UI.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "ui/dist");

export function buildScreen(): string {
  const indexPath = resolve(dist, "index.html");
  if (!existsSync(indexPath)) throw new Error("Yoro UI is not built: run pnpm --dir ui build before serving the MCP screen");
  const index = readFileSync(indexPath, "utf8");
  const app = readFileSync(resolve(dist, "app.js"), "utf8");
  const css = readFileSync(resolve(dist, "style.css"), "utf8");
  const payload = JSON.stringify({ app, css }).replaceAll("</", "<\\/");
  const csp = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><meta http-equiv="Content-Security-Policy" content="${csp}"><title>Yoro</title><style>${css}</style></head><body><div id="root"></div><script>globalThis.__YORO_MCP__=true;</script><script type="application/json" id="yoro-ui">${payload}</script><script type="module">const p=JSON.parse(document.getElementById('yoro-ui').textContent);const url=URL.createObjectURL(new Blob([p.app],{type:'text/javascript'}));await import(url);</script></body></html>`;
}

void root;

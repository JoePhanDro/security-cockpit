// Token-Verbrauch: JSON-Events von `opencode run --format json` lesen und protokollieren.
// Event-Zeilen: {"type":"text"|"reasoning"|"tool_use"|"step_start"|"step_finish"|"error"|…, "sessionID", "part": {…}}
// step_finish.part.tokens = { input, output, reasoning, cache: { read, write } }, step_finish.part.cost = Zahl.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ROOT } from "./config.mjs";

export const dataDir = () => process.env.COCKPIT_DATA_DIR || path.join(ROOT, ".cockpit-data");
export const LEDGER = () => path.join(dataDir(), "usage.jsonl");

export const emptyUsage = () => ({ input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, steps: 0, tools: 0 });
export const totalTokens = (u) => (u ? u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite : 0);

/** Fügt die Werte aus b zu a hinzu (in place). */
export function addUsage(a, b) {
  for (const k of Object.keys(emptyUsage())) a[k] = (a[k] || 0) + (Number(b?.[k]) || 0);
  return a;
}

/**
 * Zeilenweiser Parser für den JSON-Event-Strom. Lesbarer Text geht an onText;
 * Zeilen, die kein Event sind (ältere opencode-Versionen, Fehlermeldungen), werden unverändert durchgereicht.
 */
export class EventStream {
  constructor(onText = () => {}) {
    this.onText = onText;
    this.buf = "";
    this.usage = emptyUsage();
    this.sessionID = null;
    this.events = 0;
    this.lastKind = null;
  }

  push(chunk) {
    this.buf += String(chunk);
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      this.#line(line);
    }
  }

  end() {
    if (this.buf) this.#line(this.buf);
    this.buf = "";
    if (this.lastKind === "text") this.onText("\n");
  }

  #line(line) {
    const t = line.trim();
    let ev = null;
    if (t.startsWith("{")) { try { ev = JSON.parse(t); } catch { ev = null; } }
    if (!ev || typeof ev.type !== "string") { this.onText(line + "\n"); return; }
    this.events++;
    if (ev.sessionID && !this.sessionID) this.sessionID = ev.sessionID;
    const p = ev.part || {};
    if (p.sessionID && !this.sessionID) this.sessionID = p.sessionID;
    switch (ev.type) {
      case "text":
        if (p.text) { this.onText(p.text); this.lastKind = "text"; }
        break;
      case "tool_use": {
        this.usage.tools++;
        const st = p.state || {};
        const what = st.title || p.tool || "tool";
        const arg = st.input ? (st.input.filePath || st.input.path || st.input.command || st.input.pattern || st.input.query || "") : "";
        this.onText(`${this.lastKind === "text" ? "\n" : ""}▸ ${p.tool || "tool"}${arg ? `: ${String(arg).slice(0, 160)}` : what !== p.tool ? `: ${what}` : ""}${st.status === "error" ? ` ✘ ${String(st.error || "").slice(0, 200)}` : ""}\n`);
        this.lastKind = "tool";
        break;
      }
      case "step_finish": {
        const tk = p.tokens || {};
        this.usage.input += Number(tk.input) || 0;
        this.usage.output += Number(tk.output) || 0;
        this.usage.reasoning += Number(tk.reasoning) || 0;
        this.usage.cacheRead += Number(tk.cache?.read) || 0;
        this.usage.cacheWrite += Number(tk.cache?.write) || 0;
        this.usage.cost += Number(p.cost) || 0;
        this.usage.steps++;
        break;
      }
      case "error": {
        const e = ev.error || {};
        this.onText(`\n[opencode-Fehler: ${e.message || e.name || JSON.stringify(e).slice(0, 300)}]\n`);
        break;
      }
      case "retry":
        this.onText(`\n[Wiederholung ${ev.attempt ?? ""}: ${ev.error?.message || ""}]\n`);
        break;
      default:
        break;
    }
  }
}

/** Kosten: von opencode gemeldete Kosten, sonst aus konfigurierten Preisen (je 1 Mio. Tokens). */
export function costOf(u, prices) {
  if (!u) return null;
  if (u.cost > 0) return { amount: u.cost, source: "opencode", currency: prices?.currency || "USD" };
  if (!prices) return null;
  const p = (k) => Number(prices[k]) || 0;
  const amount = (u.input * p("input") + u.output * p("output") + u.reasoning * (p("reasoning") || p("output")) + u.cacheRead * (p("cacheRead") || p("input")) + u.cacheWrite * (p("cacheWrite") || p("input"))) / 1e6;
  return { amount, source: "preise", currency: prices.currency || "EUR" };
}

export function recordUsage(entry) {
  try {
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.appendFileSync(LEDGER(), JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
  } catch { /* Messung ist nie kritisch */ }
}

export function readLedger({ days = 14, now = Date.now(), file = LEDGER() } = {}) {
  if (!fs.existsSync(file)) return [];
  const since = now - days * 86_400_000;
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try { const e = JSON.parse(line); if (Date.parse(e.at) >= since) out.push(e); } catch { /* defekte Zeile überspringen */ }
  }
  return out;
}

/** Summen je Command (bzw. je Kategorie, z. B. „ra-map“) und gesamt. */
export function summarizeLedger(entries, prices) {
  const by = new Map();
  const total = emptyUsage();
  let runs = 0;
  const today = new Date().toISOString().slice(0, 10);
  const todayU = emptyUsage();
  for (const e of entries) {
    const key = e.command || "?";
    const s = by.get(key) || { command: key, runs: 0, usage: emptyUsage(), tokens: [] };
    s.runs++;
    addUsage(s.usage, e.usage);
    s.tokens.push(totalTokens(e.usage));
    by.set(key, s);
    addUsage(total, e.usage);
    if (String(e.at).slice(0, 10) === today) addUsage(todayU, e.usage);
    runs++;
  }
  const median = (a) => { if (!a.length) return 0; const x = [...a].sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
  const commands = [...by.values()].map(({ tokens, ...s }) => ({
    ...s, total: totalTokens(s.usage), median: median(tokens), perRun: s.runs ? Math.round(totalTokens(s.usage) / s.runs) : 0,
    cacheShare: s.usage.input + s.usage.cacheRead ? Math.round((s.usage.cacheRead / (s.usage.input + s.usage.cacheRead)) * 100) : 0,
    cost: costOf(s.usage, prices),
  })).sort((a, b) => b.total - a.total);
  return { runs, total: { ...total, tokens: totalTokens(total), cost: costOf(total, prices) }, today: { ...todayU, tokens: totalTokens(todayU), cost: costOf(todayU, prices) }, commands };
}

export const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} Mio.` : n >= 1e4 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));

/** Unterstützt das installierte opencode `run --format json`? Ergebnis wird je Prozess gemerkt. */
let formatProbe = null;
export function supportsJsonFormat(cmd) {
  if (!formatProbe) {
    formatProbe = new Promise((resolve) => {
      execFile(cmd, ["run", "--help"], { timeout: 20_000, env: { ...process.env, NO_COLOR: "1" } }, (err, stdout, stderr) => {
        resolve(/--format\b/.test(`${stdout}\n${stderr}`));
      });
    });
  }
  return formatProbe;
}
export function resetFormatProbe() { formatProbe = null; }

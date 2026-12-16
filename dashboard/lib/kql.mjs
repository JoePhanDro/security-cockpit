// KQL direkt ausführen – ohne LLM.
//  - "loganalytics" (Standard): az monitor log-analytics query – Sentinel-Workspace inkl. dorthin gestreamter Defender-XDR-Tabellen
//  - "hunting" (optional, kql.hunting.enabled=true): Microsoft Graph security/runHuntingQuery
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const MAX_ROWS = 1000;

/** Ersten ```kql-Block aus einer Notiz holen (oder den Text selbst, wenn kein Block). */
export function extractQuery(text) {
  const m = String(text).match(/```kql\s*\n([\s\S]*?)```/i);
  return (m ? m[1] : String(text)).trim();
}

/** Einfache Parameter: führende `let name = wert;`-Zeilen ohne Pipe. */
export function parseParams(query) {
  const params = [];
  for (const line of query.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("//")) continue;
    const m = t.match(/^let\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?);\s*(\/\/\s*(.*))?$/);
    if (!m) break; // Parameterblock endet bei der ersten Nicht-let-Zeile
    if (m[2].includes("|") || /^\(|=>/.test(m[2])) continue; // Unterabfragen/Funktionen sind keine Parameter
    params.push({ name: m[1], value: m[2].trim(), comment: (m[4] || "").trim() });
  }
  return params;
}

export function applyParams(query, overrides = {}) {
  return query.split("\n").map((line) => {
    const m = line.match(/^(\s*let\s+)([A-Za-z_][A-Za-z0-9_]*)(\s*=\s*)(.+?)(;\s*(\/\/.*)?)$/);
    if (!m || !(m[2] in overrides)) return line;
    const v = String(overrides[m[2]]).trim().replace(/;+\s*$/, "");
    if (!v || /[\n\r]/.test(v)) return line;
    return `${m[1]}${m[2]}${m[3]}${v}${m[5]}`;
  }).join("\n");
}

function run(cmd, args, { input = null, timeoutMs = 200_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const t = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Zeitüberschreitung")); }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(t); reject(new Error(`${cmd}: ${e.message}`)); });
    child.on("close", (code) => { clearTimeout(t); code === 0 ? resolve(out) : reject(new Error((err || out || `Exit ${code}`).trim().slice(0, 2000))); });
    if (input != null) child.stdin.end(input); else child.stdin.end();
  });
}

/** curl mit Header/Body aus 0600-Temp-Dateien (Token taucht nicht in der Prozessliste auf). */
async function curlJson(url, { headers = {}, body = null, form = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cockpit-"));
  try {
    const hFile = path.join(dir, "h");
    fs.writeFileSync(hFile, Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n", { mode: 0o600 });
    const args = ["-sS", "--max-time", "190", "-X", "POST", "-H", `@${hFile}`, "-w", "\n%{http_code}"];
    if (body != null) {
      const bFile = path.join(dir, "b");
      fs.writeFileSync(bFile, body, { mode: 0o600 });
      args.push("--data-binary", `@${bFile}`);
    }
    if (form) {
      const fFile = path.join(dir, "f");
      fs.writeFileSync(fFile, new URLSearchParams(form).toString(), { mode: 0o600 });
      args.push("--data-binary", `@${fFile}`);
    }
    args.push(url);
    const out = await run("curl", args);
    const idx = out.lastIndexOf("\n");
    const status = Number(out.slice(idx + 1));
    let json;
    try { json = JSON.parse(out.slice(0, idx)); } catch { json = { raw: out.slice(0, idx).slice(0, 2000) }; }
    return { status, json };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export class KqlEngine {
  constructor(config) {
    this.config = config;
    this.k = config.kql || {};
    this.token = null;
    this.lastRuns = new Map(); // path -> {at, rows, engine, error}
  }

  get huntingEnabled() {
    return this.k.hunting?.enabled === true;
  }

  engineFor(fm = {}) {
    if (!this.huntingEnabled) return "loganalytics"; // Standard: nur az / Log Analytics
    if (fm.engine === "hunting" || fm.engine === "loganalytics") return fm.engine;
    if (fm.product === "defender-xdr") return "hunting";
    return this.k.defaultEngine || "loganalytics";
  }

  /** Tabellen mit Daten im Workspace (Usage, letzte 30 Tage), 1 h gecacht. */
  async tables(force = false) {
    if (!force && this.tableCache && Date.now() - this.tableCache.at < 3_600_000) return this.tableCache;
    const q = "Usage | where TimeGenerated > ago(30d) | summarize MB = round(sum(Quantity), 1), LastSeen = max(TimeGenerated) by DataType | order by DataType asc";
    const res = await this.runLogAnalytics(q, "P30D");
    this.tableCache = { at: Date.now(), fetchedAt: new Date().toISOString(), tables: res.rows.map((r) => ({ name: r.DataType, mb: Number(r.MB), lastSeen: r.LastSeen })) };
    return this.tableCache;
  }

  async graphToken() {
    if (this.token && this.token.exp - 120_000 > Date.now()) return this.token.value;
    const h = this.k.hunting || {};
    const auth = h.auth || "azcli";
    let value, exp = Date.now() + 30 * 60_000;
    if (auth === "azcli") {
      value = (await run("az", ["account", "get-access-token", "--resource", "https://graph.microsoft.com", "--query", "accessToken", "-o", "tsv"])).trim();
    } else if (auth === "app") {
      const secret = process.env[h.clientSecretEnv || "COCKPIT_GRAPH_CLIENT_SECRET"];
      if (!h.tenantId || !h.clientId || !secret) throw new Error("App-Auth: tenantId/clientId in der Config und Secret in der Umgebungsvariable setzen");
      const r = await curlJson(`https://login.microsoftonline.com/${encodeURIComponent(h.tenantId)}/oauth2/v2.0/token`, {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        form: { grant_type: "client_credentials", client_id: h.clientId, client_secret: secret, scope: "https://graph.microsoft.com/.default" },
      });
      if (r.status !== 200) throw new Error(`Token-Anfrage fehlgeschlagen (${r.status}): ${r.json.error_description || r.json.error || ""}`);
      value = r.json.access_token;
      exp = Date.now() + (r.json.expires_in || 3600) * 1000;
    } else if (auth === "command") {
      if (!Array.isArray(h.tokenCommand) || !h.tokenCommand.length) throw new Error("kql.hunting.tokenCommand fehlt");
      value = (await run(h.tokenCommand[0], h.tokenCommand.slice(1))).trim().split(/\s+/).pop();
    } else throw new Error(`Unbekannte Auth-Methode: ${auth}`);
    if (!value) throw new Error("Kein Token erhalten");
    this.token = { value, exp };
    return value;
  }

  async runHunting(query, timespan) {
    const token = await this.graphToken();
    const body = { Query: query };
    if (timespan) body.Timespan = timespan;
    const r = await curlJson(this.k.hunting?.endpoint || "https://graph.microsoft.com/v1.0/security/runHuntingQuery", {
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (r.status === 401 || r.status === 403) {
      this.token = null;
      throw new Error(`Graph ${r.status}: Zugriff verweigert. Das Token braucht ThreatHunting.Read.All (az-CLI-Tokens haben das meist nicht → auth "app" oder "command", siehe README). ${r.json.error?.message || ""}`);
    }
    if (r.status !== 200) throw new Error(`Graph ${r.status}: ${r.json.error?.message || JSON.stringify(r.json).slice(0, 500)}`);
    const columns = (r.json.schema || []).map((c) => c.name || c.Name);
    const rows = r.json.results || [];
    return { columns: columns.length ? columns : Object.keys(rows[0] || {}), rows };
  }

  async runLogAnalytics(query, timespan) {
    const ws = this.k.workspaceId;
    if (!ws || ws.startsWith("00000000")) throw new Error("kql.workspaceId in cockpit.config.json setzen");
    const args = ["monitor", "log-analytics", "query", "--workspace", ws, "--analytics-query", query, "-o", "json"];
    if (timespan) args.push("--timespan", timespan);
    let out;
    try { out = await run("az", args); }
    catch (e) {
      if (/not in the 'monitor log-analytics'|misspelled|extension/i.test(e.message)) throw new Error(`az kennt 'monitor log-analytics query' nicht – ggf. 'az extension add --name log-analytics' oder az CLI aktualisieren. (${e.message.slice(0, 300)})`);
      if (/AuthorizationFailed|Forbidden|InsufficientAccessError|does not have/i.test(e.message)) throw new Error(`Keine Leserechte auf dem Workspace (benötigt z. B. Log Analytics Reader oder Microsoft Sentinel Reader). ${e.message.slice(0, 300)}`);
      if (/az login|AADSTS|expired/i.test(e.message)) throw new Error(`az-Anmeldung abgelaufen – im Terminal 'az login' ausführen. ${e.message.slice(0, 200)}`);
      throw e;
    }
    const rows = JSON.parse(out || "[]").map(({ TableName, ...r }) => r);
    return { columns: Object.keys(rows[0] || {}), rows };
  }

  async execute({ query, engine, timespan, notePath = null }) {
    if (!query || !query.trim()) throw new Error("Leere Query");
    if (query.length > 30_000) throw new Error("Query zu lang");
    const started = Date.now();
    const ts = timespan || this.k.defaultTimespan || "P7D";
    if (engine === "hunting" && !this.huntingEnabled) engine = "loganalytics";
    try {
      const res = engine === "hunting" ? await this.runHunting(query, ts) : await this.runLogAnalytics(query, ts);
      const total = res.rows.length;
      const result = { engine, timespan: ts, columns: res.columns, rows: res.rows.slice(0, MAX_ROWS), total, truncated: total > MAX_ROWS, ms: Date.now() - started };
      if (notePath) this.lastRuns.set(notePath, { at: new Date().toISOString(), rows: total, engine, error: null });
      return result;
    } catch (e) {
      if (notePath) this.lastRuns.set(notePath, { at: new Date().toISOString(), rows: null, engine, error: e.message });
      throw e;
    }
  }
}

/** Ergebnis als Markdown-Tabelle (für Notizen/Incidents). */
export function toMarkdown(result, maxRows = 50) {
  const esc = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 200);
  const head = `| ${result.columns.join(" | ")} |\n|${result.columns.map(() => "---").join("|")}|`;
  const body = result.rows.slice(0, maxRows).map((r) => `| ${result.columns.map((c) => esc(r[c])).join(" | ")} |`).join("\n");
  const note = result.total > maxRows ? `\n\n_${result.total} Zeilen, ${maxRows} angezeigt_` : "";
  return `${head}\n${body}${note}`;
}

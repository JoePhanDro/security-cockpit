// Feste Cloud-Check-Bibliothek (cloud-checks/*.kql, Azure Resource Graph). Ergebnisse unter Cockpit/80-Cloud/checks/.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";
import { graph } from "./posture.mjs";

export const CHECK_DIR = path.join(ROOT, "cloud-checks");
const SEV = ["kritisch", "hoch", "mittel", "niedrig", "info"];
const MAX_ROWS = 500;

/** Kopf-Kommentare (// key: value) + Query; Kommentarzeilen werden entfernt (az bekommt eine Zeile). */
export function parseCheck(text, file = "") {
  const meta = {};
  const query = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*\/\/\s*([a-z_]+):\s*(.*)$/i);
    if (m) meta[m[1].toLowerCase()] = m[2].trim();
    else if (!/^\s*\/\//.test(line) && line.trim()) query.push(line);
  }
  const errors = [];
  if (!/^[a-z0-9-]+$/.test(meta.id || "")) errors.push("id fehlt/ungültig");
  if (!meta.title) errors.push("title fehlt");
  if (!SEV.includes(meta.severity)) errors.push(`severity muss ${SEV.join("|")} sein`);
  if (!query.length) errors.push("Query fehlt");
  if (query.some((l) => /\/\//.test(l.replace(/@'[^']*'|'[^']*'|"[^"]*"/g, "")))) errors.push("Inline-Kommentare (//) in der Query sind nicht erlaubt");
  if (!/^\s*(resources|securityresources|authorizationresources|resourcecontainers|advisorresources|policyresources)\b/i.test(query[0] || "")) errors.push("Query muss mit einer Resource-Graph-Tabelle beginnen");
  return { file, id: meta.id, title: meta.title, severity: meta.severity, scope: meta.scope || "azure", description: meta.description || "", remediation: meta.remediation || "", query: query.join("\n"), errors };
}

export function listChecks(dir = CHECK_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".kql")).sort().map((f) => parseCheck(fs.readFileSync(path.join(dir, f), "utf8"), f));
}

export class CloudChecks {
  constructor(config, { dir = CHECK_DIR, runner = graph } = {}) {
    this.dir = dir;
    this.runner = runner;
    this.out = path.join(config.cockpitDir, "80-Cloud", "checks");
    this.latestFile = path.join(this.out, "latest.json");
  }

  latest() {
    try { return JSON.parse(fs.readFileSync(this.latestFile, "utf8")); } catch { return {}; }
  }

  list() {
    const last = this.latest();
    return listChecks(this.dir).map(({ query, ...c }) => ({ ...c, last: last[c.id] ? { at: last[c.id].at, count: last[c.id].count, error: last[c.id].error || null } : null }));
  }

  async run(id) {
    const checks = listChecks(this.dir).filter((c) => id === "all" || c.id === id);
    if (!checks.length) throw Object.assign(new Error(`Check ${id} nicht gefunden`), { status: 404 });
    const last = this.latest();
    const results = [];
    for (const c of checks) {
      if (c.errors.length) { results.push({ id: c.id, error: c.errors.join("; ") }); continue; }
      const at = new Date().toISOString();
      try {
        const rows = await this.runner(c.query);
        last[c.id] = { at, count: rows.length, rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS };
        this.#writeNote(c, last[c.id]);
        results.push({ id: c.id, count: rows.length });
      } catch (e) {
        last[c.id] = { ...(last[c.id] || {}), at, error: e.message };
        results.push({ id: c.id, error: e.message });
      }
    }
    fs.mkdirSync(this.out, { recursive: true });
    fs.writeFileSync(this.latestFile, JSON.stringify(last, null, 1));
    return results;
  }

  result(id) {
    const c = listChecks(this.dir).find((x) => x.id === id);
    if (!c) throw Object.assign(new Error(`Check ${id} nicht gefunden`), { status: 404 });
    return { ...c, last: this.latest()[id] || null };
  }

  #writeNote(c, r) {
    fs.mkdirSync(this.out, { recursive: true });
    const cols = Object.keys(r.rows[0] || {});
    const esc = (v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v)).replace(/\|/g, "\\|").replace(/\n/g, " ").slice(0, 160);
    const table = r.rows.length
      ? `| ${cols.join(" | ")} |\n|${cols.map(() => "---").join("|")}|\n${r.rows.slice(0, 200).map((x) => `| ${cols.map((k) => esc(x[k])).join(" | ")} |`).join("\n")}`
      : "Keine Treffer.";
    const md = `---\ntype: cloud-check\ncheck: ${c.id}\ntitle: ${JSON.stringify(c.title)}\nseverity: ${c.severity}\nscope: ${c.scope}\nfindings: ${r.count}\nrun: ${r.at.slice(0, 10)}\ntags: [cloud-check]\n---\n# ${c.title}\n\n${c.description}\n\n**Empfehlung:** ${c.remediation}\n\n**Treffer:** ${r.count}${r.truncated ? ` (gekürzt auf ${MAX_ROWS})` : ""} · Stand ${r.at.slice(0, 16).replace("T", " ")} UTC\n\n${table}\n\n_Quelle: cloud-checks/${c.file} (Azure Resource Graph, nur lesend)_\n`;
    fs.writeFileSync(path.join(this.out, `${c.id}.md`), md);
  }
}

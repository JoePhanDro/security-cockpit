// Risk Assessments: anlegen, Status, Extraktion, Freigabe, Excel-Export (deterministisch, ohne LLM).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { ROOT } from "./config.mjs";
import { parseNote } from "./vault.mjs";
import { ID_RULES, nextId } from "./ids.mjs";

const PY = process.env.COCKPIT_PYTHON || "python3";

function py(script, args, timeout = 600_000) {
  return new Promise((resolve, reject) => {
    execFile(PY, [path.join(ROOT, "scripts", script), ...args], { cwd: ROOT, timeout, maxBuffer: 20_000_000 }, (err, stdout, stderr) => {
      let json = null;
      try { json = JSON.parse(stdout.trim().split("\n").pop() || "null"); } catch { /* kein JSON */ }
      if (json && json.error) return reject(Object.assign(new Error(json.error), { details: json }));
      if (err && !json) return reject(new Error((stderr || err.message).trim().slice(0, 2000)));
      resolve(json);
    });
  });
}

const slugify = (s) => String(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "assessment";

function newestMtime(dir, skip = new Set()) {
  let max = 0, count = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".") || e.name.startsWith("~$") || skip.has(e.name)) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else { count++; max = Math.max(max, fs.statSync(f).mtimeMs); }
    }
  };
  walk(dir);
  return { max, count };
}

export class Assessments {
  constructor(config) {
    this.config = config;
    this.ra = config.riskAssessment || {};
  }

  get base() { return path.join(this.config.cockpitDir, "62-Assessments"); }

  dirOf(id) {
    if (!/^RA-\d{4}-\d{3,}$/.test(id)) throw new Error("Ungültige Assessment-ID");
    const hit = (fs.existsSync(this.base) ? fs.readdirSync(this.base) : []).find((d) => d === id || d.startsWith(id + "-"));
    if (!hit) throw new Error(`Assessment ${id} nicht gefunden`);
    return path.join(this.base, hit);
  }

  create(title) {
    title = String(title || "").trim();
    if (!title) throw new Error("Titel fehlt");
    const id = nextId(this.config.cockpitDir, ID_RULES.assessment());
    const dir = path.join(this.base, `${id}-${slugify(title)}`);
    fs.mkdirSync(path.join(dir, "input"), { recursive: true });
    const tplPath = path.join(this.config.cockpitDir, "_Templates", "assessment.md");
    const today = new Date().toISOString().slice(0, 10);
    let tpl = fs.existsSync(tplPath) ? fs.readFileSync(tplPath, "utf8") : "---\ntype: assessment\n---\n# {{title}}\n";
    tpl = tpl.replace(/^id:.*$/m, `id: ${id}`).replace(/^title:.*$/m, `title: ${JSON.stringify(title)}`)
      .replace(/\{\{date:YYYY-MM-DD\}\}/g, today).replace(/\{\{title\}\}/g, title);
    fs.writeFileSync(path.join(dir, "assessment.md"), tpl);
    fs.writeFileSync(path.join(dir, "input", "LIESMICH.txt"), "Eingangsdokumente hier ablegen (PDF, Word, Excel, PowerPoint, Markdown, Text).\nDanach im Cockpit-Dashboard 'Extrahieren'.\n");
    return this.status(id);
  }

  readRisks(id) {
    const f = path.join(this.dirOf(id), "risks.json");
    if (!fs.existsSync(f)) return null;
    return JSON.parse(fs.readFileSync(f, "utf8"));
  }

  status(id) {
    const dir = this.dirOf(id);
    const { fm } = parseNote(fs.existsSync(path.join(dir, "assessment.md")) ? fs.readFileSync(path.join(dir, "assessment.md"), "utf8") : "");
    const input = newestMtime(path.join(dir, "input"), new Set(["LIESMICH.txt"]));
    const extract = newestMtime(path.join(dir, "_extract"));
    let risks = null, riskError = null;
    try { risks = this.readRisks(id); } catch (e) { riskError = `risks.json nicht lesbar: ${e.message}`; }
    const list = risks?.risks || [];
    return {
      id, folder: path.relative(this.config.cockpitDir, dir).split(path.sep).join("/"),
      title: fm.title || id, status: fm.status || "angelegt", due: fm.due || null,
      inputFiles: input.count,
      extractCurrent: input.count > 0 && extract.count > 0 && extract.max >= input.max,
      extractFiles: Math.max(0, extract.count - 1),
      risks: list.length, approved: list.filter((r) => r.approved === true).length,
      exported: list.filter((r) => r.export).length, riskError,
      hasReport: fs.existsSync(path.join(dir, "report.md")),
    };
  }

  list() {
    if (!fs.existsSync(this.base)) return [];
    return fs.readdirSync(this.base)
      .filter((d) => /^RA-\d{4}-\d{3,}/.test(d))
      .map((d) => { try { return this.status(d.match(/^RA-\d{4}-\d{3,}/)[0]); } catch (e) { return { id: d, error: e.message }; } })
      .sort((a, b) => b.id.localeCompare(a.id));
  }

  extract(id) {
    const dir = this.dirOf(id);
    return py("ra_extract.py", [path.join(dir, "input"), path.join(dir, "_extract")]);
  }

  extractSources() {
    const src = path.join(ROOT, "methodik", "quellen");
    return py("ra_extract.py", [src, path.join(src, "_text")]);
  }

  async risks(id) {
    const data = this.readRisks(id);
    if (!data) return { data: null, issues: [] };
    const v = await py("ra_export.py", ["--validate", "--risks", path.join(this.dirOf(id), "risks.json")]);
    return { data, issues: v?.issues || [] };
  }

  /** Freigabe setzen: approvals = { key: true|false }. Exportierte Risiken bleiben unverändert. */
  approve(id, approvals = {}) {
    const f = path.join(this.dirOf(id), "risks.json");
    const data = JSON.parse(fs.readFileSync(f, "utf8"));
    let changed = 0;
    for (const r of data.risks || []) {
      if (r.key in approvals && !r.export && r.approved !== !!approvals[r.key]) {
        r.approved = !!approvals[r.key];
        r.approved_at = r.approved ? new Date().toISOString() : null;
        changed++;
      }
    }
    const tmp = f + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
    fs.renameSync(tmp, f);
    if (changed && (data.risks || []).some((r) => r.approved)) this.setStatus(id, "freigegeben");
    return { changed };
  }

  setStatus(id, status) {
    const f = path.join(this.dirOf(id), "assessment.md");
    if (!fs.existsSync(f)) return;
    const t = fs.readFileSync(f, "utf8");
    if (/^status:.*$/m.test(t)) fs.writeFileSync(f, t.replace(/^status:.*$/m, `status: ${status}`));
  }

  mappingPath() {
    return path.join(ROOT, this.ra.mappingPath || "methodik/excel-mapping.json");
  }

  exportRun(id, { mode = "append", dryRun = true, force = false } = {}) {
    const register = this.ra.registerPath;
    if (!register) throw new Error("riskAssessment.registerPath in cockpit.config.json setzen");
    if (!fs.existsSync(this.mappingPath())) throw new Error("methodik/excel-mapping.json fehlt – mit /ra-mapping erstellen");
    if (!["append", "staging"].includes(mode)) throw new Error("Ungültiger Modus");
    const dir = this.dirOf(id);
    const args = ["--risks", path.join(dir, "risks.json"), "--mapping", this.mappingPath(), "--register", register, "--mode", mode,
      "--backup-dir", path.join(this.config.cockpitDir, "_Logs", "excel-backups"), "--staging-dir", dir];
    if (dryRun) args.push("--dry-run");
    if (force) args.push("--force");
    return py("ra_export.py", args).then((r) => {
      if (!dryRun && r?.rows?.length) this.setStatus(id, mode === "append" ? "exportiert" : "freigegeben");
      return r;
    });
  }

  inspectRegister() {
    if (!this.ra.registerPath) throw new Error("riskAssessment.registerPath in cockpit.config.json setzen");
    return py("ra_export.py", ["--inspect", this.ra.registerPath]);
  }
}

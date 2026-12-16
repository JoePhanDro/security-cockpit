// Mindeststandard: Anforderungs-Index aus dem extrahierten Text, Referenzprüfung und Abdeckungsmatrix.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.mjs";
import { parseNote } from "./vault.mjs";
import { tablesBySection, col } from "./mdtable.mjs";

const TEXT_DIR = path.join(ROOT, "methodik", "quellen", "_text");
export const INDEX_FILE = path.join(TEXT_DIR, "requirements.json");

export function loadConfig(file = path.join(ROOT, "methodik", "mindeststandard.json")) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export const normId = (id) => String(id || "").trim().toUpperCase().replace(/[_ ]/g, "-").replace(/\.$/, "");

function levelOf(text, levels) {
  // 1. Durchgang: Schlüsselwörter wie geschrieben (RFC-Stil „MUSS“); 2. Durchgang: ohne Groß-/Kleinschreibung („muss“)
  for (const flags of ["u", "iu"]) {
    for (const [level, words] of Object.entries(levels || {})) {
      for (const w of words) {
        const re = new RegExp(`(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}])`, flags);
        if (re.test(text)) return level;
      }
    }
  }
  return null;
}

/** Text einer Quelle → Anforderungen [{id, title, text, page, source, level}] */
export function parseRequirements(text, cfg, source = "") {
  const pats = cfg.patterns.map((p) => new RegExp(p, "u"));
  const skips = (cfg.skipLinePatterns || []).map((p) => new RegExp(p, "u"));
  const out = [];
  let page = null, cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const pm = raw.match(/^## \[Seite (\d+)\]/);
    if (pm) { page = Number(pm[1]); continue; }
    if (!raw.trim() || skips.some((r) => r.test(raw))) continue;
    let hit = null;
    for (const re of pats) { const m = raw.match(re); if (m) { hit = m; break; } }
    if (hit) {
      cur = { id: normId((cfg.idPrefix || "") + hit[1]), title: hit[2].replace(/\*+/g, "").trim(), text: "", page, source };
      out.push(cur);
    } else if (cur && cur.text.length < 800) {
      cur.text += (cur.text ? " " : "") + raw.trim();
    }
  }
  // Doppelte IDs (z. B. Inhaltsverzeichnis): den Eintrag mit dem meisten Text behalten
  const best = new Map();
  for (const r of out) { const p = best.get(r.id); if (!p || r.text.length > p.text.length) best.set(r.id, r); }
  return [...best.values()].map((r) => ({ ...r, text: r.text.slice(0, 600), level: levelOf(`${r.title} ${r.text}`, cfg.levels) }));
}

function sourceFiles(cfg, dir = TEXT_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".md") && !f.startsWith("_") && cfg.sources.some((s) => f.toLowerCase().includes(s.toLowerCase()))).map((f) => path.join(dir, f));
}

export function buildIndex({ cfg = loadConfig(), dir = TEXT_DIR, out = INDEX_FILE } = {}) {
  const files = sourceFiles(cfg, dir);
  if (!files.length) throw new Error(`Kein extrahierter Mindeststandard in ${path.relative(ROOT, dir)} (Dateiname muss „${cfg.sources.join("“/„")}“ enthalten) – erst „Quellen extrahieren“`);
  const requirements = files.flatMap((f) => parseRequirements(fs.readFileSync(f, "utf8"), cfg, path.basename(f).replace(/\.md$/, "")));
  const byLevel = requirements.reduce((a, r) => { const k = r.level || "ohne"; a[k] = (a[k] || 0) + 1; return a; }, {});
  const idx = { builtAt: new Date().toISOString(), sources: files.map((f) => path.basename(f)), count: requirements.length, byLevel, requirements };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(idx, null, 1));
  return idx;
}

/** Hilfe beim Konfigurieren: wie oft passt welches Muster, mit Beispielen. */
export function inspect({ cfg = loadConfig(), dir = TEXT_DIR } = {}) {
  const files = sourceFiles(cfg, dir);
  const candidates = {
    "MS-x.y": /^\s*\**\s*(MS[-_ ]?\d+(?:\.\d+)*)/u, "x.y.z Überschrift": /^\s*#{0,6}\s*((?:\d+\.){1,3}\d+)\.?\s+[A-ZÄÖÜ]/u,
    "[A-Z]{2,5}-\\d+": /^\s*([A-Z]{2,5}-\d+(?:\.\d+)*)\b/u, "Anf. Nr.": /^\s*(Anf(?:orderung)?\.?\s*(?:Nr\.?)?\s*\d+(?:\.\d+)*)/iu,
  };
  const res = {};
  for (const f of files) for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) for (const [k, re] of Object.entries(candidates)) {
    const m = line.match(re);
    if (m) { const e = (res[k] ||= { count: 0, examples: [] }); e.count++; if (e.examples.length < 5) e.examples.push(line.trim().slice(0, 100)); }
  }
  const current = files.flatMap((f) => parseRequirements(fs.readFileSync(f, "utf8"), cfg));
  return { files: files.map((f) => path.basename(f)), candidates: res, currentPatternsMatch: current.length, sample: current.slice(0, 5).map((r) => `${r.id} – ${r.title}`) };
}

export function loadIndex(file = INDEX_FILE) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

export function indexIds(idx = loadIndex()) {
  return idx ? new Set(idx.requirements.map((r) => r.id)) : null;
}

export function findRequirements(idx, q, limit = 20) {
  const terms = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!idx || !terms.length) return [];
  const id = normId(q);
  return idx.requirements
    .map((r) => {
      const hay = `${r.id} ${r.title} ${r.text}`.toLowerCase();
      const score = (r.id === id ? 100 : 0) + terms.reduce((s, t) => s + (r.title.toLowerCase().includes(t) ? 3 : hay.includes(t) ? 1 : -50), 0);
      return { ...r, score };
    })
    .filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, limit);
}

const REF_RE = (idx) => {
  const ids = new Set(idx.requirements.map((r) => r.id));
  return { ids, has: (x) => ids.has(normId(x)) };
};

/** Alle Mindeststandard-Referenzen im Vault (Ausnahmen, Anforderungslisten, Assessments) gegen den Index prüfen. */
export function checkReferences(idx, cockpitDir, notes) {
  const { has } = REF_RE(idx);
  const refs = [];
  const add = (where, ref, kind) => { if (String(ref || "").trim()) refs.push({ where, ref: String(ref).trim(), kind, ok: has(ref) }); };
  for (const n of notes) {
    if (n.type === "exception") add(n.path, n.fm.requirement, "Ausnahme");
    if (n.type === "requirements") {
      const text = fs.readFileSync(path.join(cockpitDir, n.path), "utf8");
      for (const t of tablesBySection(parseNote(text).body)) for (const r of t.rows) add(n.path, col(r, "ref", "referenz", "id"), "Anforderungsliste");
    }
  }
  const raDir = path.join(cockpitDir, "62-Assessments");
  if (fs.existsSync(raDir)) for (const d of fs.readdirSync(raDir)) {
    const f = path.join(raDir, d, "risks.json");
    if (!fs.existsSync(f)) continue;
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      for (const c of j.minimum_standard_coverage || []) add(`62-Assessments/${d}/risks.json`, c.ref, "RA-Abdeckung");
      for (const r of j.risks || []) {
        for (const x of [].concat(r.minimum_standard || [])) add(`62-Assessments/${d}/risks.json#${r.key}`, x, "RA-Risiko");
        for (const mz of r.measures || []) add(`62-Assessments/${d}/risks.json#${r.key}`, mz.ms_ref, "RA-Maßnahme");
      }
    } catch { /* ungültige risks.json meldet ra_export */ }
  }
  return { total: refs.length, unknown: refs.filter((r) => !r.ok), refs };
}

/** Abdeckungsmatrix aus den Anforderungslisten der Projekte: Anforderung × Projekt → Status. */
export function coverage(idx, cockpitDir, notes) {
  const lists = notes.filter((n) => n.type === "requirements");
  const projects = [];
  const cells = new Map();
  for (const n of lists) {
    const name = n.fm.project || n.path.split("/").slice(-2, -1)[0];
    projects.push({ name, path: n.path, status: n.fm.status });
    const text = fs.readFileSync(path.join(cockpitDir, n.path), "utf8");
    for (const t of tablesBySection(parseNote(text).body)) for (const r of t.rows) {
      const ref = normId(col(r, "ref", "referenz", "id"));
      if (!ref) continue;
      const st = (col(r, "status") || "offen").toLowerCase();
      const s = /ausnahme/.test(st) ? "ausnahme" : /erfüllt|erfuellt|done|ok/.test(st) ? "erfüllt" : /geplant/.test(st) ? "geplant" : /n\/a|nicht anwendbar/.test(st) ? "n/a" : "offen";
      cells.set(`${ref}|${name}`, s);
    }
  }
  const reqIds = [...new Set([...cells.keys()].map((k) => k.split("|")[0]))];
  const info = new Map((idx?.requirements || []).map((r) => [r.id, r]));
  const rows = reqIds.sort((a, b) => a.localeCompare(b, "de", { numeric: true })).map((id) => ({
    id, title: info.get(id)?.title || null, level: info.get(id)?.level || null, known: info.has(id),
    cells: Object.fromEntries(projects.map((p) => [p.name, cells.get(`${id}|${p.name}`) || null])),
  }));
  const totals = Object.fromEntries(projects.map((p) => {
    const vals = rows.map((r) => r.cells[p.name]).filter(Boolean);
    return [p.name, vals.reduce((a, v) => { a[v] = (a[v] || 0) + 1; return a; }, {})];
  }));
  return { projects, rows, totals };
}
